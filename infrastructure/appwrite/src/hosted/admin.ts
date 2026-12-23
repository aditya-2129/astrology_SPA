import { Compression, OrderBy, Query, TablesDBIndexType } from "node-appwrite";
import type {
  AdminPort,
  BucketDefinition,
  DatabaseSpec,
  IndexDefinition,
  InspectedColumnDefinition,
  InspectedState,
  InspectedTable,
  ResourceStatus,
  TableDefinition,
  TeamDefinition,
} from "@arthaveda/database";
import { mapAppwriteError } from "@arthaveda/database/appwrite";

interface HostedAdminDeps {
  readonly tablesDb: {
    list(params?: { queries?: string[] }): Promise<{
      databases: Array<{ $id: string; name: string; enabled: boolean }>;
      total?: number;
    }>;
    listTables(params: { databaseId: string; queries?: string[] }): Promise<{
      tables: Array<{
        $id: string;
        name: string;
        $permissions: string[];
        rowSecurity: boolean;
        columns: Array<Record<string, unknown>>;
        indexes: Array<Record<string, unknown>>;
      }>;
      total?: number;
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
    listBuckets(params?: {
      queries?: string[];
    }): Promise<{ buckets: Array<Record<string, unknown>>; total?: number }>;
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
    list(params?: {
      queries?: string[];
    }): Promise<{ teams: Array<{ $id: string; name: string }>; total?: number }>;
    create(params: { teamId: string; name: string }): Promise<unknown>;
  };
}

const PAGE_LIMIT = 100;

async function paginateAll<T extends { $id: string }>(
  fetchPage: (queries: string[]) => Promise<{ items: T[]; total?: number }>,
): Promise<T[]> {
  const results: T[] = [];
  let cursor: string | undefined;

  for (;;) {
    const queries = [Query.limit(PAGE_LIMIT)];
    if (cursor !== undefined) {
      queries.push(Query.cursorAfter(cursor));
    }
    const page = await fetchPage(queries);
    if (page.items.length === 0) break;

    results.push(...page.items);
    const lastId = page.items[page.items.length - 1]!.$id;
    if (page.total !== undefined && results.length >= page.total) break;
    if (page.total === undefined && page.items.length < PAGE_LIMIT) break;
    if (lastId === cursor) break;
    cursor = lastId;
  }
  return results;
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
  if (!orders || orders.length === 0) return undefined;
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

function normalizeInspectedColumn(raw: Record<string, unknown>): InspectedColumnDefinition {
  const key = String(raw.key);
  const required = Boolean(raw.required);
  const array = Boolean(raw.array);
  const type = String(raw.type);
  const format = typeof raw.format === "string" ? raw.format : undefined;

  if (type === "enum" || (type === "string" && format === "enum")) {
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
  if (type === "text") {
    return {
      key,
      type: "text",
      required,
      ...(raw.default !== null && raw.default !== undefined
        ? { default: String(raw.default) }
        : {}),
      ...(array ? { array: true } : {}),
    };
  }
  return {
    key,
    type: "unknown",
    rawType: format ? `${type}:${format}` : type,
    required,
    ...(array ? { array: true } : {}),
  };
}

async function wrapAdminCall<T>(phase: "read" | "before_commit", fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw mapAppwriteError(err, phase);
  }
}

/**
 * Append-only hosted AdminPort implementation backed by node-appwrite.
 * Deliberately exposes no update or delete methods.
 */
export function createHostedAdminStore(deps: HostedAdminDeps): AdminPort {
  return {
    async inspect(): Promise<InspectedState> {
      const dbDocs = await wrapAdminCall("read", () =>
        paginateAll(async (queries) => {
          const res = await deps.tablesDb.list({ queries });
          return {
            items: res.databases,
            ...(res.total !== undefined ? { total: res.total } : {}),
          };
        }),
      );
      const databases: DatabaseSpec[] = dbDocs.map((d) => ({
        id: d.$id,
        name: d.name,
        enabled: d.enabled,
      }));

      const tables: InspectedTable[] = [];
      for (const db of databases) {
        const tableDocs = await wrapAdminCall("read", () =>
          paginateAll(async (queries) => {
            const res = await deps.tablesDb.listTables({ databaseId: db.id, queries });
            return {
              items: res.tables,
              ...(res.total !== undefined ? { total: res.total } : {}),
            };
          }),
        );
        for (const t of tableDocs) {
          const columnStatuses: Record<string, ResourceStatus> = {};
          const columns = t.columns.map((c) => {
            const key = String(c.key);
            if (typeof c.status === "string") {
              columnStatuses[key] = toStatus(c.status);
            }
            return normalizeInspectedColumn(c);
          });
          const indexStatuses: Record<string, ResourceStatus> = {};
          const indexes = t.indexes.map((i) => {
            const key = String(i.key);
            if (typeof i.status === "string") {
              indexStatuses[key] = toStatus(i.status);
            }
            const rawOrders = Array.isArray(i.orders) ? i.orders : [];
            return {
              key,
              type: String(i.type) === "unique" ? ("unique" as const) : ("key" as const),
              columns: Array.isArray(i.columns) ? i.columns.map(String) : [],
              ...(rawOrders.length > 0
                ? {
                    orders: rawOrders.map((o) =>
                      String(o) === "DESC" ? ("DESC" as const) : ("ASC" as const),
                    ),
                  }
                : {}),
            };
          });
          tables.push({
            id: t.$id,
            name: t.name,
            phase: 2,
            group: "configuration",
            sensitivity: "P1",
            permissions: [...t.$permissions],
            rowSecurity: t.rowSecurity,
            columns,
            indexes,
            columnStatuses,
            indexStatuses,
            dependsOn: [],
          });
        }
      }

      const bucketDocs = await wrapAdminCall("read", () =>
        paginateAll<Record<string, unknown> & { $id: string }>(async (queries) => {
          const res = await deps.storage.listBuckets({ queries });
          return {
            items: res.buckets.map((b) => ({ ...b, $id: String(b.$id) })),
            ...(res.total !== undefined ? { total: res.total } : {}),
          };
        }),
      );
      const buckets: BucketDefinition[] = bucketDocs.map((b) => ({
        id: b.$id,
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

      const teamDocs = await wrapAdminCall("read", () =>
        paginateAll(async (queries) => {
          const res = await deps.teams.list({ queries });
          return {
            items: res.teams,
            ...(res.total !== undefined ? { total: res.total } : {}),
          };
        }),
      );
      const teams: TeamDefinition[] = teamDocs.map((t) => ({
        id: t.$id,
        name: t.name,
        roles: [],
      }));

      return { databases, tables, buckets, teams };
    },

    async createDatabase(spec: DatabaseSpec): Promise<void> {
      await wrapAdminCall("before_commit", () =>
        deps.tablesDb.create({
          databaseId: spec.id,
          name: spec.name,
          enabled: spec.enabled,
        }),
      );
    },

    async createTable(databaseId: string, table: TableDefinition): Promise<void> {
      await wrapAdminCall("before_commit", () =>
        deps.tablesDb.createTable({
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
        }),
      );
    },

    async createColumn(databaseId: string, tableId: string, column): Promise<void> {
      await wrapAdminCall("before_commit", async () => {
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
      });
    },

    async createIndex(databaseId: string, tableId: string, index: IndexDefinition): Promise<void> {
      const orders = toOrders(index.orders);
      await wrapAdminCall("before_commit", () =>
        deps.tablesDb.createIndex({
          databaseId,
          tableId,
          key: index.key,
          type: toIndexType(index.type),
          columns: [...index.columns],
          ...(orders ? { orders } : {}),
        }),
      );
    },

    async createBucket(bucket: BucketDefinition): Promise<void> {
      await wrapAdminCall("before_commit", () =>
        deps.storage.createBucket({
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
        }),
      );
    },

    async createTeam(team: TeamDefinition): Promise<void> {
      // Teams on Appwrite Server have no role list; roles remain code data.
      await wrapAdminCall("before_commit", () =>
        deps.teams.create({
          teamId: team.id,
          name: team.name,
        }),
      );
    },

    async columnStatus(databaseId: string, tableId: string, key: string): Promise<ResourceStatus> {
      const col = await wrapAdminCall("read", () =>
        deps.tablesDb.getColumn({ databaseId, tableId, key }),
      );
      return toStatus(col.status);
    },

    async indexStatus(databaseId: string, tableId: string, key: string): Promise<ResourceStatus> {
      const idx = await wrapAdminCall("read", () =>
        deps.tablesDb.getIndex({ databaseId, tableId, key }),
      );
      return toStatus(idx.status);
    },
  };
}
