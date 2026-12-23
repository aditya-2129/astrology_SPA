export type Sensitivity = "P0" | "P1" | "P2" | "P3";

export type TableGroup =
  | "configuration"
  | "catalogue"
  | "customers"
  | "providers"
  | "intelligence"
  | "operations"
  | "delivery"
  | "measurement";

export type ColumnType =
  "varchar" | "text" | "mediumtext" | "integer" | "bigint" | "boolean" | "datetime" | "enum";

interface BaseColumn {
  readonly key: string;
  readonly required: boolean;
  readonly array?: boolean;
}

export interface VarcharColumn extends BaseColumn {
  readonly type: "varchar";
  readonly size: number;
  readonly default?: string;
}

export interface TextColumn extends BaseColumn {
  readonly type: "text";
  readonly default?: string;
}

export interface MediumTextColumn extends BaseColumn {
  readonly type: "mediumtext";
  readonly default?: string;
}

export interface IntegerColumn extends BaseColumn {
  readonly type: "integer";
  readonly min?: number;
  readonly max?: number;
  readonly default?: number;
}

export interface BigIntColumn extends BaseColumn {
  readonly type: "bigint";
  readonly min?: number;
  readonly max?: number;
  readonly default?: number;
}

export interface BooleanColumn extends BaseColumn {
  readonly type: "boolean";
  readonly default?: boolean;
}

export interface DateTimeColumn extends BaseColumn {
  readonly type: "datetime";
  readonly default?: string;
}

export interface EnumColumn extends BaseColumn {
  readonly type: "enum";
  readonly elements: readonly string[];
  readonly default?: string;
}

export type ColumnDefinition =
  | VarcharColumn
  | TextColumn
  | MediumTextColumn
  | IntegerColumn
  | BigIntColumn
  | BooleanColumn
  | DateTimeColumn
  | EnumColumn;

export type IndexType = "unique" | "key";

export interface IndexDefinition {
  readonly key: string;
  readonly type: IndexType;
  readonly columns: readonly string[];
  readonly orders?: readonly ("ASC" | "DESC")[];
}

export interface TableDefinition {
  readonly id: string;
  readonly name: string;
  readonly phase: number;
  readonly group: TableGroup;
  readonly sensitivity: Sensitivity;
  readonly permissions: readonly string[];
  readonly rowSecurity: boolean;
  readonly columns: readonly ColumnDefinition[];
  readonly indexes: readonly IndexDefinition[];
  readonly dependsOn: readonly string[];
}

export interface SchemaIssue {
  readonly code: string;
  readonly path: string;
  readonly message: string;
}

export interface TableMetrics {
  readonly id: string;
  readonly phase: number;
  readonly columnCount: number;
  readonly indexCount: number;
  readonly rowWidthBytes: number;
  readonly widestIndexKey: string | null;
  readonly widestIndexChars: number;
}
