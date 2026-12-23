import type {
  APPROVED_TABLE_IDS,
  ColumnDefinition,
  IndexDefinition,
  TableDefinition,
} from "../schema/index.ts";

export type TableId = (typeof APPROVED_TABLE_IDS)[number];

export type RowScalar = string | number | boolean | null;
export type RowValue = RowScalar | readonly string[];
export type RowData = Record<string, RowValue | undefined>;

export interface Row extends Record<string, RowValue | undefined> {
  readonly $id: string;
  readonly $sequence?: number;
  readonly $createdAt?: string;
  readonly $updatedAt?: string;
}

export type FilterOp = "eq" | "in" | "lt" | "lte" | "gt" | "gte" | "isNull";

export interface RowFilter {
  readonly field: string;
  readonly op: FilterOp;
  readonly value?: RowValue | readonly RowScalar[];
}

export interface RowQuery {
  readonly filters?: readonly RowFilter[];
  readonly orderBy?: {
    readonly field: string;
    readonly direction: "asc" | "desc";
  };
  readonly limit?: number;
  readonly cursorAfter?: string;
}

export type RowOperation =
  | {
      readonly kind: "create";
      readonly table: TableId;
      readonly rowId: string;
      readonly data: RowData;
    }
  | {
      readonly kind: "update";
      readonly table: TableId;
      readonly rowId: string;
      readonly data: RowData;
    }
  | {
      readonly kind: "increment";
      readonly table: TableId;
      readonly rowId: string;
      readonly column: string;
      readonly by: number;
      readonly max: number;
    }
  | {
      readonly kind: "decrement";
      readonly table: TableId;
      readonly rowId: string;
      readonly column: string;
      readonly by: number;
      readonly min: number;
    };

export const MAX_TRANSACTION_OPERATIONS = 100;
export const MAX_QUERY_LIMIT = 100;
export const DEFAULT_QUERY_LIMIT = 25;

export interface RowStore {
  get(table: TableId, rowId: string): Promise<Row | null>;
  list(table: TableId, query: RowQuery): Promise<Row[]>;
  commit(operations: readonly RowOperation[]): Promise<void>;
}

export type ResourceStatus = "available" | "processing" | "deleting" | "stuck" | "failed";

export interface DatabaseSpec {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
}

export interface BucketDefinition {
  readonly id: string;
  readonly name: string;
  readonly permissions: readonly string[];
  readonly fileSecurity: boolean;
  readonly enabled: boolean;
  readonly maximumFileSize: number;
  readonly allowedFileExtensions: readonly string[];
  readonly compression: "none" | "gzip" | "zstd";
  readonly encryption: boolean;
  readonly antivirus: boolean;
  readonly transformations: boolean;
}

export interface TeamDefinition {
  readonly id: string;
  readonly name: string;
  readonly roles: readonly string[];
}

export interface UnknownInspectedColumn {
  readonly key: string;
  readonly type: "unknown";
  readonly rawType: string;
  readonly required: boolean;
  readonly array?: boolean;
}

export type InspectedColumnDefinition = ColumnDefinition | UnknownInspectedColumn;

export interface InspectedTable extends Omit<TableDefinition, "columns"> {
  readonly columns: readonly InspectedColumnDefinition[];
  readonly columnStatuses?: Record<string, ResourceStatus>;
  readonly indexStatuses?: Record<string, ResourceStatus>;
}

export interface InspectedState {
  readonly databases: readonly DatabaseSpec[];
  readonly tables: readonly InspectedTable[];
  readonly buckets: readonly BucketDefinition[];
  readonly teams: readonly TeamDefinition[];
}

/**
 * Append-only infrastructure port. Deliberately exposes no update or delete methods.
 */
export interface AdminPort {
  inspect(): Promise<InspectedState>;
  createDatabase(spec: DatabaseSpec): Promise<void>;
  createTable(databaseId: string, table: TableDefinition): Promise<void>;
  createColumn(databaseId: string, tableId: string, column: ColumnDefinition): Promise<void>;
  createIndex(databaseId: string, tableId: string, index: IndexDefinition): Promise<void>;
  createBucket(bucket: BucketDefinition): Promise<void>;
  createTeam(team: TeamDefinition): Promise<void>;
  columnStatus(databaseId: string, tableId: string, key: string): Promise<ResourceStatus>;
  indexStatus(databaseId: string, tableId: string, key: string): Promise<ResourceStatus>;
}
