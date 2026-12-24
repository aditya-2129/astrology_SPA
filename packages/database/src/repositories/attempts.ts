/**
 * Attempt limits in `usage_counters`, so they survive restarts and are shared by every instance.
 * Callers pass keyed tags as subjects, never an address, number or email.
 */
import { isStoreError, rowIdFrom, type AttemptLimit } from "@arthaveda/core";
import type { RowOperation, RowStore } from "../store/port.ts";

export interface AttemptCounter {
  readonly name: string;
  readonly metric: string;
  readonly max: number;
  readonly rowId: string;
  readonly key: string;
  readonly start: string;
  readonly end: string;
}

export function attemptCounter(input: {
  prefix: string;
  metric: string;
  name: string;
  subject: string;
  limit: AttemptLimit;
  nowMs: number;
}): AttemptCounter {
  const windowMs = input.limit.windowSeconds * 1000;
  const start = Math.floor(input.nowMs / windowMs) * windowMs;
  const key = `${input.prefix}:${input.name}:${input.subject}:${start}`;
  return {
    name: input.name,
    metric: input.metric,
    max: input.limit.max,
    key,
    rowId: rowIdFrom("ctr_", key),
    start: new Date(start).toISOString(),
    end: new Date(start + windowMs).toISOString(),
  };
}

export function attemptCounterRow(
  counter: Omit<AttemptCounter, "name"> & { readonly consumed: number },
): RowOperation {
  return {
    kind: "create",
    table: "usage_counters",
    rowId: counter.rowId,
    data: {
      counterKey: counter.key,
      metric: counter.metric,
      unit: "count",
      periodStart: counter.start,
      periodEnd: counter.end,
      hardLimit: counter.max,
      consumed: counter.consumed,
    },
  };
}

export type AttemptResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      /** Null when parallel requests kept colliding. */
      readonly full: AttemptCounter | null;
      readonly retryAfter: number;
    };

/**
 * Takes one attempt from every counter in a single transaction, or none. Throws when counters
 * cannot be read or written: the caller must then refuse, never continue uncounted.
 */
export async function takeAttempts(
  store: RowStore,
  counters: readonly AttemptCounter[],
  nowMs: () => number,
): Promise<AttemptResult> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const rows = await Promise.all(counters.map((c) => store.get("usage_counters", c.rowId)));
    // Checked before creating anything, so a locked-out caller cannot add rows.
    const full = counters.find((c, i) => Number(rows[i]?.consumed ?? 0) >= c.max);
    if (full) {
      const left = Math.ceil((Date.parse(full.end) - nowMs()) / 1000);
      return { ok: false, full, retryAfter: Math.max(1, left) };
    }
    for (const [i, c] of counters.entries()) {
      if (rows[i]) continue;
      try {
        await store.commit([attemptCounterRow({ ...c, consumed: 0 })]);
      } catch (error) {
        if (!isStoreError(error) || error.code !== "conflict") throw error;
      }
    }
    try {
      await store.commit(
        counters.map((c) => ({
          kind: "increment" as const,
          table: "usage_counters" as const,
          rowId: c.rowId,
          column: "consumed",
          by: 1,
          max: c.max,
        })),
      );
      return { ok: true };
    } catch (error) {
      if (!isStoreError(error) || (error.code !== "conflict" && error.code !== "limit")) {
        throw error;
      }
    }
  }
  return { ok: false, full: null, retryAfter: 1 };
}
