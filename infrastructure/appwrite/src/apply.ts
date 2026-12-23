import { AppError, digestCanonical, isStoreError } from "@arthaveda/core";
import type {
  AdminPort,
  BucketDefinition,
  ColumnDefinition,
  DatabaseSpec,
  IndexDefinition,
  RowStore,
  TableDefinition,
  TeamDefinition,
} from "@arthaveda/database";
import { MIGRATION_TOOL_VERSION, readLedgerEntries, writeLedgerEntry } from "./ledger.ts";
import {
  buildPlan,
  type MigrationPlan,
  type MigrationSnapshot,
  type PendingFunctionSpec,
  type PlanAction,
} from "./plan.ts";

export interface ApplyOptions {
  readonly target: "mock" | "hosted";
  readonly projectId?: string;
  readonly admin: AdminPort;
  readonly rows: RowStore;
  readonly migrations: readonly MigrationSnapshot[];
  readonly checksums: Record<string, string>;
  readonly pendingFunctions?: readonly PendingFunctionSpec[];
  readonly now?: () => string;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly pollIntervalMs?: number;
  readonly maxPolls?: number;
  readonly maxCreateAttempts?: number;
  readonly retryDelayMs?: number;
}

export interface ApplyResult {
  readonly plan: MigrationPlan;
  readonly createdCount: number;
  readonly ledgerWrites: number;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function waitForStatus(
  read: () => Promise<"available" | "processing" | "deleting" | "stuck" | "failed">,
  resourceKey: string,
  pollIntervalMs: number,
  maxPolls: number,
  sleep: (ms: number) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < maxPolls; i += 1) {
    const status = await read();
    if (status === "available") return;
    if (status === "failed") {
      throw new AppError("resource_failed", `Resource "${resourceKey}" entered failed state`);
    }
    if (status === "stuck") {
      throw new AppError("resource_stuck", `Resource "${resourceKey}" entered stuck state`);
    }
    if (i < maxPolls - 1 && pollIntervalMs > 0) {
      await sleep(pollIntervalMs);
    }
  }
  throw new AppError(
    "resource_timeout",
    `Timed out waiting for "${resourceKey}" to become available`,
  );
}

async function createWithRetry(
  action: PlanAction,
  options: ApplyOptions,
  execute: () => Promise<void>,
): Promise<boolean> {
  const maxAttempts = options.maxCreateAttempts ?? 3;
  const retryDelayMs = options.retryDelayMs ?? 250;
  const sleep = options.sleep ?? defaultSleep;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await execute();
      return true;
    } catch (error) {
      if (isStoreError(error) && error.code === "conflict") {
        const inspected = await options.admin.inspect();
        const recheck = buildPlan({
          target: options.target,
          ...(options.projectId !== undefined ? { projectId: options.projectId } : {}),
          migrations: options.migrations,
          checksums: options.checksums,
          ledgerEntries: [],
          inspected,
        });
        const entry = recheck.actions.find((a) => a.resourceKey === action.resourceKey);
        if (entry?.kind === "match") return false;
        throw new AppError(
          "drift",
          `Conflict creating "${action.resourceKey}" and inspected resource does not match`,
        );
      }
      if (isStoreError(error) && error.code === "unavailable" && attempt < maxAttempts) {
        await sleep(retryDelayMs * attempt);
        continue;
      }
      throw error;
    }
  }
  return false;
}

export async function applyMigrations(options: ApplyOptions): Promise<ApplyResult> {
  const sleep = options.sleep ?? defaultSleep;
  const pollIntervalMs = options.pollIntervalMs ?? 1_000;
  const maxPolls = options.maxPolls ?? 120;
  const now = options.now ?? (() => new Date().toISOString());

  const initialInspected = await options.admin.inspect();
  const hasSettingsInitially = initialInspected.tables.some((t) => t.id === "settings");
  const initialLedger = hasSettingsInitially ? await readLedgerEntries(options.rows) : [];
  const plan = buildPlan({
    target: options.target,
    ...(options.projectId !== undefined ? { projectId: options.projectId } : {}),
    migrations: options.migrations,
    checksums: options.checksums,
    ledgerEntries: initialLedger,
    inspected: initialInspected,
    pendingFunctions: options.pendingFunctions,
  });

  if (plan.hasDrift) {
    const drifted = plan.actions.filter((a) => a.kind === "drift").map((a) => a.resourceKey);
    throw new AppError("drift", `Drift blocks apply: ${drifted.join(", ")}`);
  }

  let createdCount = 0;
  let ledgerWrites = 0;
  const existingLedgerIds = new Set(initialLedger.map((e) => e.migrationId));

  const sortedMigrations = [...options.migrations].sort((a, b) => a.order - b.order);
  for (const mig of sortedMigrations) {
    const migActions = plan.actions.filter((a) => a.migrationId === mig.id && a.kind === "create");
    for (const action of migActions) {
      const created = await createWithRetry(action, options, async () => {
        switch (action.resourceType) {
          case "database":
            await options.admin.createDatabase(action.payload as DatabaseSpec);
            return;
          case "table": {
            const table = action.payload as TableDefinition;
            const dbId = action.databaseId ?? "arthaveda";
            await options.admin.createTable(dbId, table);
            for (const col of table.columns) {
              await waitForStatus(
                () => options.admin.columnStatus(dbId, table.id, col.key),
                `column:${table.id}.${col.key}`,
                pollIntervalMs,
                maxPolls,
                sleep,
              );
            }
            for (const idx of table.indexes) {
              await waitForStatus(
                () => options.admin.indexStatus(dbId, table.id, idx.key),
                `index:${table.id}.${idx.key}`,
                pollIntervalMs,
                maxPolls,
                sleep,
              );
            }
            return;
          }
          case "column": {
            const col = action.payload as ColumnDefinition;
            const dbId = action.databaseId ?? "arthaveda";
            const tableId = action.tableId!;
            await options.admin.createColumn(dbId, tableId, col);
            await waitForStatus(
              () => options.admin.columnStatus(dbId, tableId, col.key),
              action.resourceKey,
              pollIntervalMs,
              maxPolls,
              sleep,
            );
            return;
          }
          case "index": {
            const idx = action.payload as IndexDefinition;
            const dbId = action.databaseId ?? "arthaveda";
            const tableId = action.tableId!;
            await options.admin.createIndex(dbId, tableId, idx);
            await waitForStatus(
              () => options.admin.indexStatus(dbId, tableId, idx.key),
              action.resourceKey,
              pollIntervalMs,
              maxPolls,
              sleep,
            );
            return;
          }
          case "bucket":
            await options.admin.createBucket(action.payload as BucketDefinition);
            return;
          case "team":
            await options.admin.createTeam(action.payload as TeamDefinition);
            return;
          case "function":
            throw new AppError("invalid", "Functions cannot be created by applyMigrations");
        }
      });
      if (created) createdCount += 1;
    }

    // Re-inspect and wait for any processing resources of this migration before writing ledger.
    const postInspected = await options.admin.inspect();
    for (const table of mig.tables ?? []) {
      const inspectedTable = postInspected.tables.find((t) => t.id === table.id);
      if (!inspectedTable) continue;
      for (const col of table.columns) {
        if (inspectedTable.columnStatuses?.[col.key] === "processing") {
          await waitForStatus(
            () => options.admin.columnStatus("arthaveda", table.id, col.key),
            `column:${table.id}.${col.key}`,
            pollIntervalMs,
            maxPolls,
            sleep,
          );
        }
      }
      for (const idx of table.indexes) {
        if (inspectedTable.indexStatuses?.[idx.key] === "processing") {
          await waitForStatus(
            () => options.admin.indexStatus("arthaveda", table.id, idx.key),
            `index:${table.id}.${idx.key}`,
            pollIntervalMs,
            maxPolls,
            sleep,
          );
        }
      }
    }

    if (!existingLedgerIds.has(mig.id)) {
      const verifyInspected = await options.admin.inspect();
      const verifyPlan = buildPlan({
        target: options.target,
        ...(options.projectId !== undefined ? { projectId: options.projectId } : {}),
        migrations: options.migrations,
        checksums: options.checksums,
        ledgerEntries: [],
        inspected: verifyInspected,
      });
      const migEntries = verifyPlan.actions.filter((a) => a.migrationId === mig.id);
      const allMatchedAndAvailable =
        migEntries.length > 0 &&
        migEntries.every((a) => a.kind === "match" && a.reason !== "processing");

      const hasSettingsTable = verifyInspected.tables.some((t) => t.id === "settings");
      if (allMatchedAndAvailable && hasSettingsTable) {
        const wrote = await writeLedgerEntry(options.rows, {
          migrationId: mig.id,
          checksum: digestCanonical(mig),
          toolVersion: MIGRATION_TOOL_VERSION,
          appliedAt: now(),
        });
        if (wrote) {
          ledgerWrites += 1;
          existingLedgerIds.add(mig.id);
        }
      } else if (verifyPlan.hasDrift) {
        const drifted = verifyPlan.actions
          .filter((a) => a.kind === "drift")
          .map((a) => a.resourceKey);
        throw new AppError(
          "drift",
          `Drift detected after applying "${mig.id}": ${drifted.join(", ")}`,
        );
      }
    }
  }

  return { plan, createdCount, ledgerWrites };
}
