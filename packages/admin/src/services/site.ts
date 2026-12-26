/**
 * Pages, products and categories. Every change has its audit row in the same transaction, and
 * nothing here is seen by visitors: only a release does that.
 * See docs/phase-14/implementation-plan.md section 5.
 */
import {
  resolveConfig,
  CONTENT_LANGUAGES,
  FIXED_PAGE_KEYS,
  NOTICE_KEYS,
  digestCanonical,
  isAppError,
  isNoticeKey,
  isStoreError,
  landingKey,
  pageTypeOf,
  type AuditAction,
  type AuditDetail,
  type ReleaseContent,
} from "@arthaveda/core";
import {
  auditedStore,
  createCatalogueRepository,
  createPagesRepository,
  listDefinitions,
  type CatalogueRepository,
  type PageVersion,
  type PageWords,
  type PagesRepository,
  type RowOperation,
} from "@arthaveda/database";
import type {
  CatalogueView,
  SitePageDetail,
  SitePageEntry,
  SitePageList,
  SitePageVersion,
} from "../contract.ts";
import { AdminError } from "../errors.ts";
import { assertFresh, type AdminActor, type AdminRequest } from "../guard.ts";
import {
  ANY_TEXT,
  CHECKSUM,
  IDEMPOTENCY_KEY,
  ROW_ID,
  fields,
  integer,
  text,
  textList,
} from "../input.ts";
import { configStore, type AdminRuntime } from "../runtime.ts";
import { liveRelease, memberNames } from "./configuration.ts";

const pagesOf = (runtime: AdminRuntime) =>
  createPagesRepository({ store: configStore(runtime), clock: runtime.clock });

interface Repositories {
  readonly pages: PagesRepository;
  readonly catalogue: CatalogueRepository;
}

/** Runs one change with its audit row. A repeated submission changes nothing a second time. */
async function audited<T>(
  request: AdminRequest,
  actor: AdminActor,
  input: {
    readonly action: AuditAction;
    readonly idempotencyKey: unknown;
    readonly asked: unknown;
    readonly type: "page" | "product" | "category";
    /** Without an ID: the row that is about to be created. */
    readonly id?: string;
    readonly detail: (operations: readonly RowOperation[]) => AuditDetail;
  },
  change: (all: Repositories) => Promise<T>,
) {
  const { clock } = request.runtime;
  const wrapped = auditedStore(
    configStore(request.runtime),
    {
      actorType: "admin",
      actorId: actor.userId,
      actionCode: input.action,
      requestId: request.requestId,
      idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
      requestHash: digestCanonical({ action: input.action, asked: input.asked }),
      describe: (operations) => ({
        resourceType: input.type,
        resourceId: input.id ?? operations[0]!.rowId,
        detail: input.detail(operations),
      }),
    },
    { clock },
  );
  const store = wrapped.store;
  return wrapped.run(() =>
    change({
      pages: createPagesRepository({ store, clock }),
      catalogue: createCatalogueRepository({ store }),
    }),
  );
}

const versionView = (
  version: PageVersion,
  liveVersion: number | null,
  nameOf: (id: string | null) => string | null,
): SitePageVersion => ({
  version: version.en.version,
  status: version.en.status,
  rev: version.en.rev,
  isLive: version.en.version === liveVersion,
  updatedAt: version.en.updatedAt,
  authorName: nameOf(version.en.authorId),
});

const liveVersionOf = (content: ReleaseContent | null, key: string) =>
  content?.pages?.find((page) => page.key === key)?.version ?? null;

function requireKey(key: string): string {
  if (pageTypeOf(key) === null) throw new AdminError("not_found");
  return key;
}

export async function listPages(request: AdminRequest): Promise<SitePageList> {
  const { runtime } = request;
  const [live, nameOf, { products, categories }] = await Promise.all([
    liveRelease(runtime),
    memberNames(runtime),
    createCatalogueRepository({ store: configStore(runtime) }).list(),
  ]);
  const landings = products.filter((p) => p.status !== "retired").map((p) => landingKey(p.slug));
  const known = new Set<string>([
    ...FIXED_PAGE_KEYS,
    ...landings,
    ...NOTICE_KEYS,
    ...(live.content?.pages ?? []).map((page) => page.key),
  ]);
  const pages: SitePageEntry[] = [];
  for (const key of known) {
    const liveVersion = liveVersionOf(live.content, key);
    let newest: SitePageVersion | null = null;
    let waiting: SitePageVersion | null = null;
    let isDamaged = false;
    try {
      const versions = (await pagesOf(runtime).listVersions(key)).map((version) =>
        versionView(version, liveVersion, nameOf),
      );
      newest = versions[0] ?? null;
      waiting =
        versions.find(
          ({ version, status }) =>
            (status === "in_review" || status === "published") && version > (liveVersion ?? 0),
        ) ?? null;
    } catch (error) {
      // One damaged page must not close the screen that repairs it.
      if (!isAppError(error) || isStoreError(error)) throw error;
      isDamaged = true;
    }
    pages.push({
      key,
      type: pageTypeOf(key)!,
      isNotice: isNoticeKey(key),
      liveVersion,
      newest,
      waiting,
      isDamaged,
    });
  }
  return { pages, topics: categories.map(({ slug, labels }) => ({ slug, name: labels.en })) };
}

export async function readPage(
  request: AdminRequest,
  query: URLSearchParams,
  actor: AdminActor,
  id: string,
): Promise<SitePageDetail> {
  const { runtime } = request;
  const key = requireKey(id);
  const asked = query.get("version");
  if (asked !== null && !/^\d{1,6}$/.test(asked)) throw new AdminError("invalid_request");
  const [versions, live, nameOf] = await Promise.all([
    pagesOf(runtime).listVersions(key),
    liveRelease(runtime),
    memberNames(runtime),
  ]);
  const shown =
    asked === null ? versions[0] : versions.find(({ en }) => en.version === Number(asked));
  if (asked !== null && !shown) throw new AdminError("not_found");
  const liveVersion = liveVersionOf(live.content, key);
  return {
    key,
    type: pageTypeOf(key)!,
    versions: versions.map((version) => versionView(version, liveVersion, nameOf)),
    shown: shown
      ? {
          version: shown.en.version,
          status: shown.en.status,
          rev: shown.en.rev,
          words: { en: shown.en.definition, hi: shown.hi.definition },
          checksums: { en: shown.en.checksum, hi: shown.hi.checksum },
        }
      : null,
    may: {
      write: actor.capabilities.has("content.draft"),
      approve: actor.capabilities.has("content.approve"),
    },
  };
}

const wordsIn = (value: unknown): PageWords => {
  const { en, hi } = fields(value, ["en", "hi"]);
  return { en, hi };
};

export async function createPageDraft(request: AdminRequest, body: unknown, actor: AdminActor) {
  const input = fields(body, ["key", "words", "idempotencyKey"]);
  const key = requireKey(text(input.key, ROW_ID));
  const words = wordsIn(input.words);
  const result = await audited(
    request,
    actor,
    {
      action: "page.draft_created",
      idempotencyKey: input.idempotencyKey,
      asked: { key, words },
      type: "page",
      detail: ([first]) => ({
        pageKey: key,
        version: first?.kind === "create" ? Number(first.data.version) : 0,
      }),
    },
    ({ pages }) => pages.createDraft({ key, words, actorId: actor.userId }),
  );
  const version = result.replayed ? Number(result.record.detail.version) : result.value.en.version;
  return { key, version, replayed: result.replayed };
}

interface PageStep {
  readonly action: AuditAction;
  readonly run: (
    pages: PagesRepository,
    at: { key: string; version: number; expectedRev: number },
  ) => Promise<unknown>;
  readonly asked?: unknown;
  readonly checksum?: string;
}
async function changePage(
  request: AdminRequest,
  actor: AdminActor,
  id: string,
  input: Record<string, unknown>,
  step: PageStep,
) {
  const at = {
    key: requireKey(id),
    version: integer(input.version),
    expectedRev: integer(input.expectedRev),
  };
  const { en } = await pagesOf(request.runtime).get(at.key, at.version);
  const result = await audited(
    request,
    actor,
    {
      action: step.action,
      idempotencyKey: input.idempotencyKey,
      asked: { at, more: step.asked ?? null },
      type: "page",
      id: en.id,
      detail: () => ({
        pageKey: at.key,
        version: at.version,
        rev: at.expectedRev + 1,
        ...(step.checksum ? { checksum: step.checksum } : {}),
      }),
    },
    ({ pages }) => step.run(pages, at),
  );
  return { ...at, rev: at.expectedRev + 1, replayed: result.replayed };
}

const PAGE_FIELDS = ["version", "expectedRev", "idempotencyKey"];

export async function updatePageDraft(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, [...PAGE_FIELDS, "words"]);
  const words = wordsIn(input.words);
  return changePage(request, actor, id, input, {
    action: "page.draft_updated",
    asked: words,
    run: (pages, at) => pages.updateDraft({ ...at, words, actorId: actor.userId }),
  });
}

export async function submitPage(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  return changePage(request, actor, id, fields(body, PAGE_FIELDS), {
    action: "page.submitted",
    run: (pages, at) => pages.submit(at),
  });
}

/** The owner approves exactly the words that were on the screen, in both languages. */
export async function approvePage(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, [...PAGE_FIELDS, "checksums"]);
  const sent = fields(input.checksums, ["en", "hi"]);
  const checksums = { en: text(sent.en, CHECKSUM), hi: text(sent.hi, CHECKSUM) };
  return changePage(request, actor, id, input, {
    action: "page.approved",
    asked: checksums,
    checksum: digestCanonical(checksums),
    run: (pages, at) => pages.approve({ ...at, checksums, actorId: actor.userId }),
  });
}

/** A version that visitors see stays until a release without it is published. */
export async function retirePage(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, PAGE_FIELDS);
  const { content } = await liveRelease(request.runtime);
  if (liveVersionOf(content, id) === integer(input.version)) {
    throw new AdminError("invalid_transition");
  }
  return changePage(request, actor, id, input, {
    action: "page.retired",
    run: (pages, at) => pages.retire(at),
  });
}

export async function readCatalogueView(request: AdminRequest): Promise<CatalogueView> {
  const { runtime } = request;
  const store = configStore(runtime);
  const [{ products, versions, categories }, live, definitions] = await Promise.all([
    createCatalogueRepository({ store }).list(),
    liveRelease(runtime),
    listDefinitions(store),
  ]);
  const nameOf = new Map(definitions.map((d) => [d.id, `${d.key} ${d.version}`]));
  return {
    maxPriceMinor: await highestPrice(runtime),
    products: products.map((product) => {
      const now = live.content?.products.find((p) => p.id === product.id);
      return {
        id: product.id,
        slug: product.slug,
        kind: product.kind,
        status: product.status,
        categoryId: product.categoryId,
        sortOrder: product.sortOrder,
        rev: product.rev,
        liveVersionId: now?.publishedVersionId ?? null,
        isChanged:
          now !== undefined &&
          ((now.categoryId ?? null) !== product.categoryId ||
            (now.sortOrder ?? 0) !== product.sortOrder),
        versions: versions
          .filter((v) => v.productId === product.id)
          .map((v) => ({
            id: v.id,
            version: v.version,
            status: v.status,
            priceMinor: v.priceMinor,
            currency: v.currency,
            languageCodes: v.languageCodes,
            report: nameOf.get(v.reportDefinitionId) ?? "-",
            definitions: {
              formDefinitionId: v.formDefinitionId,
              calculationPlanId: v.calculationPlanId,
              reportDefinitionId: v.reportDefinitionId,
              pdfTemplateId: v.pdfTemplateId,
            },
          })),
      };
    }),
    categories: categories.map((category) => {
      const now = live.content?.categories?.find((c) => c.id === category.id);
      return {
        ...category,
        isLive: now !== undefined,
        isChanged:
          now !== undefined &&
          (now.sortOrder !== category.sortOrder ||
            digestCanonical(now.labels) !== digestCanonical(category.labels)),
      };
    }),
    definitions: definitions.filter(
      ({ status }) => status === "published" || status === "in_review",
    ),
  };
}

const idOrNull = (value: unknown) => (value === null ? null : text(value, ROW_ID));

export async function createProduct(request: AdminRequest, body: unknown, actor: AdminActor) {
  const input = fields(body, ["slug", "kind", "categoryId", "sortOrder", "idempotencyKey"]);
  const asked = {
    slug: text(input.slug, ANY_TEXT),
    kind: text(input.kind, ANY_TEXT),
    categoryId: idOrNull(input.categoryId),
    sortOrder: integer(input.sortOrder),
  };
  const result = await audited(
    request,
    actor,
    {
      action: "product.created",
      idempotencyKey: input.idempotencyKey,
      asked,
      type: "product",
      detail: () => ({ slug: asked.slug }),
    },
    ({ catalogue }) => catalogue.createProduct(asked),
  );
  return { id: result.replayed ? result.record.resourceId : result.value.id };
}

async function requireRow(
  runtime: AdminRuntime,
  table: "products" | "product_categories",
  id: string,
) {
  const row = await configStore(runtime).get(table, id);
  if (!row) throw new AdminError("not_found");
  return row;
}

export async function updateProduct(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, ["expectedRev", "categoryId", "sortOrder", "idempotencyKey"]);
  const asked = {
    id,
    expectedRev: integer(input.expectedRev),
    categoryId: idOrNull(input.categoryId),
    sortOrder: integer(input.sortOrder),
  };
  const { slug } = await requireRow(request.runtime, "products", id);
  const result = await audited(
    request,
    actor,
    {
      action: "product.changed",
      idempotencyKey: input.idempotencyKey,
      asked,
      type: "product",
      id,
      detail: () => ({ slug: String(slug), rev: asked.expectedRev + 1 }),
    },
    ({ catalogue }) => catalogue.updateProduct(asked),
  );
  return { replayed: result.replayed };
}

export async function setProductStatus(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, ["expectedRev", "status", "idempotencyKey"]);
  const status = text(input.status, /^(active|paused|retired)$/) as "active" | "paused" | "retired";
  const asked = { id, expectedRev: integer(input.expectedRev), status };
  if (status !== "paused") assertFresh(request.runtime, actor, true);
  const { slug, publishedVersionId } = await requireRow(request.runtime, "products", id);
  // It cannot be undone, and no earlier release with this product could come back.
  if (status === "retired" && publishedVersionId && !actor.roles.includes("owner")) {
    throw new AdminError("owner_only");
  }
  const result = await audited(
    request,
    actor,
    {
      action: "product.status_changed",
      idempotencyKey: input.idempotencyKey,
      asked,
      type: "product",
      id,
      detail: () => ({ slug: String(slug), status, rev: asked.expectedRev + 1 }),
    },
    ({ catalogue }) => catalogue.setProductStatus(asked),
  );
  return { replayed: result.replayed };
}

async function highestPrice(runtime: AdminRuntime): Promise<number> {
  const { content } = await liveRelease(runtime);
  return content ? Number(resolveConfig(content).values["commerce.maxPriceMinor"]) : 0;
}

export async function createProductVersion(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, [
    "priceMinor",
    "currency",
    "languageCodes",
    "definitions",
    "idempotencyKey",
  ]);
  const sent = fields(input.definitions, [
    "formDefinitionId",
    "calculationPlanId",
    "reportDefinitionId",
    "pdfTemplateId",
  ]);
  const asked = {
    productId: id,
    priceMinor: integer(input.priceMinor),
    // Every page shows rupees.
    currency: text(input.currency, /^INR$/),
    languageCodes: textList(input.languageCodes, /^[a-z]{2}$/, CONTENT_LANGUAGES.length),
    definitions: {
      formDefinitionId: text(sent.formDefinitionId, ROW_ID),
      calculationPlanId: text(sent.calculationPlanId, ROW_ID),
      reportDefinitionId: text(sent.reportDefinitionId, ROW_ID),
      pdfTemplateId: text(sent.pdfTemplateId, ROW_ID),
    },
  };
  if (asked.priceMinor > (await highestPrice(request.runtime))) {
    throw new AdminError("config_invalid", { fields: ["priceMinor"] });
  }
  const { slug } = await requireRow(request.runtime, "products", id);
  const result = await audited(
    request,
    actor,
    {
      action: "product.version_created",
      idempotencyKey: input.idempotencyKey,
      asked,
      type: "product",
      // The price itself is in the version, which never changes.
      detail: ([first]) => ({
        slug: String(slug),
        version: first?.kind === "create" ? Number(first.data.version) : 0,
      }),
    },
    ({ catalogue }) => catalogue.createVersion({ ...asked, actorId: actor.userId }),
  );
  return { id: result.replayed ? result.record.resourceId : result.value.id };
}

export async function createCategory(request: AdminRequest, body: unknown, actor: AdminActor) {
  const input = fields(body, ["slug", "labels", "sortOrder", "idempotencyKey"]);
  const asked = {
    slug: text(input.slug, ANY_TEXT),
    labels: input.labels,
    sortOrder: integer(input.sortOrder),
  };
  const result = await audited(
    request,
    actor,
    {
      action: "category.created",
      idempotencyKey: input.idempotencyKey,
      asked,
      type: "category",
      detail: () => ({ slug: asked.slug }),
    },
    ({ catalogue }) => catalogue.createCategory(asked),
  );
  return { id: result.replayed ? result.record.resourceId : result.value.id };
}

export async function updateCategory(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, ["expectedRev", "labels", "sortOrder", "idempotencyKey"]);
  const asked = {
    id,
    expectedRev: integer(input.expectedRev),
    labels: input.labels,
    sortOrder: integer(input.sortOrder),
  };
  const { slug } = await requireRow(request.runtime, "product_categories", id);
  const result = await audited(
    request,
    actor,
    {
      action: "category.changed",
      idempotencyKey: input.idempotencyKey,
      asked,
      type: "category",
      id,
      detail: () => ({ slug: String(slug), rev: asked.expectedRev + 1 }),
    },
    ({ catalogue }) => catalogue.updateCategory(asked),
  );
  return { replayed: result.replayed };
}
