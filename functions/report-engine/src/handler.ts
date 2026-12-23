import {
  addSecondsIso,
  computeBackoffSeconds,
  createLogger,
  defaultClock,
  defaultIdSource,
  isAppError,
  type Clock,
  type IdSource,
  type Logger,
} from "@arthaveda/core";
import { createJobsRepository, scopedStore, type RowStore } from "@arthaveda/database";

export const REPORT_FUNCTION_ID = "report-engine";
export const REPORT_LEASE_SECONDS = 1_080;
export const REPORT_STAGES = ["prepare", "compose", "finalise"] as const;

export interface FunctionRequest {
  readonly method?: string;
  readonly body?: string;
  readonly headers?: Record<string, string | undefined>;
}

export interface FunctionCounts {
  claimed: number;
  succeeded: number;
  retried: number;
  held: number;
  failed: number;
}

export interface FunctionResponseBody {
  readonly ok: boolean;
  readonly requestId: string;
  readonly counts: FunctionCounts;
  readonly code?: string;
}

export interface FunctionResponse {
  readonly status: 200 | 400 | 500;
  readonly body: FunctionResponseBody;
}

export interface ReportHandlerDeps {
  readonly store: RowStore | null;
  readonly clock?: Clock;
  readonly idSource?: IdSource;
  readonly logger?: Logger;
  readonly wakeDeliveryEngine?: () => Promise<void>;
}

function emptyCounts(): FunctionCounts {
  return { claimed: 0, succeeded: 0, retried: 0, held: 0, failed: 0 };
}

function parseRequest(req: FunctionRequest): { version: 1; action: "drain"; limit: number } | null {
  const method = (req.method ?? "POST").toUpperCase();
  if (method !== "POST") return null;

  const raw = (req.body ?? "").trim();
  if (!raw) {
    return { version: 1, action: "drain", limit: 1 };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const allowedKeys = new Set(["version", "action", "limit"]);
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.has(key)) return null;
  }
  if (obj.version !== 1) return null;
  if (obj.action !== "drain") return null;
  const limit = obj.limit ?? 1;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 10) return null;
  return { version: 1, action: "drain", limit };
}

function readCompletedStages(checkpointJson: string | undefined): Set<string> {
  if (!checkpointJson) return new Set();
  try {
    const parsed = JSON.parse(checkpointJson) as { completed?: unknown };
    if (Array.isArray(parsed.completed)) {
      return new Set(parsed.completed.filter((s): s is string => typeof s === "string"));
    }
  } catch {
    return new Set();
  }
  return new Set();
}

export async function handleReportRequest(
  req: FunctionRequest,
  deps: ReportHandlerDeps,
): Promise<FunctionResponse> {
  const clock = deps.clock ?? defaultClock;
  const idSource = deps.idSource ?? defaultIdSource;
  const logger = deps.logger ?? createLogger();
  const requestId = `req_${idSource.randomHex(8)}`;
  const startMs = clock.nowMs();
  const counts = emptyCounts();

  const parsed = parseRequest(req);
  if (!parsed) {
    logger.write({
      time: clock.nowIso(),
      level: "warn",
      event: "request.rejected",
      requestId,
      functionId: REPORT_FUNCTION_ID,
      code: "invalid_request",
    });
    return {
      status: 400,
      body: { ok: false, requestId, counts, code: "invalid_request" },
    };
  }

  if (!deps.store) {
    logger.write({
      time: clock.nowIso(),
      level: "info",
      event: "run.noop",
      requestId,
      functionId: REPORT_FUNCTION_ID,
      durationMs: clock.nowMs() - startMs,
      code: "data_target_none",
    });
    return { status: 200, body: { ok: true, requestId, counts } };
  }

  try {
    const scoped = scopedStore(deps.store, "report_engine");
    const jobs = createJobsRepository({ store: scoped, clock });

    for (let i = 0; i < parsed.limit; i += 1) {
      const leaseOwner = `rep_${idSource.randomHex(8)}`;
      const claim = await jobs.claimNext({
        queue: "report",
        allowedKinds: ["synthetic_report"],
        onlySynthetic: true,
        leaseOwner,
        leaseSeconds: REPORT_LEASE_SECONDS,
      });
      if (!claim) break;
      counts.claimed += 1;

      if (claim.heldForUncertainOperation) {
        counts.held += 1;
        logger.write({
          time: clock.nowIso(),
          level: "warn",
          event: "job.held",
          requestId,
          functionId: REPORT_FUNCTION_ID,
          jobId: claim.job.$id,
          attempt: claim.job.attempt,
          code: "uncertain_operation",
        });
        continue;
      }

      let current = claim.job;
      const done = readCompletedStages(current.checkpointJson);
      try {
        for (const stage of REPORT_STAGES) {
          if (done.has(stage)) continue;
          done.add(stage);
          const checkpointJson = JSON.stringify({ completed: [...done], synthetic: true });
          if (stage !== "finalise") {
            current = await jobs.checkpoint({
              job: current,
              leaseOwner,
              stage,
              checkpointJson,
              leaseSeconds: REPORT_LEASE_SECONDS,
            });
          } else {
            current = await jobs.finish({
              job: current,
              leaseOwner,
              stage,
              checkpointJson,
              nextOrderStatus: "delivery_pending",
              nextJob: {
                queue: "delivery",
                kind: "synthetic_delivery",
                stage: "authorise",
                isSynthetic: true,
              },
            });
          }
          logger.write({
            time: clock.nowIso(),
            level: "info",
            event: "job.stage",
            requestId,
            functionId: REPORT_FUNCTION_ID,
            jobId: current.$id,
            stage,
            attempt: current.attempt,
            code: "ok",
          });
        }
        counts.succeeded += 1;
        if (deps.wakeDeliveryEngine) {
          await deps.wakeDeliveryEngine().catch(() => {});
        }
      } catch (err) {
        if (isAppError(err) && err.code === "lease_lost") {
          logger.write({
            time: clock.nowIso(),
            level: "warn",
            event: "job.lease_lost",
            requestId,
            functionId: REPORT_FUNCTION_ID,
            jobId: current.$id,
            attempt: current.attempt,
            code: "lease_lost",
          });
          continue;
        }
        const delay = computeBackoffSeconds(current.attempt, 0);
        const updated = await jobs.retry({
          job: current,
          leaseOwner,
          errorCode: isAppError(err) ? err.code : "transient_error",
          failureClass: "transient",
          nextActionAt: addSecondsIso(clock.nowIso(), delay),
        });
        if (updated.status === "retry_wait") counts.retried += 1;
        else if (updated.status === "review_hold") counts.held += 1;
        else counts.failed += 1;
      }
    }

    logger.write({
      time: clock.nowIso(),
      level: "info",
      event: "run.completed",
      requestId,
      functionId: REPORT_FUNCTION_ID,
      durationMs: clock.nowMs() - startMs,
      code: "ok",
    });
    return { status: 200, body: { ok: true, requestId, counts } };
  } catch (err) {
    logger.write({
      time: clock.nowIso(),
      level: "error",
      event: "run.error",
      requestId,
      functionId: REPORT_FUNCTION_ID,
      durationMs: clock.nowMs() - startMs,
      code: isAppError(err) ? err.code : "internal_error",
    });
    return {
      status: 500,
      body: {
        ok: false,
        requestId,
        counts,
        code: isAppError(err) ? err.code : "internal_error",
      },
    };
  }
}
