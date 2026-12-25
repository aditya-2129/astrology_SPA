import { StoreError, isValidRowId } from "@arthaveda/core";
import { ALL_TABLES, type ColumnDefinition, type TableDefinition } from "../schema/index.ts";
import {
  DEFAULT_QUERY_LIMIT,
  MAX_QUERY_LIMIT,
  MAX_TRANSACTION_OPERATIONS,
  type Row,
  type RowData,
  type RowFilter,
  type RowOperation,
  type RowQuery,
  type RowScalar,
  type RowStore,
  type RowValue,
  type TableId,
} from "../store/port.ts";

export interface CommitFault {
  readonly commitNumber: number;
  readonly phase: "before" | "during_unapplied" | "during_applied" | "after_applied";
  readonly code?: "conflict" | "limit" | "unavailable" | "unknown_outcome";
}

export interface MemoryRowStoreOptions {
  readonly tables?: readonly TableDefinition[];
  readonly faultPlan?: readonly CommitFault[];
  readonly now?: () => string;
  /** Rows that are there from the beginning. */
  readonly start?: MemoryRowStoreSnapshot;
}

export interface MemoryRowStoreSnapshot {
  readonly sequence: number;
  readonly tables: Record<string, Record<string, Row>>;
}

function isIsoDateTime(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}

function validateValue(col: ColumnDefinition, value: RowValue | undefined): void {
  if (value === undefined || value === null) {
    if (col.required) {
      throw new StoreError("invalid", `Required column "${col.key}" is missing`);
    }
    return;
  }

  if (col.array) {
    if (!Array.isArray(value)) {
      throw new StoreError("invalid", `Column "${col.key}" must be an array`);
    }
    for (const item of value) {
      if (col.type === "varchar") {
        if (typeof item !== "string" || item.length > col.size) {
          throw new StoreError("invalid", `Invalid array item for "${col.key}"`);
        }
      } else if (typeof item !== "string") {
        throw new StoreError("invalid", `Invalid array item for "${col.key}"`);
      }
    }
    return;
  }

  switch (col.type) {
    case "varchar":
      if (typeof value !== "string" || value.length > col.size) {
        throw new StoreError("invalid", `Column "${col.key}" exceeds varchar(${col.size})`);
      }
      return;
    case "text":
      if (typeof value !== "string" || value.length > 16_383) {
        throw new StoreError("invalid", `Column "${col.key}" exceeds text limit`);
      }
      return;
    case "mediumtext":
      if (typeof value !== "string" || value.length > 4_194_303) {
        throw new StoreError("invalid", `Column "${col.key}" exceeds mediumtext limit`);
      }
      return;
    case "integer":
    case "bigint":
      if (typeof value !== "number" || !Number.isInteger(value)) {
        throw new StoreError("invalid", `Column "${col.key}" must be an integer`);
      }
      if (col.min !== undefined && value < col.min) {
        throw new StoreError("invalid", `Column "${col.key}" below minimum`);
      }
      if (col.max !== undefined && value > col.max) {
        throw new StoreError("invalid", `Column "${col.key}" above maximum`);
      }
      return;
    case "boolean":
      if (typeof value !== "boolean") {
        throw new StoreError("invalid", `Column "${col.key}" must be a boolean`);
      }
      return;
    case "datetime":
      if (typeof value !== "string" || !isIsoDateTime(value)) {
        throw new StoreError("invalid", `Column "${col.key}" must be an ISO datetime`);
      }
      return;
    case "enum":
      if (typeof value !== "string" || !col.elements.includes(value)) {
        throw new StoreError("invalid", `Column "${col.key}" has invalid enum value`);
      }
      return;
  }
}

function compareScalars(a: RowValue | undefined, b: RowValue | undefined): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return -1;
  if (b === undefined || b === null) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return String(a).localeCompare(String(b));
}

function matchesFilter(row: Row, filter: RowFilter): boolean {
  const actual = row[filter.field];
  if (filter.op === "isNull") {
    return actual === undefined || actual === null;
  }
  if (filter.op === "eq") {
    return actual === filter.value;
  }
  if (filter.op === "in") {
    const list = Array.isArray(filter.value) ? (filter.value as readonly RowScalar[]) : [];
    return list.includes(actual as RowScalar);
  }
  if (actual === undefined || actual === null) return false;
  const cmp = compareScalars(actual, filter.value as RowValue);
  switch (filter.op) {
    case "lt":
      return cmp < 0;
    case "lte":
      return cmp <= 0;
    case "gt":
      return cmp > 0;
    case "gte":
      return cmp >= 0;
  }
}

function checkUniqueIndexes(
  table: TableDefinition,
  tableRows: Map<string, Row>,
  candidate: Row,
): void {
  for (const idx of table.indexes) {
    if (idx.type !== "unique") continue;
    const keyVals = idx.columns.map((c) => candidate[c]);
    for (const [existingId, existing] of tableRows.entries()) {
      if (existingId === candidate.$id) continue;
      let match = true;
      for (let i = 0; i < idx.columns.length; i += 1) {
        if (existing[idx.columns[i]!] !== keyVals[i]) {
          match = false;
          break;
        }
      }
      if (match) {
        throw new StoreError("conflict", `Unique index "${idx.key}" violated on "${table.id}"`);
      }
    }
  }
}

export class MemoryRowStore implements RowStore {
  private readonly tableMap: Map<string, TableDefinition>;
  private readonly data = new Map<string, Map<string, Row>>();
  private readonly faults = new Map<number, CommitFault>();
  private readonly now: () => string;
  private sequence = 0;
  private commitAttemptCount = 0;
  public writeCount = 0;

  constructor(options: MemoryRowStoreOptions = {}) {
    this.tableMap = new Map((options.tables ?? ALL_TABLES).map((t) => [t.id, t]));
    this.now = options.now ?? (() => new Date().toISOString());
    this.sequence = options.start?.sequence ?? 0;
    for (const [table, rows] of Object.entries(options.start?.tables ?? {})) {
      this.data.set(table, new Map(Object.entries(rows)));
    }
    for (const f of options.faultPlan ?? []) {
      this.faults.set(f.commitNumber, f);
    }
  }

  private getTable(table: string): TableDefinition {
    const def = this.tableMap.get(table);
    if (!def) {
      throw new StoreError("invalid", `Unknown table "${table}"`);
    }
    return def;
  }

  private getRows(table: string): Map<string, Row> {
    // Looking at a table must not leave a trace of it.
    return this.data.get(table) ?? new Map<string, Row>();
  }

  async get(table: TableId, rowId: string): Promise<Row | null> {
    this.getTable(table);
    const row = this.getRows(table).get(rowId);
    return row ? structuredClone(row) : null;
  }

  async list(table: TableId, query: RowQuery): Promise<Row[]> {
    this.getTable(table);
    const limit = query.limit ?? DEFAULT_QUERY_LIMIT;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_QUERY_LIMIT) {
      throw new StoreError("invalid", `Query limit must be 1..${MAX_QUERY_LIMIT}`);
    }
    let rows = Array.from(this.getRows(table).values());
    if (query.filters) {
      for (const filter of query.filters) {
        rows = rows.filter((row) => matchesFilter(row, filter));
      }
    }
    if (query.orderBy) {
      const { field, direction } = query.orderBy;
      const mult = direction === "desc" ? -1 : 1;
      rows.sort((a, b) => {
        const cmp = compareScalars(a[field], b[field]);
        if (cmp !== 0) return cmp * mult;
        return a.$id.localeCompare(b.$id);
      });
    } else {
      rows.sort((a, b) => a.$id.localeCompare(b.$id));
    }
    if (query.cursorAfter !== undefined) {
      const idx = rows.findIndex((r) => r.$id === query.cursorAfter);
      rows = idx >= 0 ? rows.slice(idx + 1) : [];
    }
    return rows.slice(0, limit).map((r) => structuredClone(r));
  }

  async commit(operations: readonly RowOperation[]): Promise<void> {
    if (operations.length === 0) return;
    if (operations.length > MAX_TRANSACTION_OPERATIONS) {
      throw new StoreError(
        "invalid",
        `Transaction exceeds ${MAX_TRANSACTION_OPERATIONS} operations`,
      );
    }

    this.commitAttemptCount += 1;
    const fault = this.faults.get(this.commitAttemptCount);
    if (fault) {
      this.faults.delete(this.commitAttemptCount);
    }

    if (fault?.phase === "before") {
      throw new StoreError(fault.code ?? "unavailable", "Injected fault before commit");
    }
    if (fault?.phase === "during_unapplied") {
      throw new StoreError(
        fault.code ?? "unknown_outcome",
        "Injected unknown outcome without applying",
      );
    }

    // Clone all touched tables so any error rolls back completely.
    const staged = new Map<string, Map<string, Row>>();
    const getStaged = (tableId: string): Map<string, Row> => {
      let map = staged.get(tableId);
      if (!map) {
        map = new Map();
        for (const [id, row] of this.getRows(tableId).entries()) {
          map.set(id, structuredClone(row));
        }
        staged.set(tableId, map);
      }
      return map;
    };

    let nextSeq = this.sequence;
    const timestamp = this.now();

    for (const op of operations) {
      const def = this.getTable(op.table);
      const colMap = new Map(def.columns.map((c) => [c.key, c]));
      const rows = getStaged(op.table);

      if (op.kind === "create") {
        if (!isValidRowId(op.rowId)) {
          throw new StoreError("invalid", `Invalid row ID "${op.rowId}"`);
        }
        if (rows.has(op.rowId)) {
          throw new StoreError("conflict", `Row "${op.rowId}" already exists in "${op.table}"`);
        }
        for (const key of Object.keys(op.data)) {
          if (!colMap.has(key)) {
            throw new StoreError("invalid", `Unknown column "${key}" on "${op.table}"`);
          }
        }
        const built: Record<string, RowValue | undefined> = {
          $id: op.rowId,
          $sequence: (nextSeq += 1),
          $createdAt: timestamp,
          $updatedAt: timestamp,
        };
        for (const col of def.columns) {
          const provided = op.data[col.key];
          if (provided === undefined && col.default !== undefined) {
            built[col.key] = col.default;
          } else {
            validateValue(col, provided);
            if (provided !== undefined) {
              built[col.key] = Array.isArray(provided) ? [...provided] : provided;
            }
          }
        }
        const row = built as Row;
        checkUniqueIndexes(def, rows, row);
        rows.set(op.rowId, row);
      } else if (op.kind === "update") {
        const existing = rows.get(op.rowId);
        if (!existing) {
          throw new StoreError("not_found", `Row "${op.rowId}" not found in "${op.table}"`);
        }
        const updated: Record<string, RowValue | undefined> = {
          ...existing,
          $updatedAt: timestamp,
        };
        for (const [key, value] of Object.entries(op.data as RowData)) {
          const col = colMap.get(key);
          if (!col) {
            throw new StoreError("invalid", `Unknown column "${key}" on "${op.table}"`);
          }
          if (value === undefined) continue;
          validateValue(col, value);
          updated[key] = Array.isArray(value) ? [...value] : value;
        }
        const row = updated as Row;
        checkUniqueIndexes(def, rows, row);
        rows.set(op.rowId, row);
      } else if (op.kind === "increment" || op.kind === "decrement") {
        const existing = rows.get(op.rowId);
        if (!existing) {
          throw new StoreError("not_found", `Row "${op.rowId}" not found in "${op.table}"`);
        }
        const col = colMap.get(op.column);
        if (!col || (col.type !== "integer" && col.type !== "bigint")) {
          throw new StoreError("invalid", `Column "${op.column}" is not numeric`);
        }
        if (!Number.isInteger(op.by) || op.by < 1) {
          throw new StoreError("invalid", `Adjustment "by" must be a positive integer`);
        }
        const current = existing[op.column];
        if (typeof current !== "number") {
          throw new StoreError("invalid", `Column "${op.column}" has non-numeric value`);
        }
        const nextVal = op.kind === "increment" ? current + op.by : current - op.by;
        if (op.kind === "increment" && nextVal > op.max) {
          throw new StoreError("limit", `Increment exceeds max on "${op.table}.${op.column}"`);
        }
        if (op.kind === "decrement" && nextVal < op.min) {
          throw new StoreError("limit", `Decrement below min on "${op.table}.${op.column}"`);
        }
        if (col.max !== undefined && nextVal > col.max) {
          throw new StoreError("limit", `Column "${op.column}" exceeds schema max`);
        }
        if (col.min !== undefined && nextVal < col.min) {
          throw new StoreError("limit", `Column "${op.column}" below schema min`);
        }
        rows.set(op.rowId, {
          ...existing,
          [op.column]: nextVal,
          $updatedAt: timestamp,
        });
      }
    }

    // Apply atomically.
    for (const [tableId, rows] of staged.entries()) {
      this.data.set(tableId, rows);
    }
    this.sequence = nextSeq;
    this.writeCount += operations.length;

    if (fault?.phase === "during_applied" || fault?.phase === "after_applied") {
      throw new StoreError(
        fault.code ?? "unknown_outcome",
        "Injected unknown outcome after applying",
      );
    }
  }

  snapshot(): MemoryRowStoreSnapshot {
    const tables: Record<string, Record<string, Row>> = {};
    for (const [tableId, rows] of this.data.entries()) {
      const tableObj: Record<string, Row> = {};
      for (const [rowId, row] of rows.entries()) {
        tableObj[rowId] = structuredClone(row);
      }
      tables[tableId] = tableObj;
    }
    return { sequence: this.sequence, tables };
  }

  loadSnapshot(snap: MemoryRowStoreSnapshot): void {
    this.sequence = snap.sequence;
    this.data.clear();
    for (const [tableId, rows] of Object.entries(snap.tables)) {
      const map = new Map<string, Row>();
      for (const [rowId, row] of Object.entries(rows)) {
        map.set(rowId, structuredClone(row));
      }
      this.data.set(tableId, map);
    }
  }
}
