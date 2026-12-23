import { Client, Query, TablesDB } from "node-appwrite";
import { StoreError } from "@arthaveda/core";
import {
  DEFAULT_QUERY_LIMIT,
  MAX_QUERY_LIMIT,
  MAX_TRANSACTION_OPERATIONS,
  type Row,
  type RowFilter,
  type RowOperation,
  type RowQuery,
  type RowStore,
  type TableId,
} from "../store/port.ts";
import { mapAppwriteError } from "./errors.ts";

export interface TablesDBLike {
  getRow(params: {
    databaseId: string;
    tableId: string;
    rowId: string;
  }): Promise<Record<string, unknown>>;
  listRows(params: {
    databaseId: string;
    tableId: string;
    queries?: string[];
  }): Promise<{ rows: Record<string, unknown>[] }>;
  createTransaction(params?: { ttl?: number }): Promise<{ $id: string }>;
  createOperations(params: {
    transactionId: string;
    operations: object[];
  }): Promise<{ $id: string }>;
  updateTransaction(params: {
    transactionId: string;
    commit?: boolean;
    rollback?: boolean;
  }): Promise<{ $id: string }>;
}

function buildFilterQuery(filter: RowFilter): string {
  switch (filter.op) {
    case "eq":
      return Query.equal(filter.field, filter.value as string | number | boolean);
    case "in":
      return Query.equal(filter.field, (filter.value ?? []) as string[] | number[] | boolean[]);
    case "lt":
      return Query.lessThan(filter.field, filter.value as string | number);
    case "lte":
      return Query.lessThanEqual(filter.field, filter.value as string | number);
    case "gt":
      return Query.greaterThan(filter.field, filter.value as string | number);
    case "gte":
      return Query.greaterThanEqual(filter.field, filter.value as string | number);
    case "isNull":
      return Query.isNull(filter.field);
  }
}

export function buildAppwriteQueries(query: RowQuery): string[] {
  const limit = query.limit ?? DEFAULT_QUERY_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_QUERY_LIMIT) {
    throw new StoreError("invalid", `Query limit must be 1..${MAX_QUERY_LIMIT}`);
  }
  const out: string[] = [];
  for (const filter of query.filters ?? []) {
    out.push(buildFilterQuery(filter));
  }
  if (query.orderBy) {
    out.push(
      query.orderBy.direction === "desc"
        ? Query.orderDesc(query.orderBy.field)
        : Query.orderAsc(query.orderBy.field),
    );
  }
  if (query.cursorAfter !== undefined) {
    out.push(Query.cursorAfter(query.cursorAfter));
  }
  out.push(Query.limit(limit));
  return out;
}

export function toStagedOperation(databaseId: string, op: RowOperation): Record<string, unknown> {
  switch (op.kind) {
    case "create":
      return {
        action: "create",
        databaseId,
        tableId: op.table,
        rowId: op.rowId,
        data: op.data,
      };
    case "update":
      return {
        action: "update",
        databaseId,
        tableId: op.table,
        rowId: op.rowId,
        data: op.data,
      };
    case "increment":
      return {
        action: "increment",
        databaseId,
        tableId: op.table,
        rowId: op.rowId,
        data: { column: op.column, value: op.by, max: op.max },
      };
    case "decrement":
      return {
        action: "decrement",
        databaseId,
        tableId: op.table,
        rowId: op.rowId,
        data: { column: op.column, value: op.by, min: op.min },
      };
  }
}

export function createAppwriteRowStore(tablesDb: TablesDBLike, databaseId: string): RowStore {
  return {
    async get(table: TableId, rowId: string): Promise<Row | null> {
      try {
        const row = await tablesDb.getRow({ databaseId, tableId: table, rowId });
        return row as Row;
      } catch (err) {
        const mapped = mapAppwriteError(err, "read");
        if (mapped.code === "not_found") return null;
        throw mapped;
      }
    },

    async list(table: TableId, query: RowQuery): Promise<Row[]> {
      const queries = buildAppwriteQueries(query);
      try {
        const res = await tablesDb.listRows({ databaseId, tableId: table, queries });
        return res.rows as Row[];
      } catch (err) {
        throw mapAppwriteError(err, "read");
      }
    },

    async commit(operations: readonly RowOperation[]): Promise<void> {
      if (operations.length === 0) return;
      if (operations.length > MAX_TRANSACTION_OPERATIONS) {
        throw new StoreError(
          "invalid",
          `Transaction exceeds ${MAX_TRANSACTION_OPERATIONS} operations`,
        );
      }

      let transactionId: string | null = null;
      try {
        const tx = await tablesDb.createTransaction({ ttl: 300 });
        transactionId = tx.$id;
        await tablesDb.createOperations({
          transactionId,
          operations: operations.map((op) => toStagedOperation(databaseId, op)),
        });
      } catch (err) {
        if (transactionId) {
          await tablesDb.updateTransaction({ transactionId, rollback: true }).catch(() => {});
        }
        throw mapAppwriteError(err, "before_commit");
      }

      try {
        await tablesDb.updateTransaction({ transactionId, commit: true });
      } catch (err) {
        throw mapAppwriteError(err, "during_commit");
      }
    },
  };
}

export function createAppwriteRowStoreFromConfig(config: {
  readonly endpoint: string;
  readonly projectId: string;
  readonly apiKey: string;
  readonly databaseId: string;
}): RowStore {
  const client = new Client()
    .setEndpoint(config.endpoint)
    .setProject(config.projectId)
    .setKey(config.apiKey);
  const tablesDb = new TablesDB(client);
  return createAppwriteRowStore(tablesDb, config.databaseId);
}
