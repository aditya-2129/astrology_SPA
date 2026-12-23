import { canonicalJson, digestCanonical, isStoreError, rowIdFrom } from "@arthaveda/core";
import type { RowStore } from "@arthaveda/database";
import type { LedgerEntry } from "./plan.ts";

export const MIGRATION_TOOL_VERSION = "0.2.0";

export async function readLedgerEntries(store: RowStore): Promise<LedgerEntry[]> {
  try {
    const rows = await store.list("settings", {
      filters: [
        { field: "scope", op: "eq", value: "system" },
        { field: "scopeId", op: "eq", value: "*" },
      ],
      limit: 100,
    });
    const entries: LedgerEntry[] = [];
    for (const row of rows) {
      if (typeof row.settingKey === "string" && row.settingKey.startsWith("migration:")) {
        if (typeof row.valueJson === "string") {
          const parsed = JSON.parse(row.valueJson) as LedgerEntry;
          entries.push(parsed);
        }
      }
    }
    return entries;
  } catch (err) {
    if (isStoreError(err) && err.code === "not_found") {
      return [];
    }
    throw err;
  }
}

export async function writeLedgerEntry(store: RowStore, entry: LedgerEntry): Promise<boolean> {
  const rowId = rowIdFrom("mig_", entry.migrationId);
  const existing = await store.get("settings", rowId);
  if (existing) {
    return false;
  }
  const valueJson = canonicalJson(entry);
  await store.commit([
    {
      kind: "create",
      table: "settings",
      rowId,
      data: {
        scope: "system",
        scopeId: "*",
        settingKey: `migration:${entry.migrationId}`,
        version: 1,
        status: "published",
        valueType: "json",
        valueJson,
        checksum: digestCanonical(entry),
        isPublic: false,
        rev: 0,
      },
    },
  ]);
  return true;
}
