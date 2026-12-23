import { Compression, OrderBy, TablesDBIndexType } from "node-appwrite";
import type {
  AdminPort,
  BucketDefinition,
  ColumnDefinition,
  DatabaseSpec,
  IndexDefinition,
  InspectedState,
  InspectedTable,
  ResourceStatus,
  TableDefinition,
  TeamDefinition,
} from "@arthaveda/database";

interface HostedAdminDeps {
  readonly tablesDb: {
    list(): Promise<{ databases: Array<{ $id: string; name: string; enabled: boolean }> }>;
    listTables(params: { databaseId: string }): Promise<{
      tables: Array<{
        $id: string;
        name: string;
        $permissions: string[];
        rowSecurity: boolean;
        columns: Array<Record<string, unknown>>;
        indexes: Array<Record<string, unknown>>;
      }>;
    }>;
    create(params: { databaseId: string; name: string; enabled?: boolean }): Promise<unknown>;
    createTable(params: {
      databaseId: string;
      tableId: string;
      name: string;
      permissions?: string[];
      rowSecurity?: boolean;
      enabled?: boolean;
      columns?: object[];
      indexes?: object[];
    }): Promise<unknown>;
    createVarcharColumn(params: {
      databaseId: string;
      tableId: string;
      key: string;
      size: number;
      required: boolean;
      xdefault?: string | null;
      array?: boolean;
    }): Promise<unknown>;
    createTextColumn(params: {
      databaseId: string;
      tableId: string;
      key: string;
      required: boolean;
      xdefault?: string | null;
      array?: boolean;
    }): Promise<unknown>;
    createMediumtextColumn(params: {
      databaseId: string;
      tableId: string;
      key: string;
      required: boolean;
      xdefault?: string | null;
      array?: boolean;
    }): Promise<unknown>;
    createIntegerColumn(params: {
      databaseId: string;
      tableId: string;
      key: string;
      required: boolean;
      min?: number | null;
      max?: number | null;
      xdefault?: number | null;
      array?: boolean;
    }): Promise<unknown>;
    createBigIntColumn(params: {
      databaseId: string;
      tableId: string;
      key: string;
      required: boolean;
      min?: number | null;
      max?: number | null;
      xdefault?: number | null;
      array?: boolean;
    }): Promise<unknown>;
    createBooleanColumn(params: {
      databaseId: string;
      tableId: string;
      key: string;
      required: boolean;
      xdefault?: boolean | null;
      array?: boolean;
    }): Promise<unknown>;
    createDatetimeColumn(params: {
      databaseId: string;
      tableId: string;
      key: string;
      required: boolean;
      xdefault?: string | null;
      array?: boolean;
    }): Promise<unknown>;
    createEnumColumn(params: {
      databaseId: string;
      tableId: string;
      key: string;
      elements: string[];
      required: boolean;
      xdefault?: string | null;
      array?: boolean;
    }): Promise<unknown>;
    createIndex(params: {
      databaseId: string;
      tableId: string;
      key: string;
      type: TablesDBIndexType;
      columns: string[];
      orders?: OrderBy[];
    }): Promise<unknown>;
    getColumn(params: {
      databaseId: string;
      tableId: string;
      key: string;
    }): Promise<{ status: string }>;
    getIndex(params: {
      databaseId: string;
      tableId: string;
      key: string;
    }): Promise<{ status: string }>;
  };
  readonly storage: {
    listBuckets(): Promise<{ buckets: Array<Record<string, unknown>> }>;
    createBucket(params: {
      bucketId: string;
      name: string;
      permissions?: string[];
      fileSecurity?: boolean;
      enabled?: boolean;
      maximumFileSize?: number;
      allowedFileExtensions?: string[];
      compression?: Compression;
      encryption?: boolean;
      antivirus?: boolean;
      transformations?: boolean;
    }): Promise<unknown>;
  };
  readonly teams: {
    list(): Promise<{ teams: Array<{ $id: string; name: string }> }>;
    create(params: { teamId: string; name: string; roles?: string[] }): Promise<unknown>;
  };
}

function toCompression(value: BucketDefinition["compression"]): Compression {
  switch (value) {
    case "gzip":
      return Compression.Gzip;
    case "zstd":
      return Compression.Zstd;
    default:
      return Compression.None;
  }
}

function toIndexType(value: IndexDefinition["type"]): TablesDBIndexType {
  return value === "unique" ? TablesDBIndexType.Unique : TablesDBIndexType.Key;
}

function toOrders(orders?: readonly ("ASC" | "DESC")[]): OrderBy[] | undefined {
  if (!orders) return undefined;
  return orders.map((o) => (o === "DESC" ? OrderBy.Desc : OrderBy.Asc));
}

function toStatus(raw: string): ResourceStatus {
  if (
    raw === "available" ||
    raw === "processing" ||
    raw === "deleting" ||
    raw === "stuck" ||
    raw === "failed"
  ) {
    return raw;
  }
  return "processing";
}

function normalizeInspectedColumn(raw: Record<string, unknown>): ColumnDefinition {
  const key = String(raw.key);
  const required = Boolean(raw.required);
  const array = Boolean(raw.array);
  const type = String(raw.type);
  if (type === "varchar") {
    return {
      key,
      type: "varchar",
      size: Number(raw.size),
      required,
      ...(raw.default !== null && raw.default !== undefined
        ? { default: String(raw.default) }
        : {}),
      ...(array ? { array: true } : {}),
    };
  }
  if (type === "enum") {
    return {
      key,
      type: "enum",
      elements: Array.isArray(raw.elements) ? raw.elements.map(String) : [],
      required,
      ...(raw.default !== null && raw.default !== undefined
        ? { default: String(raw.default) }
        : {}),
      ...(array ? { array: true } : {}),
    };
  }
  if (type === "integer" || type === "bigint") {
    return {
      key,
      type,
      required,
      ...(raw.min !== null && raw.min !== undefined ? { min: Number(raw.min) } : {}),
      ...(raw.max !== null && raw.max !== undefined ? { max: Number(raw.max) } : {}),
      ...(raw.default !== null && raw.default !== undefined
        ? { default: Number(raw.default) }
        : {}),
      ...(array ? { array: true } : {}),
    };
  }
  if (type === "boolean") {
    return {
      key,
      type: "boolean",
      required,
      ...(raw.default !== null && raw.default !== undefined
        ? { default: Boolean(raw.default) }
        : {}),
      ...(array ? { array: true } : {}),
    };
  }
  if (type === "datetime") {
    return {
      key,
      type: "datetime",
      required,
      ...(raw.default !== null && raw.default !== undefined
        ? { default: String(raw.default) }
        : {}),
      ...(array ? { array: true } : {}),
    };
  }
  if (type === "mediumtext") {
    return {
      key,
      type: "mediumtext",
      required,
      ...(raw.default !== null && raw.default !== undefined
        ? { default: String(raw.default) }
        : {}),
      ...(array ? { array: true } : {}),
    };
  }
  return {
    key,
    type: "text",
    required,
    ...(raw.default !== null && raw.default !== undefined ? { default: String(raw.default) } : {}),
    ...(array ? { array: true } : {}),
  };
}

/**
 * Append-only hosted AdminPort implementation backed by node-appwrite.
 * Deliberately exposes no update or delete methods.
 */
export function createHostedAdminStore(deps: HostedAdminDeps): AdminPort {
  return {
    async inspect(): Promise<InspectedState> {
      const dbList = await deps.tablesDb.list();
      const databases: DatabaseSpec[] = dbList.databases.map((d) => ({
        id: d.$id,
        name: d.name,
        enabled: d.enabled,
      }));
      const tables: InspectedTable[] = [];
      for (const db of databases) {
        const tableList = await deps.tablesDb.listTables({ databaseId: db.id });
        for (const t of tableList.tables) {
          tables.push({
            id: t.$id,
            name: t.name,
            phase: 2,
            group: "configuration",
            sensitivity: "P1",
            permissions: [...t.$permissions],
            rowSecurity: t.rowSecurity,
            columns: t.columns.map(normalizeInspectedColumn),
            indexes: t.indexes.map((i) => ({
              key: String(i.key),
              type: String(i.type) === "unique" ? "unique" : "key",
              columns: Array.isArray(i.columns) ? i.columns.map(String) : [],
              ...(Array.isArray(i.orders)
                ? { orders: i.orders.map((o) => (String(o) === "DESC" ? "DESC" : "ASC")) }
                : {}),
            })),
            dependsOn: [],
          });
        }
      }
      const bucketList = await deps.storage.listBuckets();
      const buckets: BucketDefinition[] = bucketList.buckets.map((b) => ({
        id: String(b.$id),
        name: String(b.name),
        permissions: Array.isArray(b.$permissions) ? b.$permissions.map(String) : [],
        fileSecurity: Boolean(b.fileSecurity),
        enabled: Boolean(b.enabled),
        maximumFileSize: Number(b.maximumFileSize),
        allowedFileExtensions: Array.isArray(b.allowedFileExtensions)
          ? b.allowedFileExtensions.map(String)
          : [],
        compression: (String(b.compression) as BucketDefinition["compression"]) ?? "none",
        encryption: Boolean(b.encryption),
        antivirus: Boolean(b.antivirus),
        transformations: Boolean(b.transformations),
      }));
      const teamList = await deps.teams.list();
      const teams: TeamDefinition[] = teamList.teams.map((t) => ({
        id: t.$id,
        name: t.name,
        roles: [],
      }));
      return { databases, tables, buckets, teams };
    },

    async createDatabase(spec: DatabaseSpec): Promise<void> {
      await deps.tablesDb.create({
        databaseId: spec.id,
        name: spec.name,
        enabled: spec.enabled,
      });
    },

    async createTable(databaseId: string, table: TableDefinition): Promise<void> {
      await deps.tablesDb.createTable({
        databaseId,
        tableId: table.id,
        name: table.name,
        permissions: [...table.permissions],
        rowSecurity: table.rowSecurity,
        enabled: true,
        columns: table.columns.map((c) => ({ ...c })),
        indexes: table.indexes.map((i) => ({
          key: i.key,
          type: i.type,
          attributes: [...i.columns],
        })),
      });
    },

    async createColumn(
      databaseId: string,
      tableId: string,
      column: ColumnDefinition,
    ): Promise<void> {
      switch (column.type) {
        case "varchar":
          await deps.tablesDb.createVarcharColumn({
            databaseId,
            tableId,
            key: column.key,
            size: column.size,
            required: column.required,
            xdefault: column.default ?? null,
            array: Boolean(column.array),
          });
          return;
        case "text":
          await deps.tablesDb.createTextColumn({
            databaseId,
            tableId,
            key: column.key,
            required: column.required,
            xdefault: column.default ?? null,
            array: Boolean(column.array),
          });
          return;
        case "mediumtext":
          await deps.tablesDb.createMediumtextColumn({
            databaseId,
            tableId,
            key: column.key,
            required: column.required,
            xdefault: column.default ?? null,
            array: Boolean(column.array),
          });
          return;
        case "integer":
          await deps.tablesDb.createIntegerColumn({
            databaseId,
            tableId,
            key: column.key,
            required: column.required,
            min: column.min ?? null,
            max: column.max ?? null,
            xdefault: column.default ?? null,
            array: Boolean(column.array),
          });
          return;
        case "bigint":
          await deps.tablesDb.createBigIntColumn({
            databaseId,
            tableId,
            key: column.key,
            required: column.required,
            min: column.min ?? null,
            max: column.max ?? null,
            xdefault: column.default ?? null,
            array: Boolean(column.array),
          });
          return;
        case "boolean":
          await deps.tablesDb.createBooleanColumn({
            databaseId,
            tableId,
            key: column.key,
            required: column.required,
            xdefault: column.default ?? null,
            array: Boolean(column.array),
          });
          return;
        case "datetime":
          await deps.tablesDb.createDatetimeColumn({
            databaseId,
            tableId,
            key: column.key,
            required: column.required,
            xdefault: column.default ?? null,
            array: Boolean(column.array),
          });
          return;
        case "enum":
          await deps.tablesDb.createEnumColumn({
            databaseId,
            tableId,
            key: column.key,
            elements: [...column.elements],
            required: column.required,
            xdefault: column.default ?? null,
            array: Boolean(column.array),
          });
          return;
      }
    },

    async createIndex(databaseId: string, tableId: string, index: IndexDefinition): Promise<void> {
      const orders = toOrders(index.orders);
      await deps.tablesDb.createIndex({
        databaseId,
        tableId,
        key: index.key,
        type: toIndexType(index.type),
        columns: [...index.columns],
        ...(orders ? { orders } : {}),
      });
    },

    async createBucket(bucket: BucketDefinition): Promise<void> {
      await deps.storage.createBucket({
        bucketId: bucket.id,
        name: bucket.name,
        permissions: [...bucket.permissions],
        fileSecurity: bucket.fileSecurity,
        enabled: bucket.enabled,
        maximumFileSize: bucket.maximumFileSize,
        allowedFileExtensions: [...bucket.allowedFileExtensions],
        compression: toCompression(bucket.compression),
        encryption: bucket.encryption,
        antivirus: bucket.antivirus,
        transformations: bucket.transformations,
      });
    },

    async createTeam(team: TeamDefinition): Promise<void> {
      await deps.teams.create({
        teamId: team.id,
        name: team.name,
        roles: [...team.roles],
      });
    },

    async columnStatus(databaseId: string, tableId: string, key: string): Promise<ResourceStatus> {
      const col = await deps.tablesDb.getColumn({ databaseId, tableId, key });
      return toStatus(col.status);
    },

    async indexStatus(databaseId: string, tableId: string, key: string): Promise<ResourceStatus> {
      const idx = await deps.tablesDb.getIndex({ databaseId, tableId, key });
      return toStatus(idx.status);
    },
  };
}
