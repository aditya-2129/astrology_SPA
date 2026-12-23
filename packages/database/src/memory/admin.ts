import { StoreError } from "@arthaveda/core";
import type { ColumnDefinition, IndexDefinition, TableDefinition } from "../schema/index.ts";
import type {
  AdminPort,
  BucketDefinition,
  DatabaseSpec,
  InspectedState,
  InspectedTable,
  ResourceStatus,
  TeamDefinition,
} from "../store/port.ts";

export interface MemoryAdminOptions {
  readonly failAfterCreates?: number;
  readonly conflictOnResource?: ReadonlySet<string>;
  readonly statusScript?: Record<string, readonly ResourceStatus[]>;
  readonly initialState?: InspectedState;
}

export class MemoryAdminStore implements AdminPort {
  private databases = new Map<string, DatabaseSpec>();
  private tables = new Map<string, InspectedTable>();
  private buckets = new Map<string, BucketDefinition>();
  private teams = new Map<string, TeamDefinition>();
  private statusScripts = new Map<string, ResourceStatus[]>();
  private conflictSet = new Set<string>();
  private failAfterCreates: number | null;
  public writeCount = 0;

  constructor(options: MemoryAdminOptions = {}) {
    this.failAfterCreates = options.failAfterCreates ?? null;
    if (options.conflictOnResource) {
      this.conflictSet = new Set(options.conflictOnResource);
    }
    if (options.statusScript) {
      for (const [key, list] of Object.entries(options.statusScript)) {
        this.statusScripts.set(key, [...list]);
      }
    }
    if (options.initialState) {
      this.loadSnapshot(options.initialState);
    }
  }

  private beforeCreate(resourceKey: string): void {
    if (this.failAfterCreates !== null && this.writeCount >= this.failAfterCreates) {
      throw new StoreError("unavailable", `Simulated interruption before "${resourceKey}"`);
    }
    if (this.conflictSet.has(resourceKey)) {
      this.conflictSet.delete(resourceKey);
      throw new StoreError("conflict", `Simulated 409 conflict on "${resourceKey}"`);
    }
  }

  async inspect(): Promise<InspectedState> {
    return structuredClone({
      databases: Array.from(this.databases.values()),
      tables: Array.from(this.tables.values()),
      buckets: Array.from(this.buckets.values()),
      teams: Array.from(this.teams.values()),
    });
  }

  async createDatabase(spec: DatabaseSpec): Promise<void> {
    this.beforeCreate(`database:${spec.id}`);
    if (this.databases.has(spec.id)) {
      throw new StoreError("conflict", `Database "${spec.id}" already exists`);
    }
    this.databases.set(spec.id, structuredClone(spec));
    this.writeCount += 1;
  }

  async createTable(databaseId: string, table: TableDefinition): Promise<void> {
    this.beforeCreate(`table:${table.id}`);
    if (!this.databases.has(databaseId)) {
      throw new StoreError("not_found", `Database "${databaseId}" not found`);
    }
    if (this.tables.has(table.id)) {
      throw new StoreError("conflict", `Table "${table.id}" already exists`);
    }
    const columnStatuses: Record<string, ResourceStatus> = {};
    for (const col of table.columns) columnStatuses[col.key] = "available";
    const indexStatuses: Record<string, ResourceStatus> = {};
    for (const idx of table.indexes) indexStatuses[idx.key] = "available";
    this.tables.set(table.id, {
      ...structuredClone(table),
      columnStatuses,
      indexStatuses,
    });
    this.writeCount += 1;
  }

  async createColumn(databaseId: string, tableId: string, column: ColumnDefinition): Promise<void> {
    this.beforeCreate(`column:${tableId}.${column.key}`);
    if (!this.databases.has(databaseId)) {
      throw new StoreError("not_found", `Database "${databaseId}" not found`);
    }
    const table = this.tables.get(tableId);
    if (!table) {
      throw new StoreError("not_found", `Table "${tableId}" not found`);
    }
    if (table.columns.some((c) => c.key === column.key)) {
      throw new StoreError("conflict", `Column "${column.key}" already exists`);
    }
    this.tables.set(tableId, {
      ...table,
      columns: [...table.columns, structuredClone(column)],
      columnStatuses: { ...(table.columnStatuses ?? {}), [column.key]: "available" },
    });
    this.writeCount += 1;
  }

  async createIndex(databaseId: string, tableId: string, index: IndexDefinition): Promise<void> {
    this.beforeCreate(`index:${tableId}.${index.key}`);
    if (!this.databases.has(databaseId)) {
      throw new StoreError("not_found", `Database "${databaseId}" not found`);
    }
    const table = this.tables.get(tableId);
    if (!table) {
      throw new StoreError("not_found", `Table "${tableId}" not found`);
    }
    if (table.indexes.some((i) => i.key === index.key)) {
      throw new StoreError("conflict", `Index "${index.key}" already exists`);
    }
    this.tables.set(tableId, {
      ...table,
      indexes: [...table.indexes, structuredClone(index)],
      indexStatuses: { ...(table.indexStatuses ?? {}), [index.key]: "available" },
    });
    this.writeCount += 1;
  }

  async createBucket(bucket: BucketDefinition): Promise<void> {
    this.beforeCreate(`bucket:${bucket.id}`);
    if (this.buckets.has(bucket.id)) {
      throw new StoreError("conflict", `Bucket "${bucket.id}" already exists`);
    }
    this.buckets.set(bucket.id, structuredClone(bucket));
    this.writeCount += 1;
  }

  async createTeam(team: TeamDefinition): Promise<void> {
    this.beforeCreate(`team:${team.id}`);
    if (this.teams.has(team.id)) {
      throw new StoreError("conflict", `Team "${team.id}" already exists`);
    }
    this.teams.set(team.id, structuredClone(team));
    this.writeCount += 1;
  }

  async columnStatus(_databaseId: string, tableId: string, key: string): Promise<ResourceStatus> {
    const scriptKey = `column:${tableId}.${key}`;
    const table = this.tables.get(tableId);
    if (!table || !table.columns.some((c) => c.key === key)) {
      throw new StoreError("not_found", `Column "${tableId}.${key}" not found`);
    }
    const script = this.statusScripts.get(scriptKey);
    if (script && script.length > 0) {
      const next = script.shift()!;
      const columnStatuses = { ...(table.columnStatuses ?? {}), [key]: next };
      this.tables.set(tableId, { ...table, columnStatuses });
      return next;
    }
    return table.columnStatuses?.[key] ?? "available";
  }

  async indexStatus(_databaseId: string, tableId: string, key: string): Promise<ResourceStatus> {
    const scriptKey = `index:${tableId}.${key}`;
    const table = this.tables.get(tableId);
    if (!table || !table.indexes.some((i) => i.key === key)) {
      throw new StoreError("not_found", `Index "${tableId}.${key}" not found`);
    }
    const script = this.statusScripts.get(scriptKey);
    if (script && script.length > 0) {
      const next = script.shift()!;
      const indexStatuses = { ...(table.indexStatuses ?? {}), [key]: next };
      this.tables.set(tableId, { ...table, indexStatuses });
      return next;
    }
    return table.indexStatuses?.[key] ?? "available";
  }

  snapshot(): InspectedState {
    return structuredClone({
      databases: Array.from(this.databases.values()),
      tables: Array.from(this.tables.values()),
      buckets: Array.from(this.buckets.values()),
      teams: Array.from(this.teams.values()),
    });
  }

  loadSnapshot(snap: InspectedState): void {
    this.databases = new Map(snap.databases.map((d) => [d.id, structuredClone(d)]));
    this.tables = new Map(snap.tables.map((t) => [t.id, structuredClone(t)]));
    this.buckets = new Map(snap.buckets.map((b) => [b.id, structuredClone(b)]));
    this.teams = new Map(snap.teams.map((t) => [t.id, structuredClone(t)]));
  }
}
