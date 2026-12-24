/**
 * Money and records of calls to a paid provider. Every call is reserved before it is sent and
 * settled afterwards, each in one transaction with the job.
 * See docs/phase-07/implementation-plan.md sections 7 and 8.
 */
import { setTimeout as delay } from "node:timers/promises";
import {
  AppError,
  canonicalJson,
  defaultClock,
  digest,
  isAppError,
  isStoreError,
  keyedDigest,
  latestEndDate,
  rowIdFrom,
  todayInIndia,
  type Clock,
  type FailureClass,
  type FieldCipher,
} from "@arthaveda/core";
import { MAX_QUERY_LIMIT, type Row, type RowOperation, type RowStore } from "../store/port.ts";
import { createJobsRepository, type JobRecord } from "./jobs.ts";
import { update } from "./row-ops.ts";
import { createUsageRepository, type UsageCounterRecord } from "./usage.ts";

export type ProviderMode = "simulated" | "live";
export type UsageStatus = "reserved" | "confirmed" | "released" | "uncertain";

export interface UsageRecord {
  readonly $id: string;
  readonly operationKey: string;
  readonly mode: ProviderMode;
  readonly jobId: string;
  readonly status: UsageStatus;
  readonly estimatedMicros: number;
  readonly errorCode?: string;
  readonly rev: number;
}

export function rowToUsage(row: Row): UsageRecord {
  return {
    $id: row.$id,
    operationKey: String(row.operationKey),
    mode: row.mode as ProviderMode,
    jobId: String(row.jobId),
    status: row.status as UsageStatus,
    estimatedMicros: Number(row.estimatedMicros),
    ...(typeof row.errorCode === "string" ? { errorCode: row.errorCode } : {}),
    rev: Number(row.rev),
  };
}

export interface CallLimits {
  readonly reportMicros: number;
  readonly dayMicros: number;
  readonly monthMicros: number;
}

export type BudgetScope = "report" | "day" | "month";

/** One day and one month in Indian time. Simulated and real money have separate counters. */
export function spendPeriods(mode: ProviderMode, nowMs: number) {
  const day = todayInIndia(nowMs);
  const month = day.slice(0, 7);
  const midnight = (date: string) => new Date(`${date}T00:00:00.000+05:30`).toISOString();
  const nextDay = todayInIndia(nowMs + 24 * 60 * 60 * 1000);
  const [year, number] = month.split("-").map(Number) as [number, number];
  const nextMonth =
    number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, "0")}`;
  const metric = `astrology_${mode}`;
  return {
    day: { metric, period: day, start: midnight(day), end: midnight(nextDay) },
    month: {
      metric,
      period: month,
      start: midnight(`${month}-01`),
      end: midnight(`${nextMonth}-01`),
    },
  };
}

export interface CallToReserve {
  /** The position in the call plan, such as `planets`. Never a value about the person. */
  readonly slot: string;
  readonly providerKey: string;
  readonly endpointId: string;
  readonly costMicros: number;
  readonly currency: string;
}

export interface Reservation {
  readonly operationKey: string;
  readonly usageId: string;
  readonly endpointId: string;
  readonly costMicros: number;
  readonly counterIds: readonly string[];
}

export interface AnswerToSave {
  /** What must be the same for the answer to be used again. */
  readonly match: string;
  readonly sourceVersion: string;
  readonly value: unknown;
}

export interface ProviderCallsDeps {
  readonly store: RowStore;
  readonly clock?: Clock;
  readonly cipher: FieldCipher;
  readonly lookupKey: Buffer;
  readonly mode: ProviderMode;
  readonly limits: CallLimits;
  /** Waiting between attempts to save, when another worker was changing the same counter. */
  readonly sleep?: (ms: number) => Promise<unknown>;
}

export interface CallOrder {
  readonly $id: string;
  readonly placedAt: string;
  readonly birthProfileId?: string;
}

const isBusy = (error: unknown) =>
  (isStoreError(error) || isAppError(error)) &&
  (error.code === "conflict" || error.code === "unavailable");

export function createProviderCallsRepository(deps: ProviderCallsDeps) {
  const { store, cipher, lookupKey, mode, limits } = deps;
  const clock = deps.clock ?? defaultClock;
  const sleep = deps.sleep ?? delay;
  const jobs = createJobsRepository({ store, clock });
  const usage = createUsageRepository(store);

  /**
   * Saving again is safe: the job's version number lets one of the attempts through. This repeats
   * our own transaction only, never a request to the provider.
   */
  async function saving<T>(run: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await run();
      } catch (error) {
        if (!isBusy(error) || attempt === 6) throw error;
        await sleep(attempt * 40 + Math.random() * 80);
      }
    }
  }

  async function counters() {
    const periods = spendPeriods(mode, clock.nowMs());
    const ensure = (p: (typeof periods)["day"], hardLimit: number) =>
      usage.ensureCounter({
        metric: p.metric,
        period: p.period,
        unit: "micros",
        periodStart: p.start,
        periodEnd: p.end,
        hardLimit,
      });
    return {
      day: await ensure(periods.day, limits.dayMicros),
      month: await ensure(periods.month, limits.monthMicros),
    };
  }
  /** The stored limit can be lower than ours, and is never trusted when it is higher. */
  const left = (counter: UsageCounterRecord, limit: number) =>
    Math.min(counter.hardLimit, limit) - counter.consumed;

  async function usageOf(orderId: string): Promise<readonly UsageRecord[]> {
    const rows = await store.list("provider_usage", {
      filters: [{ field: "orderId", op: "eq", value: orderId }],
      limit: MAX_QUERY_LIMIT,
    });
    // The report limit is reached long before. Counting only a part would hide money.
    if (rows.length >= MAX_QUERY_LIMIT) throw new AppError("invalid", "Too many usage rows");
    return rows.map(rowToUsage).filter((u) => u.mode === mode);
  }

  const spent = (rows: readonly UsageRecord[]) =>
    rows.reduce((sum, u) => sum + (u.status === "released" ? 0 : u.estimatedMicros), 0);

  /** The first limit that has no room for the amount, or null. Changes nothing. */
  async function blockedBy(orderId: string, micros: number): Promise<BudgetScope | null> {
    if (spent(await usageOf(orderId)) + micros > limits.reportMicros) return "report";
    const { day, month } = await counters();
    if (left(month, limits.monthMicros) < micros) return "month";
    return left(day, limits.dayMicros) < micros ? "day" : null;
  }

  /**
   * Takes the money, writes the usage row and notes the call on the job: all of it or nothing.
   * The caller may send only after this returned `ok`.
   */
  async function reserve(input: {
    readonly job: JobRecord;
    readonly leaseOwner: string;
    readonly leaseSeconds: number;
    readonly call: CallToReserve;
  }): Promise<
    | { readonly ok: true; readonly job: JobRecord; readonly reservation: Reservation }
    | { readonly ok: false; readonly full: BudgetScope }
  > {
    const { job, call } = input;
    const earlier = await usageOf(job.orderId);
    if (spent(earlier) + call.costMicros > limits.reportMicros)
      return { ok: false, full: "report" };
    const prefix = `${job.$id}:${call.slot}:`;
    const number = earlier.filter((u) => u.operationKey.startsWith(prefix)).length + 1;
    const operationKey = `${prefix}${number}`;
    const usageId = rowIdFrom("pus_", operationKey);
    const both = await counters();
    try {
      const reserved = await saving(() =>
        jobs.beginOperation({
          job,
          leaseOwner: input.leaseOwner,
          leaseSeconds: input.leaseSeconds,
          operationKey,
          amount: call.costMicros,
          counterId: both.day.$id,
          effectiveLimit: limits.dayMicros,
          moreCounters: [{ counterId: both.month.$id, effectiveLimit: limits.monthMicros }],
          records: [
            {
              kind: "create",
              table: "provider_usage",
              rowId: usageId,
              data: {
                operationKey,
                mode,
                providerKey: call.providerKey,
                endpointId: call.endpointId,
                orderId: job.orderId,
                jobId: job.$id,
                status: "reserved",
                units: 1,
                estimatedMicros: call.costMicros,
                currency: call.currency,
                reservedAt: clock.nowIso(),
                rev: 0,
              },
            },
          ],
        }),
      );
      return {
        ok: true,
        job: reserved,
        reservation: {
          operationKey,
          usageId,
          endpointId: call.endpointId,
          costMicros: call.costMicros,
          counterIds: [both.day.$id, both.month.$id],
        },
      };
    } catch (error) {
      if (!isAppError(error) || error.code !== "quota_exhausted") throw error;
      const now = await counters();
      return {
        ok: false,
        full: left(now.month, limits.monthMicros) < call.costMicros ? "month" : "day",
      };
    }
  }

  const usageOps = (
    reservation: Reservation,
    status: UsageStatus,
    errorCode?: string,
  ): RowOperation[] => [
    {
      kind: "increment",
      table: "provider_usage",
      rowId: reservation.usageId,
      column: "rev",
      by: 1,
      max: 1,
    },
    update("provider_usage", reservation.usageId, {
      status,
      settledAt: clock.nowIso(),
      ...(status === "confirmed" ? { actualMicros: reservation.costMicros } : {}),
      ...(status === "released" ? { actualMicros: 0 } : {}),
      ...(errorCode !== undefined ? { errorCode } : {}),
    }),
  ];

  /** Saves the encrypted answer, confirms the cost and clears the note. */
  async function saveAnswer(input: {
    readonly job: JobRecord;
    readonly leaseOwner: string;
    readonly leaseSeconds: number;
    readonly order: CallOrder;
    readonly reservation: Reservation;
    readonly answer: AnswerToSave;
  }): Promise<JobRecord> {
    const { reservation, answer, order } = input;
    const rowId = rowIdFrom("cal_", reservation.operationKey);
    const cacheHash = matchHash(answer.match);
    const resultSealed = cipher.seal(
      { table: "calculation_cache", rowId, column: "resultSealed" },
      canonicalJson({ cacheHash, value: answer.value }),
    );
    return saving(() =>
      jobs.endOperation({
        job: input.job,
        leaseOwner: input.leaseOwner,
        records: [
          ...usageOps(reservation, "confirmed"),
          {
            kind: "create",
            table: "calculation_cache",
            rowId,
            data: {
              cacheHash,
              mode,
              scopeType: "order",
              scopeId: order.$id,
              ...(order.birthProfileId ? { birthProfileId: order.birthProfileId } : {}),
              endpointId: reservation.endpointId,
              status: "fresh",
              resultSealed,
              // Of the encrypted text: a digest of the answer itself could be guessed.
              resultChecksum: digest(resultSealed),
              sourceVersion: answer.sourceVersion,
              calculatedAt: clock.nowIso(),
              expiresAt: latestEndDate(order.placedAt),
            },
          },
        ],
        next: { kind: "continue", leaseSeconds: input.leaseSeconds },
      }),
    );
  }

  /** Records a call without a usable answer, together with what happens to the job. */
  async function endWithoutAnswer(input: {
    readonly job: JobRecord;
    readonly leaseOwner: string;
    readonly reservation: Reservation;
    readonly errorCode: string;
    /** released only when the request was certainly never sent. */
    readonly status: "confirmed" | "released" | "uncertain";
    readonly next:
      | { readonly kind: "retry"; readonly nextActionAt: string }
      | { readonly kind: "hold"; readonly failureClass: FailureClass };
  }): Promise<JobRecord> {
    const { reservation, errorCode, status, next } = input;
    const refund: RowOperation[] =
      status === "released"
        ? reservation.counterIds.map((rowId) => ({
            kind: "decrement",
            table: "usage_counters",
            rowId,
            column: "consumed",
            by: reservation.costMicros,
            min: 0,
          }))
        : [];
    return saving(() =>
      jobs.endOperation({
        job: input.job,
        leaseOwner: input.leaseOwner,
        records: [...refund, ...usageOps(reservation, status, errorCode)],
        next:
          next.kind === "retry"
            ? { ...next, errorCode }
            : { ...next, errorCode, keepPending: status === "uncertain" },
      }),
    );
  }

  const matchHash = (match: string) => keyedDigest(lookupKey, "calculation-answer", match);

  /** The saved answers of an order. `find` throws `invalid` for one that was damaged. */
  async function savedAnswers(orderId: string) {
    const rows = await store.list("calculation_cache", {
      filters: [{ field: "scopeId", op: "eq", value: orderId }],
      limit: MAX_QUERY_LIMIT,
    });
    if (rows.length >= MAX_QUERY_LIMIT) throw new AppError("invalid", "Too many saved answers");
    const byHash = new Map(
      rows.filter((r) => r.status !== "invalid").map((r) => [String(r.cacheHash), r]),
    );
    return {
      find(match: string): { readonly value: unknown } | null {
        const cacheHash = matchHash(match);
        const row = byHash.get(cacheHash);
        if (!row) return null;
        const damaged = () => new AppError("invalid", "Saved answer is damaged", "answer_damaged");
        const sealed = String(row.resultSealed ?? "");
        if (row.mode !== mode || row.status !== "fresh") throw damaged();
        if (digest(sealed) !== row.resultChecksum) throw damaged();
        const place = { table: "calculation_cache", rowId: row.$id, column: "resultSealed" };
        let opened: { cacheHash?: unknown; value?: unknown };
        try {
          opened = JSON.parse(cipher.open(place, sealed)) as typeof opened;
        } catch {
          throw damaged();
        }
        // The question is sealed in as well, so two saved answers cannot be exchanged.
        if (opened.cacheHash !== cacheHash) throw damaged();
        return { value: opened.value };
      },
    };
  }

  return { blockedBy, reserve, saveAnswer, endWithoutAnswer, savedAnswers, usageOf };
}

/** Empties saved answers. The row stays, and nothing in it comes from the birth details. */
export const emptyAnswerOps = (rows: readonly Row[]): RowOperation[] =>
  rows.map((row) =>
    update("calculation_cache", row.$id, {
      status: "invalid",
      cacheHash: digest(`erased:${row.$id}`),
      resultSealed: null,
      resultChecksum: digest(`erased:checksum:${row.$id}`),
      birthProfileId: null,
    }),
  );

export async function savedAnswerRows(store: RowStore, orderId: string): Promise<Row[]> {
  const rows = await store.list("calculation_cache", {
    filters: [{ field: "scopeId", op: "eq", value: orderId }],
    limit: MAX_QUERY_LIMIT,
  });
  return rows.filter((row) => row.status !== "invalid");
}
