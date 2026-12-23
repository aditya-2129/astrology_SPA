import { AppError, canonicalJson, digestCanonical } from "@arthaveda/core";
import type {
  BucketDefinition,
  ColumnDefinition,
  DatabaseSpec,
  IndexDefinition,
  InspectedColumnDefinition,
  InspectedState,
  InspectedTable,
  ResourceStatus,
  TableDefinition,
  TeamDefinition,
} from "@arthaveda/database";

export interface MigrationSnapshot {
  readonly id: string;
  readonly order: number;
  readonly requires: readonly string[];
  readonly database?: DatabaseSpec;
  readonly tables?: readonly TableDefinition[];
  readonly bucket?: BucketDefinition;
  readonly team?: TeamDefinition;
}

export interface LedgerEntry {
  readonly migrationId: string;
  readonly checksum: string;
  readonly toolVersion: string;
  readonly appliedAt: string;
}

export interface PendingFunctionSpec {
  readonly id: string;
  readonly note: string;
}

export type PlanActionKind = "create" | "match" | "drift" | "unmanaged" | "pending";

export interface PlanAction {
  readonly kind: PlanActionKind;
  readonly resourceType: "database" | "table" | "column" | "index" | "bucket" | "team" | "function";
  readonly resourceKey: string;
  readonly migrationId: string | null;
  readonly reason: string;
  readonly databaseId?: string;
  readonly tableId?: string;
  readonly payload?:
    | DatabaseSpec
    | TableDefinition
    | ColumnDefinition
    | IndexDefinition
    | BucketDefinition
    | TeamDefinition;
}

export interface MigrationPlan {
  readonly target: "mock" | "hosted";
  readonly projectId?: string;
  readonly planHash: string;
  readonly actions: readonly PlanAction[];
  readonly hasDrift: boolean;
  readonly createCount: number;
  readonly matchCount: number;
  readonly unmanagedCount: number;
  readonly pendingCount: number;
}

export interface BuildPlanInput {
  readonly target: "mock" | "hosted";
  readonly projectId?: string;
  readonly migrations: readonly MigrationSnapshot[];
  readonly checksums: Record<string, string>;
  readonly ledgerEntries: readonly LedgerEntry[];
  readonly inspected: InspectedState;
  readonly pendingFunctions?: readonly PendingFunctionSpec[];
}

export function validateMigrationSequence(
  migrations: readonly MigrationSnapshot[],
  checksums: Record<string, string>,
  ledgerEntries: readonly LedgerEntry[],
): MigrationSnapshot[] {
  const sorted = [...migrations].sort((a, b) => a.order - b.order);
  const seenIds = new Set<string>();
  const seenOrders = new Set<number>();

  for (let i = 0; i < sorted.length; i += 1) {
    const mig = sorted[i]!;
    if (seenIds.has(mig.id)) {
      throw new AppError("migration_invalid", `Duplicate migration ID "${mig.id}"`);
    }
    if (seenOrders.has(mig.order)) {
      throw new AppError("migration_invalid", `Duplicate migration order ${mig.order}`);
    }
    if (mig.order !== i + 1) {
      throw new AppError(
        "migration_invalid",
        `Migration order gap: expected ${i + 1}, got ${mig.order} ("${mig.id}")`,
      );
    }
    for (const req of mig.requires) {
      if (!seenIds.has(req)) {
        throw new AppError(
          "migration_invalid",
          `Migration "${mig.id}" requires missing or later migration "${req}"`,
        );
      }
    }
    const actualChecksum = digestCanonical(mig);
    const expectedChecksum = checksums[mig.id];
    if (!expectedChecksum || expectedChecksum !== actualChecksum) {
      throw new AppError(
        "migration_invalid",
        `Snapshot checksum mismatch for migration "${mig.id}"`,
      );
    }
    const ledger = ledgerEntries.find((l) => l.migrationId === mig.id);
    if (ledger && ledger.checksum !== actualChecksum) {
      throw new AppError("migration_invalid", `Ledger checksum mismatch for migration "${mig.id}"`);
    }
    seenIds.add(mig.id);
    seenOrders.add(mig.order);
  }
  return sorted;
}

function normalizeColumn(col: ColumnDefinition): Record<string, unknown> {
  const base: Record<string, unknown> = {
    key: col.key,
    type: col.type,
    required: col.required,
    array: Boolean(col.array),
    default: col.default ?? null,
  };
  if (col.type === "varchar") base.size = col.size;
  if (col.type === "integer" || col.type === "bigint") {
    base.min = col.min ?? null;
    base.max = col.max ?? null;
  }
  if (col.type === "enum") {
    base.elements = [...col.elements];
  }
  return base;
}

function normalizeIndex(idx: IndexDefinition): Record<string, unknown> {
  const orders =
    idx.orders && idx.orders.length > 0 ? [...idx.orders] : idx.columns.map(() => "ASC");
  return {
    key: idx.key,
    type: idx.type,
    columns: [...idx.columns],
    orders,
  };
}

function normalizeBucket(b: BucketDefinition): Record<string, unknown> {
  return {
    id: b.id,
    name: b.name,
    permissions: [...b.permissions].sort(),
    fileSecurity: b.fileSecurity,
    enabled: b.enabled,
    maximumFileSize: b.maximumFileSize,
    allowedFileExtensions: [...b.allowedFileExtensions].sort(),
    compression: b.compression,
    encryption: b.encryption,
    antivirus: b.antivirus,
    transformations: b.transformations,
  };
}

function normalizeTeam(t: TeamDefinition): Record<string, unknown> {
  return {
    id: t.id,
    name: t.name,
  };
}

function columnsEqual(expected: ColumnDefinition, actual: InspectedColumnDefinition): boolean {
  if (actual.type === "unknown") return false;
  return canonicalJson(normalizeColumn(expected)) === canonicalJson(normalizeColumn(actual));
}

function isBlockingStatus(status: ResourceStatus | undefined): boolean {
  return status === "failed" || status === "stuck" || status === "deleting";
}

function indexesEqual(expected: IndexDefinition, actual: IndexDefinition): boolean {
  return canonicalJson(normalizeIndex(expected)) === canonicalJson(normalizeIndex(actual));
}

export function buildPlan(input: BuildPlanInput): MigrationPlan {
  const ordered = validateMigrationSequence(input.migrations, input.checksums, input.ledgerEntries);
  const actions: PlanAction[] = [];

  const inspectedDbs = new Map(input.inspected.databases.map((d) => [d.id, d]));
  const inspectedTables = new Map<string, InspectedTable>(
    input.inspected.tables.map((t) => [t.id, t]),
  );
  const inspectedBuckets = new Map(input.inspected.buckets.map((b) => [b.id, b]));
  const inspectedTeams = new Map(input.inspected.teams.map((t) => [t.id, t]));

  const managedDbs = new Set<string>();
  const managedTables = new Set<string>();
  const managedCols = new Map<string, Set<string>>();
  const managedIdxs = new Map<string, Set<string>>();
  const managedBuckets = new Set<string>();
  const managedTeams = new Set<string>();

  let currentDbId = "arthaveda";

  for (const mig of ordered) {
    if (mig.database) {
      currentDbId = mig.database.id;
      managedDbs.add(mig.database.id);
      const actualDb = inspectedDbs.get(mig.database.id);
      if (!actualDb) {
        actions.push({
          kind: "create",
          resourceType: "database",
          resourceKey: `database:${mig.database.id}`,
          migrationId: mig.id,
          reason: "missing",
          payload: mig.database,
        });
      } else if (actualDb.name !== mig.database.name || actualDb.enabled !== mig.database.enabled) {
        actions.push({
          kind: "drift",
          resourceType: "database",
          resourceKey: `database:${mig.database.id}`,
          migrationId: mig.id,
          reason: "database_settings_differ",
        });
      } else {
        actions.push({
          kind: "match",
          resourceType: "database",
          resourceKey: `database:${mig.database.id}`,
          migrationId: mig.id,
          reason: "matched",
        });
      }
    }

    for (const table of mig.tables ?? []) {
      managedTables.add(table.id);
      const colSet = new Set(table.columns.map((c) => c.key));
      const idxSet = new Set(table.indexes.map((i) => i.key));
      managedCols.set(table.id, colSet);
      managedIdxs.set(table.id, idxSet);

      const actualTable = inspectedTables.get(table.id);
      if (!actualTable) {
        actions.push({
          kind: "create",
          resourceType: "table",
          resourceKey: `table:${table.id}`,
          migrationId: mig.id,
          reason: "missing",
          databaseId: currentDbId,
          payload: table,
        });
        continue;
      }

      const permsMatch =
        canonicalJson([...actualTable.permissions].sort()) ===
        canonicalJson([...table.permissions].sort());
      if (
        actualTable.name !== table.name ||
        !permsMatch ||
        actualTable.rowSecurity !== table.rowSecurity
      ) {
        actions.push({
          kind: "drift",
          resourceType: "table",
          resourceKey: `table:${table.id}`,
          migrationId: mig.id,
          reason: "table_settings_differ",
          databaseId: currentDbId,
          tableId: table.id,
        });
      } else {
        actions.push({
          kind: "match",
          resourceType: "table",
          resourceKey: `table:${table.id}`,
          migrationId: mig.id,
          reason: "matched",
          databaseId: currentDbId,
          tableId: table.id,
        });
      }

      const actualCols = new Map(actualTable.columns.map((c) => [c.key, c]));
      for (const col of table.columns) {
        const actualCol = actualCols.get(col.key);
        const colStatus = actualTable.columnStatuses?.[col.key];
        if (!actualCol) {
          actions.push({
            kind: "create",
            resourceType: "column",
            resourceKey: `column:${table.id}.${col.key}`,
            migrationId: mig.id,
            reason: "missing",
            databaseId: currentDbId,
            tableId: table.id,
            payload: col,
          });
        } else if (isBlockingStatus(colStatus)) {
          actions.push({
            kind: "drift",
            resourceType: "column",
            resourceKey: `column:${table.id}.${col.key}`,
            migrationId: mig.id,
            reason: `column_status_${colStatus}`,
            databaseId: currentDbId,
            tableId: table.id,
          });
        } else if (!columnsEqual(col, actualCol)) {
          actions.push({
            kind: "drift",
            resourceType: "column",
            resourceKey: `column:${table.id}.${col.key}`,
            migrationId: mig.id,
            reason:
              actualCol.type === "unknown"
                ? `unknown_column_type_${actualCol.rawType}`
                : "column_definition_differs",
            databaseId: currentDbId,
            tableId: table.id,
          });
        } else {
          actions.push({
            kind: "match",
            resourceType: "column",
            resourceKey: `column:${table.id}.${col.key}`,
            migrationId: mig.id,
            reason: colStatus === "processing" ? "processing" : "matched",
            databaseId: currentDbId,
            tableId: table.id,
          });
        }
      }

      const actualIdxs = new Map(actualTable.indexes.map((i) => [i.key, i]));
      for (const idx of table.indexes) {
        const actualIdx = actualIdxs.get(idx.key);
        const idxStatus = actualTable.indexStatuses?.[idx.key];
        if (!actualIdx) {
          actions.push({
            kind: "create",
            resourceType: "index",
            resourceKey: `index:${table.id}.${idx.key}`,
            migrationId: mig.id,
            reason: "missing",
            databaseId: currentDbId,
            tableId: table.id,
            payload: idx,
          });
        } else if (isBlockingStatus(idxStatus)) {
          actions.push({
            kind: "drift",
            resourceType: "index",
            resourceKey: `index:${table.id}.${idx.key}`,
            migrationId: mig.id,
            reason: `index_status_${idxStatus}`,
            databaseId: currentDbId,
            tableId: table.id,
          });
        } else if (!indexesEqual(idx, actualIdx)) {
          actions.push({
            kind: "drift",
            resourceType: "index",
            resourceKey: `index:${table.id}.${idx.key}`,
            migrationId: mig.id,
            reason: "index_definition_differs",
            databaseId: currentDbId,
            tableId: table.id,
          });
        } else {
          actions.push({
            kind: "match",
            resourceType: "index",
            resourceKey: `index:${table.id}.${idx.key}`,
            migrationId: mig.id,
            reason: idxStatus === "processing" ? "processing" : "matched",
            databaseId: currentDbId,
            tableId: table.id,
          });
        }
      }
    }

    if (mig.bucket) {
      managedBuckets.add(mig.bucket.id);
      const actualBucket = inspectedBuckets.get(mig.bucket.id);
      if (!actualBucket) {
        actions.push({
          kind: "create",
          resourceType: "bucket",
          resourceKey: `bucket:${mig.bucket.id}`,
          migrationId: mig.id,
          reason: "missing",
          payload: mig.bucket,
        });
      } else if (
        canonicalJson(normalizeBucket(mig.bucket)) !== canonicalJson(normalizeBucket(actualBucket))
      ) {
        actions.push({
          kind: "drift",
          resourceType: "bucket",
          resourceKey: `bucket:${mig.bucket.id}`,
          migrationId: mig.id,
          reason: "bucket_settings_differ",
        });
      } else {
        actions.push({
          kind: "match",
          resourceType: "bucket",
          resourceKey: `bucket:${mig.bucket.id}`,
          migrationId: mig.id,
          reason: "matched",
        });
      }
    }

    if (mig.team) {
      managedTeams.add(mig.team.id);
      const actualTeam = inspectedTeams.get(mig.team.id);
      if (!actualTeam) {
        actions.push({
          kind: "create",
          resourceType: "team",
          resourceKey: `team:${mig.team.id}`,
          migrationId: mig.id,
          reason: "missing",
          payload: mig.team,
        });
      } else if (
        canonicalJson(normalizeTeam(mig.team)) !== canonicalJson(normalizeTeam(actualTeam))
      ) {
        actions.push({
          kind: "drift",
          resourceType: "team",
          resourceKey: `team:${mig.team.id}`,
          migrationId: mig.id,
          reason: "team_settings_differ",
        });
      } else {
        actions.push({
          kind: "match",
          resourceType: "team",
          resourceKey: `team:${mig.team.id}`,
          migrationId: mig.id,
          reason: "matched",
        });
      }
    }
  }

  // Report unmanaged resources without modifying them.
  for (const db of input.inspected.databases) {
    if (!managedDbs.has(db.id)) {
      actions.push({
        kind: "unmanaged",
        resourceType: "database",
        resourceKey: `database:${db.id}`,
        migrationId: null,
        reason: "unmanaged",
      });
    }
  }
  for (const table of input.inspected.tables) {
    if (!managedTables.has(table.id)) {
      actions.push({
        kind: "unmanaged",
        resourceType: "table",
        resourceKey: `table:${table.id}`,
        migrationId: null,
        reason: "unmanaged",
      });
      continue;
    }
    const colSet = managedCols.get(table.id) ?? new Set<string>();
    for (const col of table.columns) {
      if (!colSet.has(col.key)) {
        actions.push({
          kind: "unmanaged",
          resourceType: "column",
          resourceKey: `column:${table.id}.${col.key}`,
          migrationId: null,
          reason: "unmanaged",
          tableId: table.id,
        });
      }
    }
    const idxSet = managedIdxs.get(table.id) ?? new Set<string>();
    for (const idx of table.indexes) {
      if (!idxSet.has(idx.key)) {
        actions.push({
          kind: "unmanaged",
          resourceType: "index",
          resourceKey: `index:${table.id}.${idx.key}`,
          migrationId: null,
          reason: "unmanaged",
          tableId: table.id,
        });
      }
    }
  }
  for (const bucket of input.inspected.buckets) {
    if (!managedBuckets.has(bucket.id)) {
      actions.push({
        kind: "unmanaged",
        resourceType: "bucket",
        resourceKey: `bucket:${bucket.id}`,
        migrationId: null,
        reason: "unmanaged",
      });
    }
  }
  for (const team of input.inspected.teams) {
    if (!managedTeams.has(team.id)) {
      actions.push({
        kind: "unmanaged",
        resourceType: "team",
        resourceKey: `team:${team.id}`,
        migrationId: null,
        reason: "unmanaged",
      });
    }
  }

  for (const fn of input.pendingFunctions ?? []) {
    actions.push({
      kind: "pending",
      resourceType: "function",
      resourceKey: `function:${fn.id}`,
      migrationId: null,
      reason: fn.note,
    });
  }

  const planHash = digestCanonical({
    target: input.target,
    ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
    migrations: ordered.map((m) => ({ id: m.id, checksum: input.checksums[m.id] })),
    actions: actions.map((a) => ({
      kind: a.kind,
      resourceType: a.resourceType,
      resourceKey: a.resourceKey,
      migrationId: a.migrationId,
      reason: a.reason,
    })),
  });

  return {
    target: input.target,
    ...(input.projectId !== undefined ? { projectId: input.projectId } : {}),
    planHash,
    actions,
    hasDrift: actions.some((a) => a.kind === "drift"),
    createCount: actions.filter((a) => a.kind === "create").length,
    matchCount: actions.filter((a) => a.kind === "match").length,
    unmanagedCount: actions.filter((a) => a.kind === "unmanaged").length,
    pendingCount: actions.filter((a) => a.kind === "pending").length,
  };
}
