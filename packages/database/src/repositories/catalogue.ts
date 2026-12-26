/**
 * Products, their versions and categories, as the admin area writes them. Nothing here is seen by
 * visitors before a release names it. A version never changes: another price is another version.
 */
import {
  AppError,
  SUPPORTED_PRODUCT_KINDS,
  ALLOWED_CURRENCIES,
  CONTENT_LANGUAGES,
  canonicalJson,
  categoryLabels,
  digestCanonical,
  isStoreError,
  rowIdFrom,
  siteSlug,
  type PageLanguage,
} from "@arthaveda/core";
import type { Row, RowData, RowOperation, RowStore, TableId } from "../store/port.ts";
import { guardedUpdate, listAll } from "./configuration-rows.ts";
import { definitionsToShow, type DefinitionIds } from "./definitions.ts";

export type ProductStatus = "draft" | "active" | "paused" | "retired";
export interface CatalogueProduct {
  readonly id: string;
  readonly slug: string;
  readonly kind: string;
  readonly status: ProductStatus;
  readonly categoryId: string | null;
  readonly publishedVersionId: string | null;
  readonly sortOrder: number;
  readonly rev: number;
}
export interface CatalogueVersion extends Required<DefinitionIds> {
  readonly id: string;
  readonly productId: string;
  readonly version: number;
  readonly status: string;
  readonly priceMinor: number;
  readonly currency: string;
  readonly languageCodes: readonly string[];
  readonly authorId: string | null;
  readonly rev: number;
}
export interface CatalogueCategory {
  readonly id: string;
  readonly slug: string;
  readonly labels: Readonly<Record<PageLanguage, string>>;
  readonly status: "draft" | "active" | "retired";
  readonly sortOrder: number;
  readonly rev: number;
}

const orNull = (value: unknown) => (value ? String(value) : null);
const toProduct = (row: Row): CatalogueProduct => ({
  id: row.$id,
  slug: String(row.slug),
  kind: String(row.kind),
  status: row.status as ProductStatus,
  categoryId: orNull(row.categoryId),
  publishedVersionId: orNull(row.publishedVersionId),
  sortOrder: Number(row.sortOrder ?? 0),
  rev: Number(row.rev),
});
const toVersion = (row: Row): CatalogueVersion => ({
  id: row.$id,
  productId: String(row.productId),
  version: Number(row.version),
  status: String(row.status),
  priceMinor: Number(row.priceMinor),
  currency: String(row.currency),
  languageCodes: Array.isArray(row.languageCodes) ? row.languageCodes.map(String) : [],
  formDefinitionId: String(row.formDefinitionId ?? ""),
  calculationPlanId: String(row.calculationPlanId ?? ""),
  reportDefinitionId: String(row.reportDefinitionId ?? ""),
  pdfTemplateId: String(row.pdfTemplateId ?? ""),
  authorId: orNull(row.authorId),
  rev: Number(row.rev),
});
const toCategory = (row: Row): CatalogueCategory => ({
  id: row.$id,
  slug: String(row.slug),
  labels: categoryLabels(JSON.parse(String(row.labelsJson)), "labels"),
  status: row.status as CatalogueCategory["status"],
  sortOrder: Number(row.sortOrder),
  rev: Number(row.rev),
});

const requireOrder = (sortOrder: number) => {
  if (!Number.isSafeInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
    throw new AppError("invalid", "The place in the list is not allowed", "config_invalid");
  }
  return sortOrder;
};

export function createCatalogueRepository(deps: { store: RowStore }) {
  const { store } = deps;

  async function read<T>(table: TableId, id: string, to: (row: Row) => T): Promise<T> {
    const row = await store.get(table, id);
    if (!row) throw new AppError("not_found", "It does not exist");
    return to(row);
  }

  /** `id` depends on the request, so a repeated one finds its own row instead of adding one. */
  async function commit(table: TableId, id: string, operations: RowOperation[]): Promise<void> {
    try {
      await store.commit(operations);
    } catch (error) {
      if (!isStoreError(error)) throw error;
      if (error.code === "conflict") {
        throw new AppError("stale", "This address is taken, or someone else was faster");
      }
      if (error.code !== "unknown_outcome") throw error;
      const saved = await store.get(table, id);
      const wanted = operations.find((op) => op.rowId === id);
      const data = wanted && "data" in wanted ? wanted.data : {};
      const isDone =
        saved !== null &&
        Object.entries(data).every(
          ([k, v]) => canonicalJson(saved[k] ?? null) === canonicalJson(v ?? null),
        );
      if (!isDone) throw error;
    }
  }

  async function changeRow<T extends { id: string; rev: number }>(
    table: TableId,
    current: T,
    expectedRev: number,
    data: RowData,
  ): Promise<void> {
    if (current.rev !== expectedRev) throw new AppError("stale", "Someone else changed it");
    await commit(table, current.id, guardedUpdate(table, current, data));
  }

  async function list() {
    const [products, versions, categories] = await Promise.all([
      listAll(store, "products"),
      listAll(store, "product_versions"),
      listAll(store, "product_categories"),
    ]);
    return {
      products: products.map(toProduct).sort((a, b) => a.sortOrder - b.sortOrder),
      versions: versions.map(toVersion).sort((a, b) => b.version - a.version),
      categories: categories.map(toCategory).sort((a, b) => a.sortOrder - b.sortOrder),
    };
  }

  async function requireCategory(id: string | null): Promise<void> {
    if (id === null) return;
    const category = await read("product_categories", id, toCategory);
    if (category.status === "retired") throw new AppError("invalid", "This category is retired");
  }

  async function createProduct(input: {
    slug: string;
    kind: string;
    categoryId: string | null;
    sortOrder: number;
  }): Promise<CatalogueProduct> {
    const slug = siteSlug(input.slug, "slug");
    if (!SUPPORTED_PRODUCT_KINDS.includes(input.kind)) {
      throw new AppError("invalid", "This kind of product cannot be made yet", "config_invalid");
    }
    await requireCategory(input.categoryId);
    const id = rowIdFrom("prd_", `product:${slug}`);
    await commit("products", id, [
      {
        kind: "create",
        table: "products",
        rowId: id,
        data: {
          slug,
          sku: slug.toUpperCase(),
          kind: input.kind,
          status: "draft",
          categoryId: input.categoryId,
          sortOrder: requireOrder(input.sortOrder),
          rev: 0,
        },
      },
    ]);
    return read("products", id, toProduct);
  }

  /** The address stays: visitors and search engines may already have it. */
  async function updateProduct(input: {
    id: string;
    expectedRev: number;
    categoryId: string | null;
    sortOrder: number;
  }): Promise<CatalogueProduct> {
    const current = await read("products", input.id, toProduct);
    if (current.status === "retired") {
      throw new AppError("invalid_transition", "This product is retired");
    }
    await requireCategory(input.categoryId);
    await changeRow("products", current, input.expectedRev, {
      categoryId: input.categoryId,
      sortOrder: requireOrder(input.sortOrder),
    });
    return read("products", input.id, toProduct);
  }

  /** Works at once. Going back to an older release never ends a pause. */
  async function setProductStatus(input: {
    id: string;
    expectedRev: number;
    status: "active" | "paused" | "retired";
  }): Promise<CatalogueProduct> {
    const current = await read("products", input.id, toProduct);
    const allowed: Readonly<Record<ProductStatus, readonly ProductStatus[]>> = {
      draft: ["retired"],
      active: ["paused", "retired"],
      paused: ["active", "retired"],
      retired: [],
    };
    if (!allowed[current.status].includes(input.status)) {
      throw new AppError("invalid_transition", `This product is ${current.status}`);
    }
    await changeRow("products", current, input.expectedRev, { status: input.status });
    return read("products", input.id, toProduct);
  }

  async function createVersion(input: {
    productId: string;
    priceMinor: number;
    currency: string;
    languageCodes: readonly string[];
    definitions: Required<DefinitionIds>;
    actorId: string;
  }): Promise<CatalogueVersion> {
    const product = await read("products", input.productId, toProduct);
    if (product.status === "retired") {
      throw new AppError("invalid_transition", "This product is retired");
    }
    const { priceMinor, currency } = input;
    const languageCodes = CONTENT_LANGUAGES.filter((l) => input.languageCodes.includes(l));
    if (
      !Number.isSafeInteger(priceMinor) ||
      priceMinor < 0 ||
      priceMinor > 2_147_483_647 ||
      !(ALLOWED_CURRENCIES as readonly string[]).includes(currency) ||
      languageCodes.length === 0 ||
      languageCodes.length !== input.languageCodes.length
    ) {
      throw new AppError("invalid", "Price or languages are not allowed", "config_invalid");
    }
    const { report } = await definitionsToShow(store, input.definitions);
    if (languageCodes.some((code) => !report.definition.languages.includes(code))) {
      throw new AppError("invalid", "The report does not have this language", "language_missing");
    }
    const [latest] = await store.list("product_versions", {
      filters: [{ field: "productId", op: "eq", value: product.id }],
      orderBy: { field: "version", direction: "desc" },
      limit: 1,
    });
    const version = latest ? Number(latest.version) + 1 : 1;
    const definition = { kind: product.kind };
    const { formDefinitionId, calculationPlanId, reportDefinitionId, pdfTemplateId } =
      input.definitions;
    const says = {
      productId: product.id,
      version,
      priceMinor,
      currency,
      languageCodes: [...languageCodes],
      formDefinitionId,
      calculationPlanId,
      reportDefinitionId,
      pdfTemplateId,
    };
    const id = rowIdFrom("prv_", `product-version:${product.id}:${version}`);
    await commit("product_versions", id, [
      {
        kind: "create",
        table: "product_versions",
        rowId: id,
        data: {
          ...says,
          status: "in_review",
          definitionJson: canonicalJson(definition),
          checksum: digestCanonical({ ...says, definition }),
          authorId: input.actorId,
          rev: 0,
        },
      },
    ]);
    return read("product_versions", id, toVersion);
  }

  async function createCategory(input: {
    slug: string;
    labels: unknown;
    sortOrder: number;
  }): Promise<CatalogueCategory> {
    const slug = siteSlug(input.slug, "slug");
    const labels = categoryLabels(input.labels, "labels");
    const id = rowIdFrom("pct_", `category:${slug}`);
    await commit("product_categories", id, [
      {
        kind: "create",
        table: "product_categories",
        rowId: id,
        data: {
          slug,
          labelsJson: canonicalJson(labels),
          status: "draft",
          sortOrder: requireOrder(input.sortOrder),
          rev: 0,
        },
      },
    ]);
    return read("product_categories", id, toCategory);
  }

  /** Visitors see the new name with the next release that includes the category. */
  async function updateCategory(input: {
    id: string;
    expectedRev: number;
    labels: unknown;
    sortOrder: number;
  }): Promise<CatalogueCategory> {
    const current = await read("product_categories", input.id, toCategory);
    if (current.status === "retired") {
      throw new AppError("invalid_transition", "This category is retired");
    }
    await changeRow("product_categories", current, input.expectedRev, {
      labelsJson: canonicalJson(categoryLabels(input.labels, "labels")),
      sortOrder: requireOrder(input.sortOrder),
    });
    return read("product_categories", input.id, toCategory);
  }

  return {
    list,
    createProduct,
    updateProduct,
    setProductStatus,
    createVersion,
    createCategory,
    updateCategory,
  };
}
export type CatalogueRepository = ReturnType<typeof createCatalogueRepository>;
