import { isStoreError, rowIdFrom } from "@arthaveda/core";
import type { Row, RowStore } from "../store/port.ts";

export interface UsageCounterRecord {
  readonly $id: string;
  readonly counterKey: string;
  readonly metric: string;
  readonly unit: "count" | "micros" | "bytes";
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly hardLimit: number;
  readonly consumed: number;
}

const isAmount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

/** A missing or damaged number means no room, never no limit. */
export function rowToCounter(row: Row): UsageCounterRecord {
  return {
    $id: row.$id,
    counterKey: String(row.counterKey),
    metric: String(row.metric),
    unit: row.unit as "count" | "micros" | "bytes",
    periodStart: String(row.periodStart),
    periodEnd: String(row.periodEnd),
    hardLimit: isAmount(row.hardLimit) ? row.hardLimit : 0,
    consumed: isAmount(row.consumed) ? row.consumed : Number.MAX_SAFE_INTEGER,
  };
}

export function createUsageRepository(store: RowStore) {
  async function ensureCounter(input: {
    metric: string;
    period: string;
    unit: "count" | "micros" | "bytes";
    periodStart: string;
    periodEnd: string;
    hardLimit: number;
  }): Promise<UsageCounterRecord> {
    const counterKey = `${input.metric}:${input.period}`;
    const rowId = rowIdFrom("ctr_", counterKey);
    const data = {
      counterKey,
      metric: input.metric,
      unit: input.unit,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      hardLimit: input.hardLimit,
      consumed: 0,
    };
    // The fixed ID makes creating it twice impossible, so a lost answer is simply tried again.
    for (let attempt = 1; ; attempt += 1) {
      const existing = await store.get("usage_counters", rowId);
      if (existing) return rowToCounter(existing);
      if (attempt > 3) throw new Error(`Counter "${counterKey}" missing after ensureCounter`);
      try {
        await store.commit([{ kind: "create", table: "usage_counters", rowId, data }]);
      } catch (error) {
        const code = isStoreError(error) ? error.code : null;
        if (code !== "conflict" && (code !== "unknown_outcome" || attempt === 3)) throw error;
      }
    }
  }

  async function getById(counterId: string): Promise<UsageCounterRecord | null> {
    const row = await store.get("usage_counters", counterId);
    return row ? rowToCounter(row) : null;
  }

  return { ensureCounter, getById };
}
