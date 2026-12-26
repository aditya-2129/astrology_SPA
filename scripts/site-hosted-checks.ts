/**
 * What `site-hosted.ts` does with the website of Phase 14, apart from the hosted project itself, so
 * that tests run the same steps against the in-memory store. Every step looks first and can be
 * repeated. It approves no words, and nothing here can mark a release for real customers.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  CONTENT_LANGUAGES,
  addressOf,
  canonicalJson,
  isAppError,
  isForCustomers,
  isStoreError,
  listedTargets,
  type PageLanguage,
  type PublicTarget,
} from "@arthaveda/core";
import { sitePage } from "@arthaveda/checkout/site";
import {
  createCatalogueRepository,
  createConfigurationReader,
  createConfigurationRepository,
  createPagesRepository,
  createSiteReader,
  definitionsForSale,
  listDefinitions,
  scopedStore,
  type PageWords,
  type ReleaseChange,
  type RowStore,
} from "@arthaveda/database";
import { Refusal } from "./admin-hosted-local-server.ts";
import { patiently } from "./hosted-session.ts";
import { confirmed } from "./report-hosted-shared.ts";

export const SITE_TABLES = ["product_categories", "page_content"] as const;
const ACTOR = "hosted-operator";
const REPORT = "dhan-yog";
const SECOND = "made-up-report";
const NAMES = { en: "Made-up second report", hi: "बनावटी दूसरी रिपोर्ट" };
const CHANGED = { en: "Changed second report", hi: "बदली हुई दूसरी रिपोर्ट" };

type Words = Record<PageLanguage, Record<string, unknown>>;
const fileOf = (language: PageLanguage) =>
  JSON.parse(
    readFileSync(new URL(`../content/site/pages.${language}.json`, import.meta.url), "utf8"),
  ) as Record<string, Record<string, unknown>>;

/** The draft texts of the repository, and a second page that differs only by its name. */
export function draftPages(): ReadonlyMap<string, Words> {
  const [en, hi] = [fileOf("en"), fileOf("hi")];
  const pages = new Map(Object.keys(en).map((key) => [key, { en: en[key]!, hi: hi[key]! }]));
  pages.set(`report-${SECOND}`, named(pages.get(`report-${REPORT}`)!, NAMES));
  return pages;
}
const named = (words: Words, names: Record<PageLanguage, string>): Words => ({
  en: { ...words.en, heading: names.en },
  hi: { ...words.hi, heading: names.hi },
});

export interface CheckLine {
  readonly what: string;
  readonly ok: boolean;
}

export function siteSteps(rows: RowStore) {
  const store = scopedStore(rows, "config_admin");
  const pages = createPagesRepository({ store });
  const catalogue = createCatalogueRepository({ store });
  const repo = createConfigurationRepository({ store });
  const lines: CheckLine[] = [];
  const check = (what: string, ok: boolean) => void lines.push({ what, ok });

  /** The newest version of a page. A new one is written only when the words differ. */
  async function ensurePage(key: string, words: PageWords) {
    const [newest] = await pages.listVersions(key);
    const isSame =
      newest !== undefined &&
      newest.en.status !== "retired" &&
      CONTENT_LANGUAGES.every(
        (l) => canonicalJson(newest[l].definition) === canonicalJson(words[l]),
      );
    const page = isSame ? newest : await pages.createDraft({ key, words, actorId: ACTOR });
    return { key, version: page.en.version, status: page.en.status, rev: page.en.rev };
  }
  async function handIn(page: Awaited<ReturnType<typeof ensurePage>>) {
    const { key, version, rev, status } = page;
    if (status === "draft") await pages.submit({ key, version, expectedRev: rev });
    return { key, version };
  }

  async function ensureCategory() {
    const known = (await catalogue.list()).categories.find(({ slug }) => slug === "money");
    return (
      known ??
      (await catalogue.createCategory({
        slug: "money",
        labels: { en: "Money", hi: "धन" },
        sortOrder: 1,
      }))
    );
  }

  /** The definitions that wait for the owner. Such a product can be shown and never ordered. */
  async function waitingDefinitions() {
    const all = await listDefinitions(store);
    const newest = (kind: string) => {
      const found = all.find(
        (d) => d.kind === kind && ["in_review", "published"].includes(d.status),
      );
      if (!found) throw new Refusal("definition_missing");
      return found;
    };
    const chosen = [newest("form"), newest("plan"), newest("report"), newest("pdf")] as const;
    return {
      states: chosen.map(
        ({ kind, key, version, status }) => `${kind} ${key} ${version}: ${status}`,
      ),
      ids: {
        formDefinitionId: chosen[0].id,
        calculationPlanId: chosen[1].id,
        reportDefinitionId: chosen[2].id,
        pdfTemplateId: chosen[3].id,
      },
    };
  }

  async function ensureProduct(slug: string, categoryId: string, sortOrder: number) {
    const known = (await catalogue.list()).products.find((product) => product.slug === slug);
    const product =
      known ??
      (await catalogue.createProduct({ slug, kind: "birth_report", categoryId, sortOrder }));
    const version = (await catalogue.list()).versions.find((v) => v.productId === product.id);
    return { id: product.id, versionId: version?.id ?? (await addVersion(product.id)) };
  }
  async function addVersion(productId: string) {
    const version = await catalogue.createVersion({
      productId,
      priceMinor: 0,
      currency: "INR",
      languageCodes: ["en", "hi"],
      definitions: (await waitingDefinitions()).ids,
      actorId: ACTOR,
    });
    return version.id;
  }

  /** A3. Everything as drafts. Nothing of it is on the website. */
  async function bringIn() {
    const { states } = await waitingDefinitions();
    const made: Awaited<ReturnType<typeof ensurePage>>[] = [];
    for (const [key, words] of draftPages()) {
      made.push(await confirmed(() => ensurePage(key, words)));
    }
    const category = await confirmed(ensureCategory);
    const products = [
      await confirmed(() => ensureProduct(REPORT, category.id, 1)),
      await confirmed(() => ensureProduct(SECOND, category.id, 2)),
    ];
    return { pages: made, categoryId: category.id, products, definitions: states };
  }

  const key = (step: string) => `site-hosted-${step}-${randomBytes(6).toString("hex")}`;
  async function publish(step: string, change: ReleaseChange) {
    const preview = await confirmed(() => repo.preview(change));
    const stops = preview.findings.filter(({ level }) => level === "stop");
    if (stops.length > 0) {
      throw new Refusal(
        `stopped_${step}: ${stops.map((f) => `${f.problem} ${f.where}`).join(", ")}`,
      );
    }
    const input = {
      ...change,
      expectedActivation: preview.expectedActivation,
      approvedChecksum: preview.checksum,
      idempotencyKey: key(step),
      actorId: ACTOR,
    };
    const { activation, releaseNumber } = await confirmed(() => repo.publish(input));
    const open = preview.findings.filter(({ level }) => level === "later").length;
    return { activation, releaseNumber, openPoints: open };
  }
  async function goBack(step: string, toActivation: number, acceptNoPages = false) {
    const preview = await confirmed(() => repo.previewRollback(toActivation));
    const input = {
      toActivation,
      expectedActivation: preview.expectedActivation,
      approvedChecksum: preview.checksum,
      idempotencyKey: key(step),
      actorId: ACTOR,
      acceptNoPages,
    };
    return (await confirmed(() => repo.rollback(input))).activation;
  }

  /** The website as a visitor's server sees it, with a fresh memory and with its own identity. */
  function visitor() {
    const reads = { get: 0, list: 0 };
    const own = scopedStore(rows, "site_reader");
    const counted: RowStore = {
      get: (table, id) => (reads.get++, own.get(table, id)),
      list: (table, query) => (reads.list++, own.list(table, query)),
      commit: (operations) => own.commit(operations),
    };
    const runtime = { simulated: false, store: counted, reader: createSiteReader() };
    const open = async (address: string) => {
      const segments = address.split("/").filter(Boolean);
      const started = performance.now();
      const result = await sitePage({ headers: new Headers(), env: {}, runtime }, segments);
      return { result, ms: Math.round(performance.now() - started) };
    };
    const heading = async (address: string) => {
      const { result } = await open(address);
      if (typeof result === "string") return result;
      const { view } = result;
      return view.kind === "page" ? view.page.heading : view.name;
    };
    return { reads, open, heading };
  }
  const report = (slug: string, language: PageLanguage) =>
    addressOf(`report:${slug}` as PublicTarget, language);

  async function openEverything() {
    const { content } = await createConfigurationReader({ store }).current();
    check("the release is marked as a test", !isForCustomers(content));
    const targets = [
      ...listedTargets(content),
      `sample:${REPORT}` as PublicTarget,
      `sample:${SECOND}` as PublicTarget,
    ];
    const site = visitor();
    const failed: string[] = [];
    const first: number[] = [];
    const again: number[] = [];
    let canBeFound = 0;
    let canOrder = 0;
    const all = targets.flatMap((t) => CONTENT_LANGUAGES.map((language) => addressOf(t, language)));
    for (const times of [first, again]) {
      for (const address of all) {
        const { result, ms } = await confirmed(() => site.open(address));
        times.push(ms);
        if (typeof result === "string") {
          failed.push(address);
          continue;
        }
        if (result.mayBeFound) canBeFound++;
        const { view } = result;
        if ("offer" in view && view.offer?.orderHref) canOrder++;
      }
      if (times === first) check("every page opens in both languages", failed.length === 0);
    }
    check("search engines are told to stay away", canBeFound === 0);
    check("nothing can be ordered on a page", canOrder === 0);
    const reads = { ...site.reads };
    return { addresses: all.length, failed, reads, firstMs: first, againMs: again };
  }

  /** The same two questions as a new order: first the settings, then the definitions. */
  async function askToOrder(productId: string) {
    const answerOf = (error: unknown) =>
      isAppError(error) ? (error.detailCode ?? error.code) : "error";
    const reader = createConfigurationReader({ store });
    let version;
    try {
      ({ version } = await patiently(() => reader.forNewOrder({ productId, languageCode: "en" })));
    } catch (error) {
      return answerOf(error);
    }
    const definitions = scopedStore(rows, "definition_reader");
    return patiently(() =>
      definitionsForSale(definitions, version).then(
        () => "accepted",
        (error: unknown) => {
          if (isStoreError(error)) throw error;
          return answerOf(error);
        },
      ),
    );
  }

  /** The newest activation whose release has no pages: how it was before Phase 14. */
  async function beforePages() {
    for (const { activation } of await repo.history({ limit: 50 })) {
      const { content } = await confirmed(() => repo.previewRollback(activation));
      if (!content.pages?.length) return activation;
    }
    throw new Refusal("no_release_before");
  }

  /** A4. Publish as a test, open, go back, publish again, change one page, and take it back. */
  async function tryOut(drafts: Awaited<ReturnType<typeof bringIn>>) {
    const second = drafts.products[1]!;
    const secondPage = `report-${SECOND}`;
    const baseline = await beforePages();
    const [head] = await repo.history({ limit: 1 });
    // A broken run may have left the pages online. It starts from the same place again.
    if (
      head!.activation !== baseline &&
      (await repo.previewRollback(head!.activation)).content.pages?.length
    ) {
      await goBack("start", baseline, true);
    }
    check("before: no page is there", (await visitor().heading("/")) === "missing");

    // The first version of the second page, also when a run before this one added another.
    const whole: ReleaseChange = {
      products: drafts.products,
      categories: [drafts.categoryId],
      pages: await Promise.all(
        drafts.pages.map(async (page) => {
          return confirmed(async () => handIn(await ensureState(page.key, page.version)));
        }),
      ),
    };
    check("handed in, and still not visible", (await visitor().heading("/")) === "missing");

    const first = await publish("first", whole);
    const opened = await openEverything();
    const orders = await askToOrder(drafts.products[0]!.id);
    check("an order is refused, because the definitions wait", orders === "definition_missing");

    await goBack("back", baseline, true);
    check("after going back no page is there", (await visitor().heading("/")) === "missing");
    const published = await publish("again", whole);
    check("published again", (await visitor().heading(report(SECOND, "hi"))) === NAMES.hi);

    const words = named(draftPages().get(secondPage)!, CHANGED);
    const changedPage = await confirmed(async () => handIn(await ensurePage(secondPage, words)));
    await publish("change", { pages: [changedPage] });
    check("the change is visible", (await visitor().heading(report(SECOND, "en"))) === CHANGED.en);
    await goBack("undo", published.activation);
    check("the change is taken back", (await visitor().heading(report(SECOND, "en"))) === NAMES.en);

    // The mistake of Phase 03: the next publication must not bring the newer version back.
    const category = (await catalogue.list()).categories.find((c) => c.id === drafts.categoryId)!;
    await catalogue.updateCategory({
      id: category.id,
      expectedRev: category.rev,
      labels: category.labels,
      sortOrder: category.sortOrder + 1,
    });
    const last = await publish("other", { categories: [category.id] });
    check("it stays away afterwards", (await visitor().heading(report(SECOND, "en"))) === NAMES.en);
    check(
      "the first report is untouched",
      (await visitor().heading(report(REPORT, "en"))) !== "missing",
    );
    return { baseline, first, last, opened, orders, second: second.id };
  }
  async function ensureState(pageKey: string, version: number) {
    const page = (await pages.listVersions(pageKey)).find((v) => v.en.version === version)!;
    return { key: pageKey, version, status: page.en.status, rev: page.en.rev };
  }

  /** A5. In characters, as they are saved. Nothing of the words is shown. */
  async function measure() {
    const pageSizes: number[] = [];
    for (const name of draftPages().keys()) {
      for (const version of await pages.listVersions(name)) {
        for (const l of CONTENT_LANGUAGES) {
          pageSizes.push(canonicalJson(version[l].definition).length);
        }
      }
    }
    const { content, activation, releaseNumber } = await createConfigurationReader({
      store,
    }).current();
    return {
      pageRows: pageSizes.length,
      largestPage: Math.max(...pageSizes),
      allPages: pageSizes.reduce((sum, size) => sum + size, 0),
      release: canonicalJson(content).length,
      activation,
      releaseNumber,
      pagesInRelease: content.pages?.length ?? 0,
    };
  }

  return { lines, bringIn, tryOut, measure };
}
