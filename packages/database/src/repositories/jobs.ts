import {
  AppError,
  addSecondsIso,
  assertJobTransition,
  assertOrderTransition,
  defaultClock,
  isStoreError,
  resolveFailureOutcome,
  canTransitionOrder,
  rowIdFrom,
  valuesEqualAsInstant,
  type Clock,
  type FailureClass,
  type JobStatus,
  type OrderStatus,
} from "@arthaveda/core";
import type { Row, RowData, RowOperation, RowStore } from "../store/port.ts";
import { rowToOrder, type OrderRecord } from "./orders.ts";
import { unchanged, update } from "./row-ops.ts";
import { rowToCounter } from "./usage.ts";

export type JobQueue = "report" | "delivery";
export type JobKind =
  | "synthetic_report"
  | "synthetic_delivery"
  | "report_generate"
  | "delivery_dispatch"
  | "retention_cleanup";

export interface JobRecord {
  readonly $id: string;
  readonly jobKey: string;
  readonly orderId: string;
  readonly queue: JobQueue;
  readonly kind: JobKind;
  readonly status: JobStatus;
  readonly stage: string;
  readonly checkpointJson?: string;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly nextActionAt: string;
  readonly leaseOwner?: string;
  readonly pendingOperation?: string;
  readonly lastErrorCode?: string;
  readonly lastErrorClass?: FailureClass;
  readonly isSynthetic: boolean;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly rev: number;
}

export function rowToJob(row: Row): JobRecord {
  return {
    $id: row.$id,
    jobKey: String(row.jobKey),
    orderId: String(row.orderId),
    queue: row.queue as JobQueue,
    kind: row.kind as JobKind,
    status: row.status as JobStatus,
    stage: String(row.stage),
    ...(typeof row.checkpointJson === "string" ? { checkpointJson: row.checkpointJson } : {}),
    attempt: Number(row.attempt),
    maxAttempts: Number(row.maxAttempts),
    nextActionAt: String(row.nextActionAt),
    ...(typeof row.leaseOwner === "string" ? { leaseOwner: row.leaseOwner } : {}),
    ...(typeof row.pendingOperation === "string" ? { pendingOperation: row.pendingOperation } : {}),
    ...(typeof row.lastErrorCode === "string" ? { lastErrorCode: row.lastErrorCode } : {}),
    ...(typeof row.lastErrorClass === "string"
      ? { lastErrorClass: row.lastErrorClass as FailureClass }
      : {}),
    isSynthetic: Boolean(row.isSynthetic),
    ...(typeof row.startedAt === "string" ? { startedAt: row.startedAt } : {}),
    ...(typeof row.finishedAt === "string" ? { finishedAt: row.finishedAt } : {}),
    rev: Number(row.rev),
  };
}

export const reportRowId = (orderId: string, revision: number) =>
  rowIdFrom("rpt_", `${orderId}:${revision}`);

/** The number of a report job is the number of the report it makes. */
export const revisionOf = (job: Pick<JobRecord, "jobKey">): number => {
  const revision = Number(job.jobKey.split(":").at(-1));
  if (!Number.isSafeInteger(revision) || revision < 1) {
    throw new AppError("invalid", "A job without a number");
  }
  return revision;
};

/** A job that only turns a saved report into its PDF. It has one stage and can buy nothing. */
/** Its report is ready and paid, so the order waits for a person and never ends by itself. */
const waitsForPerson = (job: JobRecord, order: OrderRecord | null) =>
  isPdfJob(job) || (job.queue === "delivery" && Boolean(order?.currentReportId));
export const isPdfJob = (job: Pick<JobRecord, "jobKey">) =>
  /:pdf(?:\.[1-9]\d?)?:[1-9]\d*$/.test(job.jobKey);

/**
 * Whether the report of a PDF job is still the one that counts. A job of an older version, or of
 * a report that was kept back, may not touch the order any more. `finished`: a lost file is made
 * again after the delivery, and the order stays as it is.
 */
function pdfOrderState(job: JobRecord, order: OrderRecord): "waiting" | "finished" | null {
  if (order.currentReportId !== reportRowId(order.$id, revisionOf(job))) return null;
  if (order.status === "report_ready") return "waiting";
  return order.status === "completed" ? "finished" : null;
}

export interface ClaimNextInput {
  readonly queue: JobQueue;
  readonly allowedKinds: readonly JobKind[];
  readonly onlySynthetic?: boolean;
  readonly leaseOwner: string;
  readonly leaseSeconds: number;
  readonly maxCandidates?: number;
  readonly safeOperations?: ReadonlySet<string>;
}

export interface ClaimResult {
  readonly job: JobRecord;
  readonly heldForUncertainOperation: boolean;
}

export interface JobsRepositoryDeps {
  readonly store: RowStore;
  readonly clock?: Clock;
}

const CLOSED_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "completed",
  "failed",
  "cancelled",
]);

function matchesExpectedFields(row: Row, expected: Record<string, unknown>): boolean {
  for (const [key, want] of Object.entries(expected)) {
    if (!valuesEqualAsInstant(row[key], want)) {
      return false;
    }
  }
  return true;
}

export function createJobsRepository(deps: JobsRepositoryDeps) {
  const clock = deps.clock ?? defaultClock;
  const { store } = deps;

  function revCas(job: JobRecord): RowOperation {
    return {
      kind: "increment",
      table: "jobs",
      rowId: job.$id,
      column: "rev",
      by: 1,
      max: job.rev + 1,
    };
  }

  /**
   * Executes a job compare-and-set commit with unknown_outcome recovery (C5 / D-10).
   */
  async function commitJobCas(
    observed: JobRecord,
    ops: readonly RowOperation[],
    expected: Record<string, unknown>,
    options: {
      maxUnknownRetries?: number;
      onLimit?: (fresh: Row | null) => never;
    } = {},
  ): Promise<JobRecord> {
    const maxRetries = options.maxUnknownRetries ?? 3;
    let unknownAttempts = 0;
    /** Without this, one failed read would make our own saved change look like someone else's. */
    const read = async () => {
      for (let attempt = 1; ; attempt += 1) {
        try {
          return await store.get("jobs", observed.$id);
        } catch (error) {
          if (attempt === 3) throw error;
        }
      }
    };
    /** Saved for certain, and the version number let nobody else through: this is the job now. */
    const saved = async () => {
      let fresh: Row | null;
      try {
        fresh = await read();
      } catch {
        return rowToJob({ ...observed, ...expected, rev: observed.rev + 1 } as unknown as Row);
      }
      if (!fresh) throw new AppError("not_found", "Job missing after commit");
      return rowToJob(fresh);
    };

    for (;;) {
      try {
        await store.commit(ops);
      } catch (error) {
        if (isStoreError(error) && error.code === "limit") {
          if (options.onLimit) {
            const fresh = await store.get("jobs", observed.$id);
            options.onLimit(fresh);
          }
          throw new AppError("lease_lost", "Lease lost during job commit");
        }
        // Appwrite can report a lost race as a conflict. Reading again shows which one it was.
        if (isStoreError(error) && error.code === "conflict") {
          const fresh = await store.get("jobs", observed.$id);
          if (fresh && Number(fresh.rev) === observed.rev) throw error;
          options.onLimit?.(fresh);
          throw new AppError("lease_lost", "Lease lost during job commit");
        }
        if (isStoreError(error) && error.code === "unknown_outcome") {
          const fresh = await read();
          if (
            fresh &&
            Number(fresh.rev) === observed.rev + 1 &&
            matchesExpectedFields(fresh, expected)
          ) {
            return rowToJob(fresh);
          }
          if (fresh && Number(fresh.rev) === observed.rev) {
            unknownAttempts += 1;
            if (unknownAttempts <= maxRetries) {
              continue;
            }
            throw new AppError("unknown_outcome", "Job commit outcome remained unknown");
          }
          throw new AppError("lease_lost", "Job changed concurrently during unknown commit");
        }
        throw error;
      }
      return saved();
    }
  }

  async function tryOrderOps(
    orderId: string,
    targetStatus: OrderStatus | undefined,
    extra: { failureCode?: string; closedAt?: string } = {},
  ): Promise<RowOperation[]> {
    if (!targetStatus) return [];
    const orderRow = await store.get("orders", orderId);
    if (!orderRow) return [];
    const order = rowToOrder(orderRow);
    if (order.status === targetStatus) return [];
    assertOrderTransition(order.status, targetStatus);
    return [
      {
        kind: "increment",
        table: "orders",
        rowId: order.$id,
        column: "rev",
        by: 1,
        max: order.rev + 1,
      },
      {
        kind: "update",
        table: "orders",
        rowId: order.$id,
        data: {
          status: targetStatus,
          ...(extra.failureCode !== undefined ? { failureCode: extra.failureCode } : {}),
          ...(extra.closedAt !== undefined ? { closedAt: extra.closedAt } : {}),
        },
      },
    ];
  }

  async function tryClaimJob(
    observed: JobRecord,
    input: {
      leaseOwner: string;
      leaseSeconds: number;
      safeOperations?: ReadonlySet<string>;
      moveOrderToProcessing?: boolean;
    },
  ): Promise<ClaimResult | null> {
    const nowIso = clock.nowIso();

    assertJobTransition(observed.status, "leased");

    const orderRow = await store.get("orders", observed.orderId);
    const order = orderRow ? rowToOrder(orderRow) : null;
    const isPdf = isPdfJob(observed);
    const pdfState = isPdf && order ? pdfOrderState(observed, order) : null;
    const orderClosed =
      order !== null && CLOSED_ORDER_STATUSES.has(order.status) && pdfState !== "finished";

    // Recovery rule (R-3): unsettled pendingOperation wins over attempt limit and closed orders.
    const unsafePending =
      observed.pendingOperation !== undefined &&
      !(input.safeOperations?.has(observed.pendingOperation) ?? false);

    if (unsafePending) {
      const orderOps =
        order && !orderClosed
          ? await tryOrderOps(observed.orderId, "review_hold", {
              failureCode: "uncertain_operation",
            })
          : [];
      const data = {
        status: "review_hold" as const,
        leaseOwner: null,
        attempt: observed.attempt + 1,
        lastErrorCode: "uncertain_operation",
        lastErrorClass: "uncertain" as const,
      };
      try {
        const held = await commitJobCas(
          observed,
          [
            revCas(observed),
            ...orderOps,
            { kind: "update", table: "jobs", rowId: observed.$id, data },
          ],
          data,
        );
        return { job: held, heldForUncertainOperation: true };
      } catch (error) {
        if (error instanceof AppError && error.code === "lease_lost") return null;
        throw error;
      }
    }

    // R-2: Closed or missing order fails only the job and lets claimNext continue.
    if (!order || orderClosed) {
      const errorCode = !order ? "order_missing" : "order_closed";
      const data = {
        status: "failed" as const,
        leaseOwner: null,
        lastErrorCode: errorCode,
        lastErrorClass: "permanent" as const,
        finishedAt: nowIso,
      };
      try {
        await commitJobCas(
          observed,
          [revCas(observed), { kind: "update", table: "jobs", rowId: observed.$id, data }],
          data,
        );
      } catch (error) {
        if (error instanceof AppError && error.code === "lease_lost") return null;
        throw error;
      }
      return null;
    }

    const isWaiting = isPdf ? pdfState !== null : waitsForPerson(observed, order);
    if (isWaiting && observed.attempt >= observed.maxAttempts) {
      const failureCode = isPdf ? "pdf_failed" : "delivery_stopped";
      const data = {
        status: "review_hold" as const,
        leaseOwner: null,
        lastErrorCode: failureCode,
        lastErrorClass: "transient" as const,
      };
      try {
        // Only a job that is worked on can wait for a person.
        const held = await commitJobCas(
          observed,
          [
            revCas(observed),
            ...(isPdf && pdfState !== "waiting"
              ? []
              : await tryOrderOps(observed.orderId, "review_hold", { failureCode })),
            update("jobs", observed.$id, data),
          ],
          data,
        );
        return { job: held, heldForUncertainOperation: true };
      } catch (error) {
        if (error instanceof AppError && error.code === "lease_lost") return null;
        throw error;
      }
    }

    if (observed.attempt >= observed.maxAttempts && !isPdf) {
      const orderOps = await tryOrderOps(observed.orderId, "failed", {
        failureCode: "attempts_exhausted",
        closedAt: nowIso,
      });
      const data = {
        status: "failed" as const,
        leaseOwner: null,
        lastErrorCode: "attempts_exhausted",
        lastErrorClass: "transient" as const,
        finishedAt: nowIso,
      };
      try {
        await commitJobCas(
          observed,
          [
            revCas(observed),
            ...orderOps,
            { kind: "update", table: "jobs", rowId: observed.$id, data },
          ],
          data,
        );
      } catch (error) {
        if (error instanceof AppError && error.code === "lease_lost") return null;
        throw error;
      }
      return null;
    }

    const nextActionAt = addSecondsIso(nowIso, input.leaseSeconds);
    const mayBegin = isPdf
      ? pdfState !== null
      : !input.moveOrderToProcessing ||
        order.status === "processing" ||
        canTransitionOrder(order.status, "processing");
    if (!mayBegin) {
      const data = {
        status: "failed" as const,
        leaseOwner: null,
        lastErrorCode: "order_state_invalid",
        lastErrorClass: "permanent" as const,
        finishedAt: nowIso,
      };
      try {
        await commitJobCas(
          observed,
          [revCas(observed), { kind: "update", table: "jobs", rowId: observed.$id, data }],
          data,
        );
      } catch (error) {
        if (error instanceof AppError && error.code === "lease_lost") return null;
        throw error;
      }
      return null;
    }
    const orderOps =
      input.moveOrderToProcessing && !isPdf
        ? await tryOrderOps(observed.orderId, "processing")
        : [];
    const data = {
      status: "leased" as const,
      leaseOwner: input.leaseOwner,
      attempt: observed.attempt + 1,
      nextActionAt,
      startedAt: observed.startedAt ?? nowIso,
    };

    try {
      const claimed = await commitJobCas(
        observed,
        [
          revCas(observed),
          ...orderOps,
          { kind: "update", table: "jobs", rowId: observed.$id, data },
        ],
        data,
      );
      return { job: claimed, heldForUncertainOperation: false };
    } catch (error) {
      if (error instanceof AppError && error.code === "lease_lost") return null;
      throw error;
    }
  }

  async function claimNext(input: ClaimNextInput): Promise<ClaimResult | null> {
    const limit = Math.min(10, Math.max(1, input.maxCandidates ?? 10));
    const nowIso = clock.nowIso();
    const filters = [
      { field: "queue", op: "eq" as const, value: input.queue },
      { field: "status", op: "in" as const, value: ["queued", "retry_wait", "leased"] },
      { field: "kind", op: "in" as const, value: [...input.allowedKinds] },
      ...(input.onlySynthetic !== false
        ? [{ field: "isSynthetic", op: "eq" as const, value: true }]
        : []),
      { field: "nextActionAt", op: "lte" as const, value: nowIso },
    ];
    const candidates = await store.list("jobs", {
      filters,
      orderBy: { field: "nextActionAt", direction: "asc" },
      limit,
    });

    const allowed = new Set<string>(input.allowedKinds);
    for (const row of candidates) {
      const job = rowToJob(row);
      if (!allowed.has(job.kind)) continue;
      if (input.onlySynthetic !== false && !job.isSynthetic) continue;

      const result = await tryClaimJob(job, {
        leaseOwner: input.leaseOwner,
        leaseSeconds: input.leaseSeconds,
        ...(input.safeOperations ? { safeOperations: input.safeOperations } : {}),
        moveOrderToProcessing: input.queue === "report",
      }).catch((error: unknown) => {
        // The order was closed between two reads, for example by the guest. Try the next job.
        if (error instanceof AppError && error.code === "invalid_transition") return null;
        throw error;
      });
      if (result) return result;
    }
    return null;
  }

  async function checkpoint(input: {
    job: JobRecord;
    leaseOwner: string;
    stage: string;
    checkpointJson: string;
    leaseSeconds: number;
  }): Promise<JobRecord> {
    if (input.job.status !== "leased" || input.job.leaseOwner !== input.leaseOwner) {
      throw new AppError("lease_lost", "Caller does not hold lease for checkpoint");
    }
    const nextActionAt = addSecondsIso(clock.nowIso(), input.leaseSeconds);
    const data = {
      stage: input.stage,
      checkpointJson: input.checkpointJson,
      nextActionAt,
    };
    return commitJobCas(
      input.job,
      [revCas(input.job), { kind: "update", table: "jobs", rowId: input.job.$id, data }],
      { ...data, leaseOwner: input.leaseOwner, status: "leased" },
    );
  }

  async function yieldForBudget(input: {
    job: JobRecord;
    leaseOwner: string;
    stage: string;
    checkpointJson: string;
    nextActionAt: string;
    /** Why the job waits, when it is more than a full run. */
    errorCode?: string;
  }): Promise<JobRecord> {
    if (input.job.status !== "leased" || input.job.leaseOwner !== input.leaseOwner) {
      throw new AppError("lease_lost", "Caller does not hold lease for budget yield");
    }
    assertJobTransition(input.job.status, "retry_wait");
    const data = {
      status: "retry_wait" as const,
      leaseOwner: null,
      attempt: Math.max(0, input.job.attempt - 1),
      stage: input.stage,
      checkpointJson: input.checkpointJson,
      nextActionAt: input.nextActionAt,
      ...(input.errorCode !== undefined
        ? { lastErrorCode: input.errorCode, lastErrorClass: "transient" as const }
        : {}),
    };
    return commitJobCas(
      input.job,
      [revCas(input.job), { kind: "update", table: "jobs", rowId: input.job.$id, data }],
      data,
    );
  }

  async function finish(input: {
    job: JobRecord;
    leaseOwner: string;
    stage: string;
    checkpointJson?: string;
    nextOrderStatus?: OrderStatus;
  }): Promise<JobRecord> {
    if (input.job.status !== "leased" || input.job.leaseOwner !== input.leaseOwner) {
      throw new AppError("lease_lost", "Caller does not hold lease for finish");
    }
    if (input.job.queue === "report") {
      throw new AppError("invalid", "A report job ends only with its report");
    }
    if (input.job.pendingOperation !== undefined) {
      throw new AppError("invalid", "Cannot finish job while an operation is pending");
    }
    assertJobTransition(input.job.status, "succeeded");
    const nowIso = clock.nowIso();

    // E3: if the order closed or disappeared while processing, fail only the job.
    const orderRow = await store.get("orders", input.job.orderId);
    const order = orderRow ? rowToOrder(orderRow) : null;
    if (!order || CLOSED_ORDER_STATUSES.has(order.status)) {
      const data = {
        status: "failed" as const,
        leaseOwner: null,
        stage: input.stage,
        lastErrorCode: !order ? "order_missing" : "order_closed",
        lastErrorClass: "permanent" as const,
        finishedAt: nowIso,
      };
      return commitJobCas(
        input.job,
        [revCas(input.job), { kind: "update", table: "jobs", rowId: input.job.$id, data }],
        data,
      );
    }

    const orderOps = await tryOrderOps(input.job.orderId, input.nextOrderStatus, {
      ...(input.nextOrderStatus === "completed" ? { closedAt: nowIso } : {}),
    });

    const data = {
      status: "succeeded" as const,
      leaseOwner: null,
      stage: input.stage,
      ...(input.checkpointJson !== undefined ? { checkpointJson: input.checkpointJson } : {}),
      finishedAt: nowIso,
    };
    const ops: RowOperation[] = [
      revCas(input.job),
      ...orderOps,
      { kind: "update", table: "jobs", rowId: input.job.$id, data },
    ];

    return commitJobCas(input.job, ops, data);
  }

  /**
   * The only way a report job succeeds: the report, the order, the job and, for a report that may
   * go out, the job for its PDF are saved in one transaction. If a part fails, nothing is saved.
   */
  async function finishReport(input: {
    job: JobRecord;
    leaseOwner: string;
    stage: string;
    checkpointJson: string;
    report: { readonly rowId: string; readonly data: RowData };
    /** Why a person has to look first. Without it the PDF is made. */
    reviewCode?: string;
    pdfJob: RowOperation;
  }): Promise<JobRecord> {
    const { job, report, reviewCode } = input;
    if (job.status !== "leased" || job.leaseOwner !== input.leaseOwner) {
      throw new AppError("lease_lost", "Caller does not hold lease for the report");
    }
    if (job.queue !== "report" || isPdfJob(job) || job.pendingOperation !== undefined) {
      throw new AppError("invalid", "This job cannot save a report now");
    }
    const nowIso = clock.nowIso();
    const orderRow = await store.get("orders", job.orderId);
    const order = orderRow ? rowToOrder(orderRow) : null;
    if (!order || CLOSED_ORDER_STATUSES.has(order.status)) {
      const data = {
        status: "failed" as const,
        leaseOwner: null,
        stage: input.stage,
        lastErrorCode: !order ? "order_missing" : "order_closed",
        lastErrorClass: "permanent" as const,
        finishedAt: nowIso,
      };
      return commitJobCas(
        job,
        [revCas(job), { kind: "update", table: "jobs", rowId: job.$id, data }],
        data,
      );
    }
    const { data: row } = report;
    if (row.orderId !== order.$id || row.birthProfileId !== order.birthProfileId) {
      throw new AppError("invalid", "The report belongs to other details", "birth_replaced");
    }
    if ((row.status === "approved") !== (reviewCode === undefined)) {
      throw new AppError("invalid", "The state of the report does not fit");
    }
    const status: OrderStatus = reviewCode === undefined ? "report_ready" : "review_hold";
    assertOrderTransition(order.status, status);
    const data = {
      status: "succeeded" as const,
      leaseOwner: null,
      stage: input.stage,
      checkpointJson: input.checkpointJson,
      finishedAt: nowIso,
    };
    return commitJobCas(
      job,
      [
        revCas(job),
        {
          kind: "increment",
          table: "orders",
          rowId: order.$id,
          column: "rev",
          by: 1,
          max: order.rev + 1,
        },
        {
          kind: "update",
          table: "orders",
          rowId: order.$id,
          data: { status, currentReportId: report.rowId, failureCode: reviewCode ?? null },
        },
        { kind: "create", table: "reports", rowId: report.rowId, data: row },
        { kind: "update", table: "jobs", rowId: job.$id, data },
        ...(reviewCode === undefined ? [input.pdfJob] : []),
      ],
      data,
    );
  }

  /**
   * The only way a PDF job succeeds. The file is saved already. The report names it, the order goes
   * on and its delivery begins, all in one transaction. For a finished order only the report changes.
   */
  async function finishPdf(input: {
    job: JobRecord;
    leaseOwner: string;
    pdf: {
      readonly fileId: string;
      readonly checksum: string;
      readonly sizeBytes: number;
      readonly pages: number;
    };
    deliveryJob: Extract<RowOperation, { kind: "create" }>;
  }): Promise<JobRecord> {
    const { job, pdf, deliveryJob } = input;
    if (job.status !== "leased" || job.leaseOwner !== input.leaseOwner) {
      throw new AppError("lease_lost", "Caller does not hold lease for the PDF");
    }
    if (!isPdfJob(job)) throw new AppError("invalid", "This job cannot save a PDF");
    const nowIso = clock.nowIso();
    const orderRow = await store.get("orders", job.orderId);
    const order = orderRow ? rowToOrder(orderRow) : null;
    const state = order && pdfOrderState(job, order);
    const row = await store.get("reports", reportRowId(job.orderId, revisionOf(job)));
    const isApproved = row?.status === "approved" || row?.status === "rendered";
    if (!order || !state || !row || !isApproved || row.birthProfileId !== order.birthProfileId) {
      const data = {
        status: "failed" as const,
        leaseOwner: null,
        lastErrorCode: "order_state_invalid",
        lastErrorClass: "permanent" as const,
        finishedAt: nowIso,
      };
      return commitJobCas(job, [revCas(job), update("jobs", job.$id, data)], data);
    }
    const next: RowOperation[] = [];
    if (state === "waiting") {
      next.push(update("orders", order.$id, { status: "delivery_pending", failureCode: null }));
      const deliveryRow = await store.get("jobs", deliveryJob.rowId);
      if (!deliveryRow) next.push(deliveryJob);
      else {
        // It stopped to ask a person, who approved the report once more.
        const delivery = rowToJob(deliveryRow);
        if (!["review_hold", "queued", "retry_wait"].includes(delivery.status)) {
          throw new AppError("invalid_transition", "The delivery cannot go on");
        }
        next.push(
          unchanged("jobs", deliveryRow),
          update("jobs", delivery.$id, {
            status: "queued",
            attempt: 0,
            nextActionAt: nowIso,
            checkpointJson: null,
          }),
        );
      }
    }
    const data = { status: "succeeded" as const, leaseOwner: null, finishedAt: nowIso };
    return commitJobCas(
      job,
      [
        revCas(job),
        unchanged("orders", order),
        unchanged("reports", row),
        update("reports", row.$id, {
          status: "rendered",
          pdfFileId: pdf.fileId,
          pdfChecksum: pdf.checksum,
          pageCount: pdf.pages,
          sizeBytes: pdf.sizeBytes,
        }),
        update("jobs", job.$id, data),
        ...next,
      ],
      data,
    );
  }

  async function retry(input: {
    job: JobRecord;
    leaseOwner: string;
    errorCode: string;
    failureClass: FailureClass;
    nextActionAt: string;
  }): Promise<JobRecord> {
    if (input.job.status !== "leased" || input.job.leaseOwner !== input.leaseOwner) {
      throw new AppError("lease_lost", "Caller does not hold lease for retry");
    }
    if (input.job.pendingOperation !== undefined) {
      return hold({
        job: input.job,
        leaseOwner: input.leaseOwner,
        errorCode: "uncertain_operation",
        failureClass: "uncertain",
      });
    }
    const resolved = resolveFailureOutcome(
      input.failureClass,
      input.errorCode,
      input.job.attempt,
      input.job.maxAttempts,
    );
    const isPdf = isPdfJob(input.job);
    const nowIso = clock.nowIso();
    const orderRow = await store.get("orders", input.job.orderId);
    const order = orderRow ? rowToOrder(orderRow) : null;
    // Without its PDF or its delivery a report is not lost, so no order ends because of that.
    const outcome =
      resolved.status === "failed" && waitsForPerson(input.job, order)
        ? {
            ...resolved,
            status: "review_hold" as const,
            errorCode: isPdf ? input.errorCode : "delivery_stopped",
          }
        : resolved;
    assertJobTransition(input.job.status, outcome.status);
    const pdfState = isPdf && order ? pdfOrderState(input.job, order) : null;
    const isOver = isPdf ? pdfState === null : order && CLOSED_ORDER_STATUSES.has(order.status);
    if (!order || isOver) {
      const data = {
        status: "failed" as const,
        leaseOwner: null,
        lastErrorCode: !order ? "order_missing" : isPdf ? "order_state_invalid" : "order_closed",
        lastErrorClass: "permanent" as const,
        finishedAt: nowIso,
      };
      return commitJobCas(
        input.job,
        [revCas(input.job), { kind: "update", table: "jobs", rowId: input.job.$id, data }],
        data,
      );
    }
    const orderStatus: OrderStatus | undefined =
      outcome.status === "review_hold"
        ? "review_hold"
        : outcome.status === "failed"
          ? "failed"
          : undefined;
    const orderOps = await tryOrderOps(
      input.job.orderId,
      pdfState === "finished" ? undefined : orderStatus,
      {
        failureCode: outcome.errorCode,
        ...(outcome.status === "failed" ? { closedAt: nowIso } : {}),
      },
    );

    const data = {
      status: outcome.status,
      leaseOwner: null,
      lastErrorCode: outcome.errorCode,
      lastErrorClass: outcome.errorClass,
      nextActionAt: outcome.shouldRetry ? input.nextActionAt : nowIso,
      ...(outcome.status === "failed" ? { finishedAt: nowIso } : {}),
    };
    return commitJobCas(
      input.job,
      [
        revCas(input.job),
        ...orderOps,
        { kind: "update", table: "jobs", rowId: input.job.$id, data },
      ],
      data,
    );
  }

  async function hold(input: {
    job: JobRecord;
    leaseOwner: string;
    errorCode: string;
    failureClass: FailureClass;
  }): Promise<JobRecord> {
    if (input.job.status !== "leased" || input.job.leaseOwner !== input.leaseOwner) {
      throw new AppError("lease_lost", "Caller does not hold lease for hold");
    }
    assertJobTransition(input.job.status, "review_hold");
    const orderRow = await store.get("orders", input.job.orderId);
    const order = orderRow ? rowToOrder(orderRow) : null;
    // A PDF of an older version, or of a finished order, says nothing about the order itself.
    const mayAsk =
      order !== null &&
      (isPdfJob(input.job)
        ? pdfOrderState(input.job, order) === "waiting"
        : !CLOSED_ORDER_STATUSES.has(order.status));
    const orderOps = mayAsk
      ? await tryOrderOps(input.job.orderId, "review_hold", {
          failureCode: input.errorCode,
        })
      : [];
    const data = {
      status: "review_hold" as const,
      leaseOwner: null,
      lastErrorCode: input.errorCode,
      lastErrorClass: input.failureClass,
    };
    return commitJobCas(
      input.job,
      [
        revCas(input.job),
        ...orderOps,
        { kind: "update", table: "jobs", rowId: input.job.$id, data },
      ],
      data,
    );
  }

  async function beginOperation(input: {
    job: JobRecord;
    leaseOwner: string;
    operationKey: string;
    counterId: string;
    amount: number;
    effectiveLimit: number;
    /** Counters that must have room for the same amount. */
    moreCounters?: readonly { readonly counterId: string; readonly effectiveLimit: number }[];
    /** Rows saved only if the reservation is. */
    records?: readonly RowOperation[];
    /** Renews the lease, so it cannot run out during the call. */
    leaseSeconds?: number;
  }): Promise<JobRecord> {
    if (input.job.status !== "leased" || input.job.leaseOwner !== input.leaseOwner) {
      throw new AppError("lease_lost", "Caller does not hold lease for beginOperation");
    }
    if (input.job.pendingOperation !== undefined) {
      throw new AppError("invalid", "Cannot begin a second operation while one is pending");
    }
    if (!Number.isInteger(input.amount) || input.amount < 1) {
      throw new AppError("invalid", "Reservation amount must be a positive integer");
    }
    const reserveOps: RowOperation[] = [];
    for (const counter of [input, ...(input.moreCounters ?? [])]) {
      const counterRow = await store.get("usage_counters", counter.counterId);
      if (!counterRow) {
        throw new AppError("not_found", "Usage counter not found");
      }
      reserveOps.push({
        kind: "increment",
        table: "usage_counters",
        rowId: counter.counterId,
        column: "consumed",
        by: input.amount,
        max: Math.min(rowToCounter(counterRow).hardLimit, counter.effectiveLimit),
      });
    }
    const data = {
      pendingOperation: input.operationKey,
      ...(input.leaseSeconds !== undefined
        ? { nextActionAt: addSecondsIso(clock.nowIso(), input.leaseSeconds) }
        : {}),
    };
    return commitJobCas(
      input.job,
      [
        revCas(input.job),
        ...reserveOps,
        ...(input.records ?? []),
        { kind: "update", table: "jobs", rowId: input.job.$id, data },
      ],
      { ...data, leaseOwner: input.leaseOwner, status: "leased" },
      {
        onLimit(fresh) {
          if (!fresh || Number(fresh.rev) !== input.job.rev) {
            throw new AppError("stale", "Job revision changed during reservation");
          }
          throw new AppError("quota_exhausted", "Usage counter limit reached");
        },
      },
    );
  }

  async function settleOperation(input: {
    job: JobRecord;
    leaseOwner: string;
    counterId: string;
    reservedAmount: number;
    unusedAmount: number;
    stage: string;
    checkpointJson: string;
    leaseSeconds: number;
  }): Promise<JobRecord> {
    if (input.job.status !== "leased" || input.job.leaseOwner !== input.leaseOwner) {
      throw new AppError("lease_lost", "Caller does not hold lease for settleOperation");
    }
    if (!input.job.pendingOperation) {
      throw new AppError("invalid", "No pendingOperation to settle");
    }
    if (
      !Number.isInteger(input.reservedAmount) ||
      input.reservedAmount < 1 ||
      !Number.isInteger(input.unusedAmount) ||
      input.unusedAmount < 0 ||
      input.unusedAmount > input.reservedAmount
    ) {
      throw new AppError("invalid", "unusedAmount must be between 0 and reservedAmount");
    }
    const nextActionAt = addSecondsIso(clock.nowIso(), input.leaseSeconds);
    const data = {
      pendingOperation: null,
      stage: input.stage,
      checkpointJson: input.checkpointJson,
      nextActionAt,
    };
    const ops: RowOperation[] = [revCas(input.job)];
    if (input.unusedAmount > 0) {
      ops.push({
        kind: "decrement",
        table: "usage_counters",
        rowId: input.counterId,
        column: "consumed",
        by: input.unusedAmount,
        min: 0,
      });
    }
    ops.push({ kind: "update", table: "jobs", rowId: input.job.$id, data });
    return commitJobCas(input.job, ops, {
      ...data,
      leaseOwner: input.leaseOwner,
      status: "leased",
    });
  }

  /**
   * Ends a pending operation together with its records and what happens to the job next, in one
   * transaction. A worker that stops can therefore never leave a paid call that looks undone.
   */
  async function endOperation(input: {
    job: JobRecord;
    leaseOwner: string;
    records: readonly RowOperation[];
    next:
      | { readonly kind: "continue"; readonly leaseSeconds: number }
      | { readonly kind: "retry"; readonly errorCode: string; readonly nextActionAt: string }
      | {
          readonly kind: "hold";
          readonly errorCode: string;
          readonly failureClass: FailureClass;
          /** The result is unknown: the note stays until a person decides. */
          readonly keepPending?: boolean;
        };
  }): Promise<JobRecord> {
    const { job, next } = input;
    if (job.status !== "leased" || job.leaseOwner !== input.leaseOwner) {
      throw new AppError("lease_lost", "Caller does not hold lease for endOperation");
    }
    if (!job.pendingOperation) throw new AppError("invalid", "No pendingOperation to end");
    let orderOps: RowOperation[] = [];
    let data: RowData;
    if (next.kind === "continue") {
      data = {
        status: "leased",
        leaseOwner: input.leaseOwner,
        pendingOperation: null,
        nextActionAt: addSecondsIso(clock.nowIso(), next.leaseSeconds),
      };
    } else if (next.kind === "retry") {
      assertJobTransition(job.status, "retry_wait");
      data = {
        status: "retry_wait",
        leaseOwner: null,
        pendingOperation: null,
        // Repeats of a call have their own limit, so they do not use up the job's attempts.
        attempt: Math.max(0, job.attempt - 1),
        lastErrorCode: next.errorCode,
        lastErrorClass: "transient",
        nextActionAt: next.nextActionAt,
      };
    } else {
      assertJobTransition(job.status, "review_hold");
      const orderRow = await store.get("orders", job.orderId);
      const order = orderRow ? rowToOrder(orderRow) : null;
      if (order && !CLOSED_ORDER_STATUSES.has(order.status)) {
        orderOps = await tryOrderOps(job.orderId, "review_hold", { failureCode: next.errorCode });
      }
      data = {
        status: "review_hold",
        leaseOwner: null,
        pendingOperation: next.keepPending ? job.pendingOperation : null,
        lastErrorCode: next.errorCode,
        lastErrorClass: next.failureClass,
      };
    }
    return commitJobCas(
      job,
      [
        revCas(job),
        ...orderOps,
        ...input.records,
        { kind: "update", table: "jobs", rowId: job.$id, data },
      ],
      data,
    );
  }

  async function getById(jobId: string): Promise<JobRecord | null> {
    const row = await store.get("jobs", jobId);
    return row ? rowToJob(row) : null;
  }

  return {
    tryClaimJob,
    claimNext,
    checkpoint,
    yieldForBudget,
    finish,
    finishReport,
    finishPdf,
    retry,
    hold,
    beginOperation,
    settleOperation,
    endOperation,
    getById,
  };
}
