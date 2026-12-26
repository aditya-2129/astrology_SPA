import {
  addSecondsIso,
  classifyFailure,
  computeBackoffSeconds,
  createLogger,
  defaultClock,
  defaultIdSource,
  isAppError,
  jitterUnitFrom,
  readRawBody,
  roundUpToNextMinuteIso,
  type Clock,
  type IdSource,
  type Logger,
  type RawRequestLike,
} from "@arthaveda/core";
import {
  createJobsRepository,
  scopedStore,
  type FileStore,
  type PersonalKeys,
  type RowStore,
} from "@arthaveda/database";
import { deliveryProblem } from "./guard.ts";

export const DELIVERY_FUNCTION_ID = "delivery-engine";
export const DELIVERY_TIMEOUT_SECONDS = 300;
export const DELIVERY_LEASE_SECONDS = 480;
export const BUDGET_MARGIN_SECONDS = 60;
export const SCHEDULED_RUN_LIMIT = 10;
export const DELIVERY_STAGES = ["authorise", "record"] as const;

export type FunctionRequest = RawRequestLike;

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

export interface DeliveryHandlerDeps {
  readonly store: RowStore | null;
  readonly clock?: Clock;
  readonly idSource?: IdSource;
  readonly logger?: Logger;
  readonly timeoutSeconds?: number;
  readonly budgetMarginSeconds?: number;
  /** To open and check the report. Without them every delivery waits. */
  readonly keys?: PersonalKeys;
  /** To open the PDF once. Without it every delivery waits. */
  readonly files?: FileStore;
  readonly wakeReportEngine?: () => Promise<void>;
  readonly scheduleRetry?: (scheduledAtIso: string) => Promise<void>;
}

function emptyCounts(): FunctionCounts {
  return { claimed: 0, succeeded: 0, retried: 0, held: 0, failed: 0 };
}

function parseRequest(
  req: FunctionRequest,
): { version: 1; action: "drain" | "sweep"; limit: number } | null {
  const method = (req.method ?? "POST").toUpperCase();
  if (method !== "POST") return null;

  const raw = readRawBody(req);
  if (!raw) {
    return { version: 1, action: "sweep", limit: SCHEDULED_RUN_LIMIT };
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
  if (obj.action !== "drain" && obj.action !== "sweep") return null;
  const limit = obj.limit ?? 1;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 10) return null;
  return { version: 1, action: obj.action, limit };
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

export async function handleDeliveryRequest(
  req: FunctionRequest,
  deps: DeliveryHandlerDeps,
): Promise<FunctionResponse> {
  const clock = deps.clock ?? defaultClock;
  const idSource = deps.idSource ?? defaultIdSource;
  const logger = deps.logger ?? createLogger();
  const timeoutMs = (deps.timeoutSeconds ?? DELIVERY_TIMEOUT_SECONDS) * 1_000;
  const marginMs = (deps.budgetMarginSeconds ?? BUDGET_MARGIN_SECONDS) * 1_000;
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
      functionId: DELIVERY_FUNCTION_ID,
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
      functionId: DELIVERY_FUNCTION_ID,
      durationMs: clock.nowMs() - startMs,
      code: "data_target_none",
    });
    return { status: 200, body: { ok: true, requestId, counts } };
  }

  try {
    const scoped = scopedStore(deps.store, "delivery_engine");
    const jobs = createJobsRepository({ store: scoped, clock });

    if (parsed.action === "sweep" && deps.wakeReportEngine) {
      const dueReports = await scoped.list("jobs", {
        filters: [
          { field: "queue", op: "eq", value: "report" },
          { field: "status", op: "in", value: ["queued", "retry_wait", "leased"] },
          { field: "kind", op: "eq", value: "synthetic_report" },
          { field: "isSynthetic", op: "eq", value: true },
          { field: "nextActionAt", op: "lte", value: clock.nowIso() },
        ],
        orderBy: { field: "nextActionAt", direction: "asc" },
        limit: 1,
      });
      if (dueReports.length > 0) {
        await deps.wakeReportEngine().catch((wakeErr) => {
          logger.write({
            time: clock.nowIso(),
            level: "warn",
            event: "wake.failed",
            requestId,
            functionId: DELIVERY_FUNCTION_ID,
            code: isAppError(wakeErr) ? wakeErr.code : "wake_failed",
          });
        });
      }
    }

    for (let i = 0; i < parsed.limit; i += 1) {
      if (timeoutMs - (clock.nowMs() - startMs) < marginMs) {
        break;
      }

      const leaseOwner = `del_${idSource.randomHex(8)}`;
      const claim = await jobs.claimNext({
        queue: "delivery",
        allowedKinds: ["synthetic_delivery"],
        onlySynthetic: true,
        leaseOwner,
        leaseSeconds: DELIVERY_LEASE_SECONDS,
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
          functionId: DELIVERY_FUNCTION_ID,
          jobId: claim.job.$id,
          attempt: claim.job.attempt,
          code: claim.job.lastErrorCode ?? "uncertain_operation",
        });
        continue;
      }

      let current = claim.job;
      const done = readCompletedStages(current.checkpointJson);
      let yielded = false;
      let isHeld = false;
      try {
        for (const stage of DELIVERY_STAGES) {
          if (done.has(stage)) continue;
          if (timeoutMs - (clock.nowMs() - startMs) < marginMs) {
            current = await jobs.yieldForBudget({
              job: current,
              leaseOwner,
              stage: current.stage,
              checkpointJson: JSON.stringify({ completed: [...done], synthetic: true }),
              nextActionAt: clock.nowIso(),
            });
            logger.write({
              time: clock.nowIso(),
              level: "info",
              event: "job.yielded",
              requestId,
              functionId: DELIVERY_FUNCTION_ID,
              jobId: current.$id,
              stage: current.stage,
              attempt: current.attempt,
              code: "budget_low",
            });
            if (deps.scheduleRetry) {
              await deps.scheduleRetry(roundUpToNextMinuteIso(clock.nowIso())).catch((schedErr) => {
                logger.write({
                  time: clock.nowIso(),
                  level: "warn",
                  event: "wake.failed",
                  requestId,
                  functionId: DELIVERY_FUNCTION_ID,
                  jobId: current.$id,
                  code: isAppError(schedErr) ? schedErr.code : "schedule_failed",
                });
              });
            }
            yielded = true;
            break;
          }
          const problem = await deliveryProblem(
            {
              store: deps.store,
              ...(deps.keys ? { keys: deps.keys } : {}),
              ...(deps.files ? { files: deps.files } : {}),
            },
            current,
            { withFile: stage === DELIVERY_STAGES[0] },
          );
          if (problem) {
            current = await jobs.hold({
              job: current,
              leaseOwner,
              errorCode: problem,
              failureClass: "validation",
            });
            counts.held += 1;
            logger.write({
              time: clock.nowIso(),
              level: "warn",
              event: "job.held",
              requestId,
              functionId: DELIVERY_FUNCTION_ID,
              jobId: current.$id,
              stage,
              attempt: current.attempt,
              code: problem,
            });
            isHeld = true;
            break;
          }
          done.add(stage);
          const checkpointJson = JSON.stringify({ completed: [...done], synthetic: true });
          if (stage !== "record") {
            current = await jobs.checkpoint({
              job: current,
              leaseOwner,
              stage,
              checkpointJson,
              leaseSeconds: DELIVERY_LEASE_SECONDS,
            });
          } else {
            current = await jobs.finish({
              job: current,
              leaseOwner,
              stage,
              checkpointJson,
              nextOrderStatus: "completed",
            });
          }
          logger.write({
            time: clock.nowIso(),
            level: "info",
            event: "job.stage",
            requestId,
            functionId: DELIVERY_FUNCTION_ID,
            jobId: current.$id,
            stage,
            attempt: current.attempt,
            code: current.status === "failed" ? (current.lastErrorCode ?? "failed") : "ok",
          });
        }
        if (yielded) break;
        if (isHeld) continue;
        if (current.status === "failed") {
          counts.failed += 1;
          continue;
        }
        counts.succeeded += 1;
      } catch (err) {
        if (isAppError(err) && err.code === "lease_lost") {
          logger.write({
            time: clock.nowIso(),
            level: "warn",
            event: "job.lease_lost",
            requestId,
            functionId: DELIVERY_FUNCTION_ID,
            jobId: current.$id,
            attempt: current.attempt,
            code: "lease_lost",
          });
          continue;
        }
        try {
          const delay = computeBackoffSeconds(current.attempt, jitterUnitFrom(idSource));
          const nextActionAt = addSecondsIso(clock.nowIso(), delay);
          const failureClass = classifyFailure(err);
          const updated = await jobs.retry({
            job: current,
            leaseOwner,
            errorCode: isAppError(err) ? err.code : "transient_error",
            failureClass,
            nextActionAt,
          });
          if (updated.status === "retry_wait") {
            counts.retried += 1;
            if (delay <= 3_600 && deps.scheduleRetry) {
              await deps.scheduleRetry(roundUpToNextMinuteIso(nextActionAt)).catch((schedErr) => {
                logger.write({
                  time: clock.nowIso(),
                  level: "warn",
                  event: "wake.failed",
                  requestId,
                  functionId: DELIVERY_FUNCTION_ID,
                  jobId: current.$id,
                  code: isAppError(schedErr) ? schedErr.code : "schedule_failed",
                });
              });
            }
          } else if (updated.status === "review_hold") {
            counts.held += 1;
          } else {
            counts.failed += 1;
          }
        } catch (retryErr) {
          logger.write({
            time: clock.nowIso(),
            level: "warn",
            event: "job.retry_failed",
            requestId,
            functionId: DELIVERY_FUNCTION_ID,
            jobId: current.$id,
            attempt: current.attempt,
            code: isAppError(retryErr) ? retryErr.code : "retry_failed",
          });
          continue;
        }
      }
    }

    logger.write({
      time: clock.nowIso(),
      level: "info",
      event: "run.completed",
      requestId,
      functionId: DELIVERY_FUNCTION_ID,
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
      functionId: DELIVERY_FUNCTION_ID,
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
