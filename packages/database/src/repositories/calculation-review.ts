/**
 * A person lets a held calculation continue. A call with an unknown result stays counted as
 * spent, and the next call gets its own reservation. The screen for this is Phase 18.
 */
import {
  AppError,
  defaultClock,
  isAuditCode,
  isStoreError,
  latestEndDate,
  type Clock,
} from "@arthaveda/core";
import type { RowOperation, RowStore } from "../store/port.ts";
import { auditRowId, createAuditRepository } from "./audit.ts";
import { isPdfJob, rowToJob, type JobRecord } from "./jobs.ts";
import { rowToOrder } from "./orders.ts";
import {
  emptyAnswerOps,
  pendingUsageRow,
  savedAnswerRows,
  unknownResultOps,
} from "./provider-calls.ts";
import { readCompleted } from "./reports.ts";
import { lostRace, unchanged, update } from "./row-ops.ts";

export async function releaseHeldCalculation(
  deps: { readonly store: RowStore; readonly clock?: Clock },
  input: {
    readonly jobId: string;
    readonly actorId: string;
    /** A short code, such as `provider_confirmed_no_charge`. Never free text. */
    readonly reason: string;
    readonly requestId: string;
    /** Also calculates again what was saved, for example after a damaged answer. */
    readonly discardAnswers?: boolean;
  },
): Promise<JobRecord> {
  const { store } = deps;
  const clock = deps.clock ?? defaultClock;
  if (!isAuditCode(input.reason) || input.reason.length < 3) {
    throw new AppError("invalid", "Releasing a job needs a reason code");
  }
  const jobRow = await store.get("jobs", input.jobId);
  if (!jobRow) throw new AppError("not_found", "Job missing");
  const job = rowToJob(jobRow);
  const orderRow = await store.get("orders", job.orderId);
  if (!orderRow) throw new AppError("not_found", "Order missing");
  const order = rowToOrder(orderRow);
  if (
    job.queue !== "report" ||
    isPdfJob(job) ||
    job.status !== "review_hold" ||
    order.status !== "review_hold"
  ) {
    throw new AppError("invalid_transition", "Only a held report can be released");
  }
  const nowIso = clock.nowIso();
  // From this date the details are deleted, so there is nothing left to calculate with.
  if (Date.parse(nowIso) >= Date.parse(latestEndDate(order.placedAt))) {
    throw new AppError("invalid_transition", "The time to calculate this order has ended");
  }

  const usageOps: RowOperation[] = [];
  if (job.pendingOperation !== undefined) {
    const row = await pendingUsageRow(store, job);
    if (!row) throw new AppError("invalid", "The pending operation is not a provider call");
    // A worker that stopped during the call could not write this itself.
    usageOps.push(...unknownResultOps(row, nowIso));
  }
  if (input.discardAnswers && readCompleted(job.checkpointJson).versions !== undefined) {
    // It is promised to cost nothing, and its texts were chosen by the owner.
    throw new AppError("invalid_transition", "A new version is only made from saved answers");
  }
  const discarded = input.discardAnswers ? await savedAnswerRows(store, order.$id) : [];
  const audit = createAuditRepository({ store, clock });
  try {
    await store.commit([
      unchanged("jobs", jobRow),
      update("jobs", job.$id, {
        status: "queued",
        pendingOperation: null,
        leaseOwner: null,
        attempt: 0,
        nextActionAt: nowIso,
        // Without its answers the calculation is not done any more.
        ...(input.discardAnswers ? { checkpointJson: null } : {}),
      }),
      unchanged("orders", orderRow),
      update("orders", order.$id, { status: "queued", failureCode: null }),
      ...usageOps,
      ...emptyAnswerOps(discarded),
      audit.appendOp(
        {
          actorType: "admin",
          actorId: input.actorId,
          actionCode: "order.calculation_released",
          resourceType: "order",
          resourceId: order.$id,
          outcome: "success",
          requestId: input.requestId,
          detail: { reason: input.reason, answers: discarded.length },
        },
        auditRowId(input.actorId, "order.calculation_released", `${job.$id}:${job.rev}`),
      ),
    ]);
  } catch (error) {
    if (lostRace(error)) throw new AppError("stale", "The job changed. Look at it again");
    if (!isStoreError(error) || error.code !== "unknown_outcome") throw error;
    const now = await store.get("jobs", job.$id);
    const saved = now && Number(now.rev) === job.rev + 1 && now.status === "queued";
    if (!saved) throw new AppError("unknown_outcome", "Releasing could not be confirmed");
  }
  return rowToJob((await store.get("jobs", job.$id))!);
}
