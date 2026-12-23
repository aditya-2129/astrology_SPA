import { canonicalJson } from "@arthaveda/core";
import {
  SYNTHETIC_COUNTER,
  SYNTHETIC_PRODUCT,
  SYNTHETIC_PRODUCT_VERSION,
  type Row,
  type RowData,
  type RowStore,
  type TableId,
} from "@arthaveda/database";

export interface SeedConflict {
  readonly table: TableId;
  readonly rowId: string;
  readonly reason: string;
}

export interface SeedResult {
  readonly created: readonly string[];
  readonly unchanged: readonly string[];
  readonly conflicts: readonly SeedConflict[];
}

interface SeedEntry {
  readonly table: TableId;
  readonly rowId: string;
  readonly data: RowData;
}

function normalizeForCompare(table: TableId, key: string, value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
    const ms = Date.parse(value);
    if (!Number.isNaN(ms)) return new Date(ms).toISOString();
  }
  if (table === "usage_counters" && key === "consumed") return null;
  return value;
}

function sameSeedData(table: TableId, existing: Row, expected: RowData): boolean {
  const actualProj: Record<string, unknown> = {};
  const expectedProj: Record<string, unknown> = {};
  for (const key of Object.keys(expected).sort()) {
    if (table === "usage_counters" && key === "consumed") continue;
    actualProj[key] = normalizeForCompare(table, key, existing[key]);
    expectedProj[key] = normalizeForCompare(table, key, expected[key]);
  }
  return canonicalJson(actualProj) === canonicalJson(expectedProj);
}

export async function seedSyntheticFixtures(store: RowStore): Promise<SeedResult> {
  const entries: SeedEntry[] = [
    { table: "products", rowId: SYNTHETIC_PRODUCT.rowId, data: SYNTHETIC_PRODUCT.data },
    {
      table: "product_versions",
      rowId: SYNTHETIC_PRODUCT_VERSION.rowId,
      data: SYNTHETIC_PRODUCT_VERSION.data,
    },
    { table: "usage_counters", rowId: SYNTHETIC_COUNTER.rowId, data: SYNTHETIC_COUNTER.data },
  ];

  const created: string[] = [];
  const unchanged: string[] = [];
  const conflicts: SeedConflict[] = [];

  for (const entry of entries) {
    const existing = await store.get(entry.table, entry.rowId);
    if (!existing) {
      await store.commit([
        {
          kind: "create",
          table: entry.table,
          rowId: entry.rowId,
          data: entry.data,
        },
      ]);
      created.push(`${entry.table}:${entry.rowId}`);
      continue;
    }
    if (sameSeedData(entry.table, existing, entry.data)) {
      unchanged.push(`${entry.table}:${entry.rowId}`);
    } else {
      conflicts.push({
        table: entry.table,
        rowId: entry.rowId,
        reason: "existing_row_differs",
      });
    }
  }

  return { created, unchanged, conflicts };
}
