import { describe, expect, it } from "vitest";
import {
  ALL_TABLES,
  APPROVED_PHASE_02_TABLE_IDS,
  APPROVED_TABLE_IDS,
  BASE_ROW_WIDTH_BYTES,
  MAX_INDEX_WIDTH_CHARS,
  MAX_ROW_WIDTH_BYTES,
  PHASE_02_TABLES,
  computeTableMetrics,
  enumCol,
  getTableDefinition,
  index,
  int,
  str,
  unique,
  validateSchema,
  type ColumnDefinition,
  type TableDefinition,
} from "@arthaveda/database";

function cloneTables(): TableDefinition[] {
  return structuredClone([...ALL_TABLES]);
}

function codes(issues: readonly { code: string }[]): string[] {
  return issues.map((i) => i.code);
}

describe("schema inventory and validation (T-B1 to T-B8)", () => {
  it("contains exactly the 33 approved tables and 7 Phase 02 tables (T-B1)", () => {
    expect(ALL_TABLES).toHaveLength(33);
    expect(new Set(ALL_TABLES.map((t) => t.id))).toEqual(new Set(APPROVED_TABLE_IDS));
    expect(PHASE_02_TABLES.map((t) => t.id).sort()).toEqual(
      [...APPROVED_PHASE_02_TABLE_IDS].sort(),
    );
  });

  it("validates all 33 table definitions with zero issues (T-B2)", () => {
    expect(validateSchema(ALL_TABLES)).toEqual([]);
    const metrics = ALL_TABLES.map((t) => computeTableMetrics(t));
    for (const m of metrics) {
      expect(m.rowWidthBytes).toBeLessThanOrEqual(MAX_ROW_WIDTH_BYTES);
      expect(m.widestIndexChars).toBeLessThanOrEqual(MAX_INDEX_WIDTH_CHARS);
    }
    const widestRow = metrics.reduce((a, b) => (b.rowWidthBytes > a.rowWidthBytes ? b : a));
    const widestIndex = metrics.reduce((a, b) => (b.widestIndexChars > a.widestIndexChars ? b : a));
    expect(widestRow.id).toBe("jobs");
    expect(widestIndex.widestIndexChars).toBe(574);
  });

  it("rejects duplicate table, column, and index IDs (T-B3)", () => {
    const dupTable = cloneTables();
    dupTable.push(structuredClone(dupTable[0]!));
    expect(codes(validateSchema(dupTable))).toContain("duplicate_table_id");

    const dupCol = cloneTables();
    const settings = dupCol.find((t) => t.id === "settings")!;
    dupCol[dupCol.indexOf(settings)] = {
      ...settings,
      columns: [...settings.columns, str("scopeId", 36)],
    };
    expect(codes(validateSchema(dupCol))).toContain("duplicate_column_key");

    const dupIdx = cloneTables();
    const products = dupIdx.find((t) => t.id === "products")!;
    dupIdx[dupIdx.indexOf(products)] = {
      ...products,
      indexes: [...products.indexes, unique("uq_slug", ["slug"])],
    };
    expect(codes(validateSchema(dupIdx))).toContain("duplicate_index_key");
  });

  it("rejects unknown type, bad bounds, reserved word, and long ID (T-B4)", () => {
    const unknownType = cloneTables();
    const pIdx = unknownType.findIndex((t) => t.id === "usage_counters");
    unknownType[pIdx] = {
      ...unknownType[pIdx]!,
      columns: [
        ...unknownType[pIdx]!.columns,
        { key: "badCol", type: "float", required: false } as unknown as ColumnDefinition,
      ],
    };
    expect(codes(validateSchema(unknownType))).toContain("unknown_column_type");

    const badBounds = cloneTables();
    const uIdx = badBounds.findIndex((t) => t.id === "usage_counters");
    badBounds[uIdx] = {
      ...badBounds[uIdx]!,
      columns: [...badBounds[uIdx]!.columns, int("rangeBad", { min: 10, max: 2 })],
    };
    expect(codes(validateSchema(badBounds))).toContain("invalid_bounds");

    const reserved = cloneTables();
    const rIdx = reserved.findIndex((t) => t.id === "usage_counters");
    reserved[rIdx] = {
      ...reserved[rIdx]!,
      columns: [...reserved[rIdx]!.columns, str("select", 10)],
    };
    expect(codes(validateSchema(reserved))).toContain("reserved_word");

    const longId = cloneTables();
    const lIdx = longId.findIndex((t) => t.id === "usage_counters");
    longId[lIdx] = {
      ...longId[lIdx]!,
      columns: [...longId[lIdx]!.columns, str("a".repeat(37), 10)],
    };
    expect(codes(validateSchema(longId))).toContain("invalid_column_key");
  });

  it("rejects required with default and optional column in a unique index (T-B5)", () => {
    const reqDef = cloneTables();
    const idx1 = reqDef.findIndex((t) => t.id === "usage_counters");
    reqDef[idx1] = {
      ...reqDef[idx1]!,
      columns: [...reqDef[idx1]!.columns, int("badReq", {}, { required: true, default: 1 })],
    };
    expect(codes(validateSchema(reqDef))).toContain("required_with_default");

    const optUnique = cloneTables();
    const idx2 = optUnique.findIndex((t) => t.id === "products");
    optUnique[idx2] = {
      ...optUnique[idx2]!,
      indexes: [...optUnique[idx2]!.indexes, unique("uq_opt_cat", ["categoryId"])],
    };
    expect(codes(validateSchema(optUnique))).toContain("optional_unique_column");
  });

  it("checks exact row width and index width limits (T-B6)", () => {
    const makeTable = (columns: ColumnDefinition[], indexes: TableDefinition["indexes"]) => {
      const tables = cloneTables();
      const idx = tables.findIndex((t) => t.id === "usage_counters");
      tables[idx] = {
        ...tables[idx]!,
        columns,
        indexes,
      };
      return tables;
    };

    // Row width: 1067 base + 63 * 1021 (enums) + 145 (varchar 36) = 65535 exact.
    const enums63 = Array.from({ length: 63 }, (_, i) => enumCol(`e${i}`, ["a"]));
    expect(BASE_ROW_WIDTH_BYTES + 63 * 1021 + 36 * 4 + 1).toBe(MAX_ROW_WIDTH_BYTES);
    expect(validateSchema(makeTable([...enums63, str("fit", 36)], []))).toEqual([]);
    expect(
      codes(validateSchema(makeTable([...enums63, str("fit", 36), enumCol("extra", ["a"])], []))),
    ).toContain("row_too_wide");

    // Index width: 3 * 255 + 2 * 1 = 767 exact; + 1 = 768 rejected.
    const idxCols = [
      enumCol("i1", ["a"]),
      enumCol("i2", ["a"]),
      enumCol("i3", ["a"]),
      int("n1"),
      int("n2"),
      int("n3"),
    ];
    expect(
      validateSchema(makeTable(idxCols, [index("ix_fit", ["i1", "i2", "i3", "n1", "n2"])])),
    ).toEqual([]);
    expect(
      codes(
        validateSchema(
          makeTable(idxCols, [index("ix_over", ["i1", "i2", "i3", "n1", "n2", "n3"])]),
        ),
      ),
    ).toContain("index_too_wide");
  });

  it("rejects missing, circular, and later-phase dependencies (T-B7)", () => {
    const missing = cloneTables();
    const mIdx = missing.findIndex((t) => t.id === "usage_counters");
    missing[mIdx] = { ...missing[mIdx]!, dependsOn: ["no_such_table"] };
    expect(codes(validateSchema(missing))).toContain("missing_dependency");

    const later = cloneTables();
    const lIdx = later.findIndex((t) => t.id === "usage_counters");
    later[lIdx] = { ...later[lIdx]!, dependsOn: ["deliveries"] };
    expect(codes(validateSchema(later))).toContain("later_phase_dependency");

    const circular = cloneTables();
    const aIdx = circular.findIndex((t) => t.id === "products");
    const bIdx = circular.findIndex((t) => t.id === "product_versions");
    circular[aIdx] = { ...circular[aIdx]!, dependsOn: ["product_versions"] };
    circular[bIdx] = { ...circular[bIdx]!, dependsOn: ["products"] };
    expect(codes(validateSchema(circular))).toContain("circular_dependency");
  });

  it("declares all required unique constraints (T-B8)", () => {
    const hasUnique = (tableId: string, cols: string[]) =>
      getTableDefinition(tableId).indexes.some(
        (idx) => idx.type === "unique" && idx.columns.join(",") === cols.join(","),
      );

    expect(hasUnique("products", ["slug"])).toBe(true);
    expect(hasUnique("products", ["sku"])).toBe(true);
    expect(hasUnique("orders", ["orderNumber"])).toBe(true);
    expect(hasUnique("orders", ["idempotencyHash"])).toBe(true);
    expect(hasUnique("jobs", ["jobKey"])).toBe(true);
    expect(hasUnique("access_tokens", ["tokenHash"])).toBe(true);
    expect(hasUnique("settings", ["scope", "scopeId", "settingKey", "version"])).toBe(true);
    expect(hasUnique("product_versions", ["productId", "version"])).toBe(true);
    expect(hasUnique("usage_counters", ["counterKey"])).toBe(true);
    expect(hasUnique("form_definitions", ["defKey", "version"])).toBe(true);
    expect(hasUnique("page_content", ["defKey", "languageCode", "version"])).toBe(true);
    expect(hasUnique("astrology_endpoints", ["defKey", "version"])).toBe(true);
    expect(hasUnique("calculation_plans", ["defKey", "version"])).toBe(true);
    expect(hasUnique("report_definitions", ["defKey", "version"])).toBe(true);
    expect(hasUnique("interpretation_rules", ["ruleSetKey", "defKey", "version"])).toBe(true);
    expect(
      hasUnique("knowledge_library", ["ruleSetKey", "defKey", "languageCode", "version"]),
    ).toBe(true);
    expect(hasUnique("prompt_templates", ["defKey", "languageCode", "version"])).toBe(true);
    expect(hasUnique("pdf_templates", ["defKey", "version"])).toBe(true);
    expect(hasUnique("birth_profiles", ["profileGroupId", "revision"])).toBe(true);
    expect(hasUnique("reports", ["orderId", "revision"])).toBe(true);
    expect(hasUnique("report_reviews", ["reportId", "sequenceNo"])).toBe(true);

    // Explicitly verify phoneLookup is NOT unique.
    const customers = getTableDefinition("customers");
    expect(
      customers.indexes.some((i) => i.type === "unique" && i.columns.includes("phoneLookup")),
    ).toBe(false);
  });
});
