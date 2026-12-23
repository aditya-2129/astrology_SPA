import {
  AppError,
  addSecondsIso,
  assertJobTransition,
  assertOrderTransition,
  defaultClock,
  isStoreError,
  resolveFailureOutcome,
  rowIdFrom,
  type Clock,
  type FailureClass,
  type JobStatus,
  type OrderStatus,
} from "@arthaveda/core";
import type { Row, RowOperation, RowStore } from "../store/port.ts";
import { rowToOrder } from "./orders.ts";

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

  const CLOSED_ORDER_STATUSES: ReadonlySet<OrderStatus> = new Set([
    "completed",
    "failed",
    "cancelled",
  ]);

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
    const orderClosed = order !== null && CLOSED_ORDER_STATUSES.has(order.status);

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
      try {
        await store.commit([
          revCas(observed),
          ...orderOps,
          {
            kind: "update",
            table: "jobs",
            rowId: observed.$id,
            data: {
              status: "review_hold",
              leaseOwner: null,
              attempt: observed.attempt + 1,
              lastErrorCode: "uncertain_operation",
              lastErrorClass: "uncertain",
            },
          },
        ]);
      } catch (error) {
        if (isStoreError(error) && error.code === "limit") return null;
        throw error;
      }
      const held = await store.get("jobs", observed.$id);
      return held ? { job: rowToJob(held), heldForUncertainOperation: true } : null;
    }

    // R-2: Closed or missing order fails only the job and lets claimNext continue.
    if (!order || orderClosed) {
      const errorCode = !order ? "order_missing" : "order_closed";
      try {
        await store.commit([
          revCas(observed),
          {
            kind: "update",
            table: "jobs",
            rowId: observed.$id,
            data: {
              status: "failed",
              leaseOwner: null,
              lastErrorCode: errorCode,
              lastErrorClass: "permanent",
              finishedAt: nowIso,
            },
          },
        ]);
      } catch (error) {
        if (isStoreError(error) && error.code === "limit") return null;
        throw error;
      }
      return null;
    }

    if (observed.attempt >= observed.maxAttempts) {
      const orderOps = await tryOrderOps(observed.orderId, "failed", {
        failureCode: "attempts_exhausted",
        closedAt: nowIso,
      });
      try {
        await store.commit([
          revCas(observed),
          ...orderOps,
          {
            kind: "update",
            table: "jobs",
            rowId: observed.$id,
            data: {
              status: "failed",
              leaseOwner: null,
              lastErrorCode: "attempts_exhausted",
              lastErrorClass: "transient",
              finishedAt: nowIso,
            },
          },
        ]);
      } catch (error) {
        if (isStoreError(error) && error.code === "limit") return null;
        throw error;
      }
      return null;
    }

    const nextActionAt = addSecondsIso(nowIso, input.leaseSeconds);
    const orderOps = input.moveOrderToProcessing
      ? await tryOrderOps(observed.orderId, "processing")
      : [];

    try {
      await store.commit([
        revCas(observed),
        ...orderOps,
        {
          kind: "update",
          table: "jobs",
          rowId: observed.$id,
          data: {
            status: "leased",
            leaseOwner: input.leaseOwner,
            attempt: observed.attempt + 1,
            nextActionAt,
            startedAt: observed.startedAt ?? nowIso,
          },
        },
      ]);
    } catch (error) {
      if (isStoreError(error) && error.code === "limit") return null;
      throw error;
    }

    const claimed = await store.get("jobs", observed.$id);
    return claimed ? { job: rowToJob(claimed), heldForUncertainOperation: false } : null;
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
    try {
      await store.commit([
        revCas(input.job),
        {
          kind: "update",
          table: "jobs",
          rowId: input.job.$id,
          data: {
            stage: input.stage,
            checkpointJson: input.checkpointJson,
            nextActionAt,
          },
        },
      ]);
    } catch (error) {
      if (isStoreError(error) && error.code === "limit") {
        throw new AppError("lease_lost", "Lease lost during checkpoint");
      }
      throw error;
    }
    const fresh = await store.get("jobs", input.job.$id);
    if (!fresh) throw new AppError("not_found", "Job missing after checkpoint");
    return rowToJob(fresh);
  }

  async function yieldForBudget(input: {
    job: JobRecord;
    leaseOwner: string;
    stage: string;
    checkpointJson: string;
    nextActionAt: string;
  }): Promise<JobRecord> {
    if (input.job.status !== "leased" || input.job.leaseOwner !== input.leaseOwner) {
      throw new AppError("lease_lost", "Caller does not hold lease for budget yield");
    }
    assertJobTransition(input.job.status, "retry_wait");
    try {
      await store.commit([
        revCas(input.job),
        {
          kind: "update",
          table: "jobs",
          rowId: input.job.$id,
          data: {
            status: "retry_wait",
            leaseOwner: null,
            attempt: Math.max(0, input.job.attempt - 1),
            stage: input.stage,
            checkpointJson: input.checkpointJson,
            nextActionAt: input.nextActionAt,
          },
        },
      ]);
    } catch (error) {
      if (isStoreError(error) && error.code === "limit") {
        throw new AppError("lease_lost", "Lease lost during budget yield");
      }
      throw error;
    }
    const fresh = await store.get("jobs", input.job.$id);
    if (!fresh) throw new AppError("not_found", "Job missing after budget yield");
    return rowToJob(fresh);
  }

  async function finish(input: {
    job: JobRecord;
    leaseOwner: string;
    stage: string;
    checkpointJson?: string;
    nextOrderStatus?: OrderStatus;
    nextJob?: {
      queue: JobQueue;
      kind: JobKind;
      stage: string;
      maxAttempts?: number;
      isSynthetic: boolean;
    };
  }): Promise<JobRecord> {
    if (input.job.status !== "leased" || input.job.leaseOwner !== input.leaseOwner) {
      throw new AppError("lease_lost", "Caller does not hold lease for finish");
    }
    if (input.job.pendingOperation !== undefined) {
      throw new AppError("invalid", "Cannot finish job while an operation is pending");
    }
    assertJobTransition(input.job.status, "succeeded");
    const nowIso = clock.nowIso();
    const orderOps = await tryOrderOps(input.job.orderId, input.nextOrderStatus, {
      ...(input.nextOrderStatus === "completed" ? { closedAt: nowIso } : {}),
    });

    const ops: RowOperation[] = [
      revCas(input.job),
      ...orderOps,
      {
        kind: "update",
        table: "jobs",
        rowId: input.job.$id,
        data: {
          status: "succeeded",
          leaseOwner: null,
          stage: input.stage,
          ...(input.checkpointJson !== undefined ? { checkpointJson: input.checkpointJson } : {}),
          finishedAt: nowIso,
        },
      },
    ];

    if (input.nextJob) {
      const nextJobKey = `${input.job.orderId}:${input.nextJob.kind}:1`;
      const nextJobId = rowIdFrom("job_", nextJobKey);
      ops.push({
        kind: "create",
        table: "jobs",
        rowId: nextJobId,
        data: {
          jobKey: nextJobKey,
          orderId: input.job.orderId,
          queue: input.nextJob.queue,
          kind: input.nextJob.kind,
          status: "queued",
          stage: input.nextJob.stage,
          attempt: 0,
          maxAttempts: input.nextJob.maxAttempts ?? 5,
          nextActionAt: nowIso,
          isSynthetic: input.nextJob.isSynthetic,
          rev: 0,
        },
      });
    }

    try {
      await store.commit(ops);
    } catch (error) {
      if (isStoreError(error) && error.code === "limit") {
        throw new AppError("lease_lost", "Lease lost during finish");
      }
      throw error;
    }
    const fresh = await store.get("jobs", input.job.$id);
    if (!fresh) throw new AppError("not_found", "Job missing after finish");
    return rowToJob(fresh);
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
    // R-4: retrying with an unsettled pendingOperation becomes a review_hold.
    if (input.job.pendingOperation !== undefined) {
      return hold({
        job: input.job,
        leaseOwner: input.leaseOwner,
        errorCode: "uncertain_operation",
        failureClass: "uncertain",
      });
    }
    const outcome = resolveFailureOutcome(
      input.failureClass,
      input.errorCode,
      input.job.attempt,
      input.job.maxAttempts,
    );
    assertJobTransition(input.job.status, outcome.status);
    const nowIso = clock.nowIso();
    const orderStatus: OrderStatus | undefined =
      outcome.status === "review_hold"
        ? "review_hold"
        : outcome.status === "failed"
          ? "failed"
          : undefined;
    const orderOps = await tryOrderOps(input.job.orderId, orderStatus, {
      failureCode: outcome.errorCode,
      ...(outcome.status === "failed" ? { closedAt: nowIso } : {}),
    });

    try {
      await store.commit([
        revCas(input.job),
        ...orderOps,
        {
          kind: "update",
          table: "jobs",
          rowId: input.job.$id,
          data: {
            status: outcome.status,
            leaseOwner: null,
            lastErrorCode: outcome.errorCode,
            lastErrorClass: outcome.errorClass,
            nextActionAt: outcome.shouldRetry ? input.nextActionAt : nowIso,
            ...(outcome.status === "failed" ? { finishedAt: nowIso } : {}),
          },
        },
      ]);
    } catch (error) {
      if (isStoreError(error) && error.code === "limit") {
        throw new AppError("lease_lost", "Lease lost during retry");
      }
      throw error;
    }
    const fresh = await store.get("jobs", input.job.$id);
    if (!fresh) throw new AppError("not_found", "Job missing after retry");
    return rowToJob(fresh);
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
    const orderOps = await tryOrderOps(input.job.orderId, "review_hold", {
      failureCode: input.errorCode,
    });
    try {
      await store.commit([
        revCas(input.job),
        ...orderOps,
        {
          kind: "update",
          table: "jobs",
          rowId: input.job.$id,
          data: {
            status: "review_hold",
            leaseOwner: null,
            lastErrorCode: input.errorCode,
            lastErrorClass: input.failureClass,
          },
        },
      ]);
    } catch (error) {
      if (isStoreError(error) && error.code === "limit") {
        throw new AppError("lease_lost", "Lease lost during hold");
      }
      throw error;
    }
    const fresh = await store.get("jobs", input.job.$id);
    if (!fresh) throw new AppError("not_found", "Job missing after hold");
    return rowToJob(fresh);
  }

  async function beginOperation(input: {
    job: JobRecord;
    leaseOwner: string;
    operationKey: string;
    counterId: string;
    amount: number;
    effectiveLimit: number;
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
    const counterRow = await store.get("usage_counters", input.counterId);
    if (!counterRow) {
      throw new AppError("not_found", "Usage counter not found");
    }
    const cap = Math.min(Number(counterRow.hardLimit), input.effectiveLimit);
    try {
      await store.commit([
        revCas(input.job),
        {
          kind: "increment",
          table: "usage_counters",
          rowId: input.counterId,
          column: "consumed",
          by: input.amount,
          max: cap,
        },
        {
          kind: "update",
          table: "jobs",
          rowId: input.job.$id,
          data: {
            pendingOperation: input.operationKey,
          },
        },
      ]);
    } catch (error) {
      if (isStoreError(error) && error.code === "limit") {
        // Re-read the job to distinguish stale rev from quota exhaustion.
        const fresh = await store.get("jobs", input.job.$id);
        if (!fresh || Number(fresh.rev) !== input.job.rev) {
          throw new AppError("stale", "Job revision changed during reservation");
        }
        throw new AppError("quota_exhausted", "Usage counter limit reached");
      }
      throw error;
    }
    const fresh = await store.get("jobs", input.job.$id);
    if (!fresh) throw new AppError("not_found", "Job missing after beginOperation");
    return rowToJob(fresh);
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
    ops.push({
      kind: "update",
      table: "jobs",
      rowId: input.job.$id,
      data: {
        pendingOperation: null,
        stage: input.stage,
        checkpointJson: input.checkpointJson,
        nextActionAt,
      },
    });
    try {
      await store.commit(ops);
    } catch (error) {
      if (isStoreError(error) && error.code === "limit") {
        throw new AppError("lease_lost", "Lease lost during settleOperation");
      }
      throw error;
    }
    const fresh = await store.get("jobs", input.job.$id);
    if (!fresh) throw new AppError("not_found", "Job missing after settleOperation");
    return rowToJob(fresh);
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
    retry,
    hold,
    beginOperation,
    settleOperation,
    getById,
  };
}
