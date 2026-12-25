import type {
  BigIntColumn,
  BooleanColumn,
  ColumnDefinition,
  DateTimeColumn,
  EnumColumn,
  IndexDefinition,
  IntegerColumn,
  MediumTextColumn,
  TextColumn,
  VarcharColumn,
} from "./types.ts";

interface Opts<T> {
  readonly required?: boolean;
  readonly default?: T;
  readonly array?: boolean;
}

export function str(key: string, size: number, opts: Opts<string> = {}): VarcharColumn {
  const required = opts.required ?? true;
  return {
    key,
    type: "varchar",
    size,
    required,
    ...(opts.default !== undefined ? { default: opts.default } : {}),
    ...(opts.array ? { array: true } : {}),
  };
}

export function strArray(
  key: string,
  size: number,
  opts: Omit<Opts<string>, "array"> = {},
): VarcharColumn {
  return str(key, size, { ...opts, array: true });
}

export function text(key: string, opts: Opts<string> = {}): TextColumn {
  return {
    key,
    type: "text",
    required: opts.required ?? true,
    ...(opts.default !== undefined ? { default: opts.default } : {}),
    ...(opts.array ? { array: true } : {}),
  };
}

export function mtext(key: string, opts: Opts<string> = {}): MediumTextColumn {
  return {
    key,
    type: "mediumtext",
    required: opts.required ?? true,
    ...(opts.default !== undefined ? { default: opts.default } : {}),
    ...(opts.array ? { array: true } : {}),
  };
}

export const INT_MAX = 2_147_483_647;
export const BIGINT_MAX = 9_007_199_254_740_991;

export function int(
  key: string,
  bounds: { min?: number; max?: number } = {},
  opts: Opts<number> = {},
): IntegerColumn {
  return {
    key,
    type: "integer",
    required: opts.required ?? true,
    ...(bounds.min !== undefined ? { min: bounds.min } : {}),
    max: bounds.max ?? INT_MAX,
    ...(opts.default !== undefined ? { default: opts.default } : {}),
    ...(opts.array ? { array: true } : {}),
  };
}

export function bigintCol(
  key: string,
  bounds: { min?: number; max?: number } = {},
  opts: Opts<number> = {},
): BigIntColumn {
  return {
    key,
    type: "bigint",
    required: opts.required ?? true,
    ...(bounds.min !== undefined ? { min: bounds.min } : {}),
    max: bounds.max ?? BIGINT_MAX,
    ...(opts.default !== undefined ? { default: opts.default } : {}),
    ...(opts.array ? { array: true } : {}),
  };
}

export function bool(key: string, opts: Opts<boolean> = {}): BooleanColumn {
  return {
    key,
    type: "boolean",
    required: opts.required ?? true,
    ...(opts.default !== undefined ? { default: opts.default } : {}),
    ...(opts.array ? { array: true } : {}),
  };
}

export function dt(key: string, opts: Opts<string> = {}): DateTimeColumn {
  return {
    key,
    type: "datetime",
    required: opts.required ?? true,
    ...(opts.default !== undefined ? { default: opts.default } : {}),
    ...(opts.array ? { array: true } : {}),
  };
}

export function enumCol(
  key: string,
  elements: readonly string[],
  opts: Opts<string> = {},
): EnumColumn {
  return {
    key,
    type: "enum",
    elements,
    required: opts.required ?? true,
    ...(opts.default !== undefined ? { default: opts.default } : {}),
    ...(opts.array ? { array: true } : {}),
  };
}

export function unique(key: string, columns: readonly string[]): IndexDefinition {
  return { key, type: "unique", columns };
}

export function index(key: string, columns: readonly string[]): IndexDefinition {
  return { key, type: "key", columns };
}

/**
 * Rules and texts. "Published" is no status here: it means being in the active release. The fields
 * of the check say what AI did, and nothing suggests that an expert looked at it.
 */
export function contentColumns(): readonly ColumnDefinition[] {
  return [
    str("ruleSetKey", 64),
    str("defKey", 100),
    int("version", { min: 1 }),
    enumCol("status", ["draft", "ai_checked", "approved", "withdrawn"]),
    mtext("definitionJson"),
    str("checksum", 64),
    str("authorId", 36, { required: false }),
    text("checkJson", { required: false }),
    dt("checkedAt", { required: false }),
    str("approvedBy", 36, { required: false }),
    dt("approvedAt", { required: false }),
    str("ownerNote", 500, { required: false }),
    str("withdrawnBy", 36, { required: false }),
    dt("withdrawnAt", { required: false }),
    str("withdrawReason", 32, { required: false }),
    int("rev", { min: 0 }),
  ];
}

export function versionedColumns(): readonly ColumnDefinition[] {
  return [
    str("defKey", 100),
    int("version", { min: 1 }),
    enumCol("status", ["draft", "in_review", "published", "retired"]),
    mtext("definitionJson"),
    str("checksum", 64),
    str("authorId", 36, { required: false }),
    dt("publishedAt", { required: false }),
    str("publishedBy", 36, { required: false }),
    int("rev", { min: 0 }),
  ];
}
