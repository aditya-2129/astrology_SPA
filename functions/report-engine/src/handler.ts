import {
  addSecondsIso,
  assertClockData,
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
  rebuildResult,
  runCalculation,
  type CalculationDeps,
  type CalculationResult,
  type CalculationSummary,
} from "@arthaveda/astrology";
import {
  createJobsRepository,
  isPdfJob,
  pdfJobId,
  pdfJobOp,
  revisionOf,
  scopedStore,
  type JobRecord,
  type NewVersions,
  type RowStore,
} from "@arthaveda/database";
import { composeReport, type Composed } from "./compose.ts";
import { PDF_SECONDS, runPdfJob, type PdfDeps } from "./pdf.ts";
import {
  contentFor,
  interpretOrder,
  type InterpretationSummary,
  type ReadyContent,
} from "./interpretation.ts";

export const REPORT_FUNCTION_ID = "report-engine";
export const REPORT_TIMEOUT_SECONDS = 900;
export const REPORT_LEASE_SECONDS = 1_080;
export const BUDGET_MARGIN_SECONDS = 60;
export const SCHEDULED_RUN_LIMIT = 10;
/** Without keys and a sender nothing can be made, and the job waits at the second stage. */
export const CALCULATED_STAGES = [
  "prepare",
  "calculate",
  "interpret",
  "compose",
  "finalise",
] as const;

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

export interface ReportHandlerDeps {
  readonly store: RowStore | null;
  readonly clock?: Clock;
  readonly idSource?: IdSource;
  readonly logger?: Logger;
  readonly timeoutSeconds?: number;
  readonly budgetMarginSeconds?: number;
  readonly calculation?: Pick<
    CalculationDeps,
    "sender" | "keys" | "limits" | "timeoutMs" | "sleep"
  >;
  /** To make and keep the PDF. Without it, or without keys, a finished report waits. */
  readonly pdf?: PdfDeps;
  readonly wakeDeliveryEngine?: () => Promise<void>;
  readonly scheduleRetry?: (scheduledAtIso: string) => Promise<void>;
}

function emptyCounts(): FunctionCounts {
  return { claimed: 0, succeeded: 0, retried: 0, held: 0, failed: 0 };
}

function parseRequest(req: FunctionRequest): { version: 1; action: "drain"; limit: number } | null {
  const method = (req.method ?? "POST").toUpperCase();
  if (method !== "POST") return null;

  const raw = readRawBody(req);
  if (!raw) {
    return { version: 1, action: "drain", limit: SCHEDULED_RUN_LIMIT };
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

/** What was done already, and the counts of each part if there was one. */
function readCheckpoint(checkpointJson: string | undefined) {
  const nothing = {
    done: new Set<string>(),
    summary: undefined,
    told: undefined,
    versions: undefined,
  };
  if (!checkpointJson) return nothing;
  try {
    const { completed, calculation, interpretation, versions } = JSON.parse(checkpointJson) as {
      completed?: unknown;
      calculation?: CalculationSummary;
      interpretation?: InterpretationSummary;
      versions?: NewVersions;
    };
    if (!Array.isArray(completed)) return nothing;
    const done = new Set(completed.filter((s): s is string => typeof s === "string"));
    return { done, summary: calculation, told: interpretation, versions };
  } catch {
    return nothing;
  }
}

export async function handleReportRequest(
  req: FunctionRequest,
  deps: ReportHandlerDeps,
): Promise<FunctionResponse> {
  const clock = deps.clock ?? defaultClock;
  const idSource = deps.idSource ?? defaultIdSource;
  const logger = deps.logger ?? createLogger();
  const timeoutMs = (deps.timeoutSeconds ?? REPORT_TIMEOUT_SECONDS) * 1_000;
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
    // The only identity that can save a report, and it can do little else.
    const reports = createJobsRepository({
      store: scopedStore(deps.store, "report_writer"),
      clock,
    });
    const { calculation } = deps;
    // Before any order is taken: with other data, every old birth would get another hour.
    if (calculation) assertClockData();
    const outOfTime = () => timeoutMs - (clock.nowMs() - startMs) < marginMs;
    const wakeAt = async (nextActionAt: string, jobId: string) => {
      if (!deps.scheduleRetry) return;
      await deps.scheduleRetry(roundUpToNextMinuteIso(nextActionAt)).catch((schedErr) => {
        logger.write({
          time: clock.nowIso(),
          level: "warn",
          event: "wake.failed",
          requestId,
          functionId: REPORT_FUNCTION_ID,
          jobId,
          code: isAppError(schedErr) ? schedErr.code : "schedule_failed",
        });
      });
    };

    const wakeDelivery = async (jobId: string) => {
      await deps.wakeDeliveryEngine?.().catch((wakeErr) => {
        logger.write({
          time: clock.nowIso(),
          level: "warn",
          event: "wake.failed",
          requestId,
          functionId: REPORT_FUNCTION_ID,
          jobId,
          code: isAppError(wakeErr) ? wakeErr.code : "wake_failed",
        });
      });
    };
    /** False: there is no time left. Counted as the one piece of work it is, also when it follows its report at once. */
    const makePdf = async (job: JobRecord, leaseOwner: string) => {
      const hasTime = timeoutMs - (clock.nowMs() - startMs) >= marginMs + PDF_SECONDS * 1_000;
      const { pdf, calculation } = deps;
      const outcome = await runPdfJob(
        {
          store: deps.store!,
          clock,
          idSource,
          hasTime,
          ...(calculation ? { keys: calculation.keys } : {}),
          ...(pdf ? { pdf } : {}),
        },
        job,
        leaseOwner,
      );
      const { status, code, durationMs, wakeAt: at } = outcome;
      logger.write({
        time: clock.nowIso(),
        level: status === "succeeded" ? "info" : "warn",
        event: status === "held" ? "job.held" : "job.stage",
        requestId,
        functionId: REPORT_FUNCTION_ID,
        jobId: job.$id,
        stage: "render",
        attempt: job.attempt,
        durationMs,
        code,
      });
      if (status !== "lost") counts[status] += 1;
      if (at) await wakeAt(at, job.$id);
      if (status === "succeeded") await wakeDelivery(job.$id);
      return code !== "budget_low";
    };

    for (let i = 0; i < parsed.limit; i += 1) {
      if (outOfTime()) break;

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
          code: claim.job.lastErrorCode ?? "uncertain_operation",
        });
        continue;
      }
      if (isPdfJob(claim.job)) {
        if (await makePdf(claim.job, leaseOwner)) continue;
        break;
      }

      let current = claim.job;
      const before = readCheckpoint(current.checkpointJson);
      const { done } = before;
      let { summary, told } = before;
      let result: CalculationResult | undefined;
      /** In memory only. A job that is taken up again makes it once more, without a new call. */
      let made: Extract<Composed, { status: "done" }> | undefined;
      const notes = () =>
        JSON.stringify({
          completed: [...done],
          synthetic: true,
          ...(summary ? { calculation: summary } : {}),
          ...(told ? { interpretation: told } : {}),
          ...(before.versions ? { versions: before.versions } : {}),
        });
      /** Nothing was paid here, and a person has to look. */
      const holdFor = async (code: string, stage: string) => {
        current = await jobs.hold({
          job: current,
          leaseOwner,
          errorCode: code,
          failureClass: "validation",
        });
        counts.held += 1;
        logger.write({
          time: clock.nowIso(),
          level: "warn",
          event: "job.held",
          requestId,
          functionId: REPORT_FUNCTION_ID,
          jobId: current.$id,
          stage,
          attempt: current.attempt,
          code,
        });
      };
      /** Findings, chapters, checks and sealing in one go. */
      const make = async (content: ReadyContent): Promise<Composed> => {
        const { keys } = calculation!;
        const store = deps.store!;
        if (!result) {
          const again = await rebuildResult({ store, keys, clock }, content.order);
          if (again.status === "hold") return again;
          result = again.result;
        }
        const outcome = interpretOrder(content, result, keys.lookupKey, clock.nowMs());
        if (outcome.status === "hold") return outcome;
        told = outcome.summary;
        const { interpretation } = outcome;
        const composed = await composeReport(
          { store, keys, clock },
          content,
          current,
          result,
          interpretation,
        );
        if (composed.status === "done") made = composed;
        return composed;
      };
      let yielded = false;
      let ended = false;
      let stopRun = false;
      try {
        for (const stage of CALCULATED_STAGES) {
          if (done.has(stage)) continue;
          let interrupted = outOfTime();
          if (!interrupted && stage !== "prepare" && !calculation) {
            await holdFor("engine_without_keys", stage);
            ended = true;
            break;
          }
          if (!interrupted && stage !== "prepare" && !made) {
            // Before the first paid call, and once more just before it is used.
            const content = await contentFor(deps.store, current);
            const outcome =
              content.status === "ready" && stage !== "calculate" ? await make(content) : content;
            if (outcome.status === "hold") {
              await holdFor(outcome.code, stage);
              ended = true;
              break;
            }
          }
          if (!interrupted && stage === "calculate" && calculation) {
            const outcome = await runCalculation(
              {
                store: deps.store,
                clock,
                idSource,
                leaseSeconds: REPORT_LEASE_SECONDS,
                sender: calculation.sender,
                keys: calculation.keys,
                ...(calculation.limits ? { limits: calculation.limits } : {}),
                ...(calculation.timeoutMs ? { timeoutMs: calculation.timeoutMs } : {}),
                ...(calculation.sleep ? { sleep: calculation.sleep } : {}),
              },
              {
                job: current,
                leaseOwner,
                hasTime: () => !outOfTime(),
                onJob: (next) => {
                  current = next;
                },
                onCall: ({ slot, code, durationMs }) =>
                  logger.write({
                    time: clock.nowIso(),
                    level: code.startsWith("ok") ? "info" : "warn",
                    event: "calculation.call",
                    requestId,
                    functionId: REPORT_FUNCTION_ID,
                    jobId: current.$id,
                    stage: slot,
                    attempt: current.attempt,
                    durationMs,
                    code,
                  }),
              },
            );
            current = outcome.job;
            interrupted = outcome.status === "out_of_time";
            if (outcome.status === "done") ({ summary, result } = outcome);
            if (outcome.status === "held" || outcome.status === "waiting") {
              if (outcome.status === "held") {
                counts.held += 1;
                stopRun = outcome.stopRun;
              } else {
                counts.retried += 1;
                const inMs = Date.parse(outcome.nextActionAt) - clock.nowMs();
                // Later work is found by the scheduled run.
                if (inMs <= 3_600_000) await wakeAt(outcome.nextActionAt, current.$id);
              }
              logger.write({
                time: clock.nowIso(),
                level: "warn",
                event: outcome.status === "held" ? "job.held" : "job.waiting",
                requestId,
                functionId: REPORT_FUNCTION_ID,
                jobId: current.$id,
                stage,
                attempt: current.attempt,
                code: outcome.code,
              });
              ended = true;
              break;
            }
          }
          if (interrupted) {
            current = await jobs.yieldForBudget({
              job: current,
              leaseOwner,
              stage: current.stage,
              checkpointJson: notes(),
              nextActionAt: clock.nowIso(),
            });
            logger.write({
              time: clock.nowIso(),
              level: "info",
              event: "job.yielded",
              requestId,
              functionId: REPORT_FUNCTION_ID,
              jobId: current.$id,
              stage: current.stage,
              attempt: current.attempt,
              code: "budget_low",
            });
            await wakeAt(clock.nowIso(), current.$id);
            yielded = true;
            break;
          }
          done.add(stage);
          const checkpointJson = notes();
          if (stage !== "finalise") {
            current = await jobs.checkpoint({
              job: current,
              leaseOwner,
              stage,
              checkpointJson,
              leaseSeconds: REPORT_LEASE_SECONDS,
            });
          } else {
            const { row, reviewCode } = made!;
            current = await reports.finishReport({
              job: current,
              leaseOwner,
              stage,
              checkpointJson,
              report: row,
              ...(reviewCode ? { reviewCode } : {}),
              pdfJob: pdfJobOp(current.orderId, revisionOf(current), clock.nowIso()),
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
            code:
              current.status === "failed"
                ? (current.lastErrorCode ?? "failed")
                : stage === "finalise" && made?.reviewCode
                  ? "review"
                  : "ok",
          });
        }
        if (yielded || stopRun) break;
        if (ended) continue;
        if (current.status === "failed") {
          counts.failed += 1;
          continue;
        }
        // Nothing is due while a person looks at the report.
        if (made?.reviewCode) {
          counts.succeeded += 1;
          continue;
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
            if (delay <= 3_600) await wakeAt(nextActionAt, current.$id);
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
            functionId: REPORT_FUNCTION_ID,
            jobId: current.$id,
            attempt: current.attempt,
            code: isAppError(retryErr) ? retryErr.code : "retry_failed",
          });
          continue;
        }
        continue;
      }
      // Outside of the part above: a problem with the PDF is never one of the finished report.
      const next = await jobs.getById(pdfJobId(current.orderId, revisionOf(current)));
      const pdfClaim =
        next?.status === "queued"
          ? await jobs.tryClaimJob(next, { leaseOwner, leaseSeconds: REPORT_LEASE_SECONDS })
          : null;
      // Taken by another worker, which goes on with it.
      if (!pdfClaim) counts.succeeded += 1;
      else if (!(await makePdf(pdfClaim.job, leaseOwner))) break;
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
