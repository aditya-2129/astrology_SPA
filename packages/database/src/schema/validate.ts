import type {
  ColumnDefinition,
  IndexDefinition,
  SchemaIssue,
  TableDefinition,
  TableMetrics,
} from "./types.ts";

export const MAX_ROW_WIDTH_BYTES = 65_535;
export const BASE_ROW_WIDTH_BYTES = 1_067;
export const MAX_INDEX_WIDTH_CHARS = 767;
export const MAX_APPLICATION_INDEXES = 57;
export const MAX_ID_LENGTH = 36;
export const MAX_COLUMNS_PER_TABLE = 100;

export const APPROVED_TABLE_IDS = [
  "settings",
  "feature_flags",
  "languages",
  "service_providers",
  "product_categories",
  "products",
  "product_versions",
  "form_definitions",
  "page_content",
  "customers",
  "birth_profiles",
  "consents",
  "signin_challenges",
  "customer_access",
  "account_orders",
  "astrology_endpoints",
  "calculation_plans",
  "calculation_cache",
  "provider_usage",
  "report_definitions",
  "interpretation_rules",
  "knowledge_library",
  "prompt_templates",
  "pdf_templates",
  "orders",
  "jobs",
  "reports",
  "report_reviews",
  "deliveries",
  "access_tokens",
  "attributions",
  "usage_counters",
  "audit_logs",
] as const;

export const APPROVED_PHASE_02_TABLE_IDS = [
  "settings",
  "products",
  "product_versions",
  "orders",
  "jobs",
  "access_tokens",
  "usage_counters",
] as const;

const KNOWN_COLUMN_TYPES = new Set([
  "varchar",
  "text",
  "mediumtext",
  "integer",
  "bigint",
  "boolean",
  "datetime",
  "enum",
]);

const KNOWN_INDEX_TYPES = new Set(["unique", "key"]);
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/;
const COL_KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*$/;

// MySQL 8 and MariaDB reserved keywords relevant to column, index and table names.
const RESERVED_WORDS = new Set([
  "accessible",
  "add",
  "all",
  "alter",
  "analyze",
  "and",
  "as",
  "asc",
  "asensitive",
  "before",
  "between",
  "bigint",
  "binary",
  "blob",
  "both",
  "by",
  "call",
  "cascade",
  "case",
  "change",
  "char",
  "character",
  "check",
  "collate",
  "column",
  "condition",
  "constraint",
  "continue",
  "convert",
  "create",
  "cross",
  "cube",
  "cume_dist",
  "current_date",
  "current_role",
  "current_time",
  "current_timestamp",
  "current_user",
  "cursor",
  "database",
  "databases",
  "day_hour",
  "day_microsecond",
  "day_minute",
  "day_second",
  "dec",
  "decimal",
  "declare",
  "default",
  "delayed",
  "delete",
  "dense_rank",
  "desc",
  "describe",
  "deterministic",
  "distinct",
  "distinctrow",
  "div",
  "do_domain_ids",
  "double",
  "drop",
  "dual",
  "each",
  "else",
  "elseif",
  "empty",
  "enclosed",
  "escaped",
  "except",
  "exists",
  "exit",
  "explain",
  "false",
  "fetch",
  "first_value",
  "float",
  "float4",
  "float8",
  "for",
  "force",
  "foreign",
  "from",
  "fulltext",
  "function",
  "generated",
  "get",
  "grant",
  "group",
  "grouping",
  "groups",
  "having",
  "high_priority",
  "hour_microsecond",
  "hour_minute",
  "hour_second",
  "if",
  "ignore",
  "ignore_domain_ids",
  "ignore_server_ids",
  "in",
  "index",
  "infile",
  "inner",
  "inout",
  "insensitive",
  "insert",
  "int",
  "int1",
  "int2",
  "int3",
  "int4",
  "int8",
  "integer",
  "intersect",
  "interval",
  "into",
  "io_after_gtids",
  "io_before_gtids",
  "is",
  "iterate",
  "join",
  "json_table",
  "key",
  "keys",
  "kill",
  "lag",
  "last_value",
  "lead",
  "leading",
  "leave",
  "left",
  "like",
  "limit",
  "linear",
  "lines",
  "load",
  "localtime",
  "localtimestamp",
  "lock",
  "long",
  "longblob",
  "longtext",
  "loop",
  "low_priority",
  "master_bind",
  "master_heartbeat_period",
  "master_ssl_verify_server_cert",
  "match",
  "maxvalue",
  "mediumblob",
  "mediumint",
  "mediumtext",
  "middleint",
  "minute_microsecond",
  "minute_second",
  "mod",
  "modifies",
  "natural",
  "not",
  "no_write_to_binlog",
  "nth_value",
  "ntile",
  "null",
  "numeric",
  "of",
  "offset",
  "on",
  "optimize",
  "optimizer_costs",
  "option",
  "optionally",
  "or",
  "order",
  "out",
  "outer",
  "outfile",
  "over",
  "page_checksum",
  "parse_vcol_expr",
  "partition",
  "percent_rank",
  "persist",
  "persist_only",
  "precision",
  "primary",
  "procedure",
  "purge",
  "range",
  "rank",
  "read",
  "reads",
  "read_write",
  "real",
  "recursive",
  "ref_system_id",
  "references",
  "regexp",
  "release",
  "rename",
  "repeat",
  "replace",
  "require",
  "resignal",
  "restrict",
  "return",
  "returning",
  "revoke",
  "right",
  "rlike",
  "row",
  "rows",
  "row_number",
  "schema",
  "schemas",
  "second_microsecond",
  "select",
  "sensitive",
  "separator",
  "set",
  "show",
  "signal",
  "slow",
  "smallint",
  "spatial",
  "specific",
  "sql",
  "sqlexception",
  "sqlstate",
  "sqlwarning",
  "sql_big_result",
  "sql_calc_found_rows",
  "sql_small_result",
  "ssl",
  "starting",
  "stats_auto_recalc",
  "stats_persistent",
  "stats_sample_pages",
  "stored",
  "straight_join",
  "system",
  "table",
  "terminated",
  "then",
  "tinyblob",
  "tinyint",
  "tinytext",
  "to",
  "trailing",
  "trigger",
  "true",
  "undo",
  "union",
  "unique",
  "unlock",
  "unsigned",
  "update",
  "usage",
  "use",
  "using",
  "utc_date",
  "utc_time",
  "utc_timestamp",
  "values",
  "varbinary",
  "varchar",
  "varcharacter",
  "varying",
  "virtual",
  "when",
  "where",
  "while",
  "window",
  "with",
  "write",
  "xor",
  "year_month",
  "zerofill",
]);

export function columnRowBytes(col: ColumnDefinition): number {
  if (col.array) return 20;
  switch (col.type) {
    case "varchar": {
      const byteLen = col.size * 4;
      return byteLen + (byteLen > 255 ? 2 : 1);
    }
    case "text":
    case "mediumtext":
      return 20;
    case "enum":
      return 1_021;
    case "integer":
      return 4;
    case "bigint":
      return 8;
    case "boolean":
      return 1;
    case "datetime":
      return 7;
  }
}

export function columnIndexChars(col: ColumnDefinition): number {
  switch (col.type) {
    case "varchar":
      return col.size;
    case "enum":
      return 255;
    case "integer":
    case "boolean":
    case "datetime":
      return 1;
    case "bigint":
      return 2;
    case "text":
    case "mediumtext":
      return Number.POSITIVE_INFINITY;
  }
}

export function computeTableMetrics(table: TableDefinition): TableMetrics {
  const byKey = new Map<string, ColumnDefinition>();
  let rowWidthBytes = BASE_ROW_WIDTH_BYTES;
  for (const col of table.columns) {
    byKey.set(col.key, col);
    rowWidthBytes += columnRowBytes(col);
  }
  let widestIndexKey: string | null = null;
  let widestIndexChars = 0;
  for (const idx of table.indexes) {
    let width = 0;
    for (const colKey of idx.columns) {
      const col = byKey.get(colKey);
      if (!col || col.array || col.type === "text" || col.type === "mediumtext") continue;
      width += columnIndexChars(col);
    }
    if (width > widestIndexChars) {
      widestIndexChars = width;
      widestIndexKey = idx.key;
    }
  }
  return {
    id: table.id,
    phase: table.phase,
    columnCount: table.columns.length,
    indexCount: table.indexes.length,
    rowWidthBytes,
    widestIndexKey,
    widestIndexChars,
  };
}

export function validateSchema(tables: readonly TableDefinition[]): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  const push = (code: string, path: string, message: string) => {
    issues.push({ code, path, message });
  };

  const tableById = new Map<string, TableDefinition>();
  const approvedSet = new Set<string>(APPROVED_TABLE_IDS);

  for (let i = 0; i < tables.length; i += 1) {
    const table = tables[i]!;
    const tPath = `tables[${i}](${table.id})`;

    if (!ID_PATTERN.test(table.id)) {
      push("invalid_table_id", tPath, `Invalid table ID "${table.id}"`);
    }
    if (RESERVED_WORDS.has(table.id.toLowerCase())) {
      push("reserved_word", tPath, `Table ID "${table.id}" is a reserved SQL word`);
    }
    if (tableById.has(table.id)) {
      push("duplicate_table_id", tPath, `Duplicate table ID "${table.id}"`);
    } else {
      tableById.set(table.id, table);
    }
    if (!approvedSet.has(table.id)) {
      push("unapproved_table_id", tPath, `Table ID "${table.id}" is not in the approved inventory`);
    }

    if (table.permissions.length !== 0) {
      push("non_empty_permissions", `${tPath}.permissions`, "Table permissions must be empty");
    }
    if (table.rowSecurity !== false) {
      push("row_security_enabled", `${tPath}.rowSecurity`, "rowSecurity must be false");
    }
    if (table.columns.length > MAX_COLUMNS_PER_TABLE) {
      push("too_many_columns", tPath, `Table has more than ${MAX_COLUMNS_PER_TABLE} columns`);
    }
    if (table.indexes.length > MAX_APPLICATION_INDEXES) {
      push("too_many_indexes", tPath, `Table has more than ${MAX_APPLICATION_INDEXES} indexes`);
    }

    const colByKey = new Map<string, ColumnDefinition>();
    let rowWidth = BASE_ROW_WIDTH_BYTES;

    for (let c = 0; c < table.columns.length; c += 1) {
      const col = table.columns[c]!;
      const cPath = `${tPath}.columns[${c}](${col.key})`;

      if (!COL_KEY_PATTERN.test(col.key) || col.key.length > MAX_ID_LENGTH) {
        push("invalid_column_key", cPath, `Invalid column key "${col.key}"`);
      }
      if (col.key.startsWith("$")) {
        push("system_field_override", cPath, `Cannot redefine system field "${col.key}"`);
      }
      if (RESERVED_WORDS.has(col.key.toLowerCase())) {
        push("reserved_word", cPath, `Column key "${col.key}" is a reserved SQL word`);
      }
      if (colByKey.has(col.key)) {
        push("duplicate_column_key", cPath, `Duplicate column key "${col.key}"`);
      } else {
        colByKey.set(col.key, col);
      }

      if (!KNOWN_COLUMN_TYPES.has(col.type)) {
        push("unknown_column_type", cPath, `Unknown column type "${String(col.type)}"`);
        continue;
      }

      if (col.required && col.default !== undefined) {
        push("required_with_default", cPath, "Required column cannot have a default value");
      }

      if (col.type === "varchar") {
        if (!Number.isInteger(col.size) || col.size < 1 || col.size > 16_383) {
          push("invalid_bounds", cPath, `Invalid varchar size ${col.size}`);
        }
      } else if (col.type === "integer" || col.type === "bigint") {
        if (col.min !== undefined && !Number.isInteger(col.min)) {
          push("invalid_bounds", cPath, "min bound must be an integer");
        }
        if (col.max !== undefined && !Number.isInteger(col.max)) {
          push("invalid_bounds", cPath, "max bound must be an integer");
        }
        if (col.min !== undefined && col.max !== undefined && col.min > col.max) {
          push("invalid_bounds", cPath, "min bound cannot exceed max bound");
        }
        if (
          col.default !== undefined &&
          ((col.min !== undefined && col.default < col.min) ||
            (col.max !== undefined && col.default > col.max))
        ) {
          push("invalid_bounds", cPath, "default value falls outside bounds");
        }
      } else if (col.type === "enum") {
        if (col.elements.length === 0) {
          push("invalid_enum", cPath, "Enum must declare at least one value");
        }
        const seenValues = new Set<string>();
        for (const el of col.elements) {
          if (!el) {
            push("invalid_enum", cPath, "Enum element cannot be empty");
          }
          if (seenValues.has(el)) {
            push("duplicate_enum_value", cPath, `Duplicate enum value "${el}"`);
          }
          seenValues.add(el);
        }
        if (col.default !== undefined && !seenValues.has(col.default)) {
          push("invalid_enum", cPath, `Enum default "${col.default}" is not in elements`);
        }
      }

      rowWidth += columnRowBytes(col);
    }

    if (rowWidth > MAX_ROW_WIDTH_BYTES) {
      push(
        "row_too_wide",
        tPath,
        `Row width ${rowWidth} bytes exceeds limit ${MAX_ROW_WIDTH_BYTES}`,
      );
    }

    const indexKeys = new Set<string>();
    for (let x = 0; x < table.indexes.length; x += 1) {
      const idx: IndexDefinition = table.indexes[x]!;
      const xPath = `${tPath}.indexes[${x}](${idx.key})`;

      if (!COL_KEY_PATTERN.test(idx.key) || idx.key.length > MAX_ID_LENGTH) {
        push("invalid_index_key", xPath, `Invalid index key "${idx.key}"`);
      }
      if (RESERVED_WORDS.has(idx.key.toLowerCase())) {
        push("reserved_word", xPath, `Index key "${idx.key}" is a reserved SQL word`);
      }
      if (indexKeys.has(idx.key)) {
        push("duplicate_index_key", xPath, `Duplicate index key "${idx.key}"`);
      } else {
        indexKeys.add(idx.key);
      }
      if (!KNOWN_INDEX_TYPES.has(idx.type)) {
        push("unknown_index_type", xPath, `Unknown index type "${String(idx.type)}"`);
      }
      if (idx.columns.length === 0) {
        push("empty_index", xPath, "Index must include at least one column");
      }

      let indexWidth = 0;
      for (const colKey of idx.columns) {
        const col = colByKey.get(colKey);
        if (!col) {
          push("missing_index_column", xPath, `Index references missing column "${colKey}"`);
          continue;
        }
        if (col.type === "text" || col.type === "mediumtext") {
          push("unindexable_column", xPath, `Cannot index ${col.type} column "${colKey}"`);
          continue;
        }
        if (col.array) {
          push("unindexable_column", xPath, `Cannot index array column "${colKey}"`);
          continue;
        }
        if (idx.type === "unique" && !col.required) {
          push(
            "optional_unique_column",
            xPath,
            `Unique index "${idx.key}" cannot include optional column "${colKey}"`,
          );
        }
        indexWidth += columnIndexChars(col);
      }

      if (indexWidth > MAX_INDEX_WIDTH_CHARS) {
        push(
          "index_too_wide",
          xPath,
          `Index width ${indexWidth} exceeds limit ${MAX_INDEX_WIDTH_CHARS}`,
        );
      }
    }
  }

  for (const approvedId of APPROVED_TABLE_IDS) {
    if (!tableById.has(approvedId)) {
      push(
        "missing_approved_table",
        `tables(${approvedId})`,
        `Missing approved table "${approvedId}"`,
      );
    }
  }

  // Dependency checks: exists, not from a later phase, acyclic.
  for (const table of tables) {
    for (const depId of table.dependsOn) {
      const dep = tableById.get(depId);
      if (!dep) {
        push(
          "missing_dependency",
          `tables(${table.id}).dependsOn`,
          `Missing dependency "${depId}"`,
        );
        continue;
      }
      if (dep.phase > table.phase) {
        push(
          "later_phase_dependency",
          `tables(${table.id}).dependsOn`,
          `Table "${table.id}" (phase ${table.phase}) depends on later-phase "${depId}" (phase ${dep.phase})`,
        );
      }
    }
  }

  const state = new Map<string, "visiting" | "done">();
  function visit(id: string) {
    const current = state.get(id);
    if (current === "done") return;
    if (current === "visiting") {
      push(
        "circular_dependency",
        `tables(${id}).dependsOn`,
        `Circular dependency involving "${id}"`,
      );
      return;
    }
    state.set(id, "visiting");
    const table = tableById.get(id);
    if (table) {
      for (const depId of table.dependsOn) {
        if (tableById.has(depId)) visit(depId);
      }
    }
    state.set(id, "done");
  }
  for (const table of tables) {
    visit(table.id);
  }

  return issues;
}
