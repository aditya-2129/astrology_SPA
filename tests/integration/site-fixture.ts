/** The real draft texts, a product under its real address, and people who may publish. */
import { readFileSync } from "node:fs";
import { createFixedClock, type PageLanguage } from "@arthaveda/core";
import {
  MemoryRowStore,
  SYNTHETIC_PRODUCT_VERSION_ID,
  createCatalogueRepository,
  createPagesRepository,
  scopedStore,
  type PageWords,
} from "@arthaveda/database";
import { NOW, WITHOUT_TEXTS, actorId, nextKey, publish, repositories } from "./config-fixture.ts";
import { seedConfiguration } from "@arthaveda/infrastructure";

const file = (language: PageLanguage) =>
  JSON.parse(
    readFileSync(new URL(`../../content/site/pages.${language}.json`, import.meta.url), "utf8"),
  ) as Record<string, Record<string, unknown>>;
const WORDS = { en: file("en"), hi: file("hi") };
export const PAGE_KEYS = Object.keys(WORDS.en);
export const wordsFor = (key: string): Record<PageLanguage, Record<string, unknown>> =>
  structuredClone({ en: WORDS.en[key]!, hi: WORDS.hi[key]! });

export async function siteFixture() {
  const store = new MemoryRowStore({ now: () => NOW, start: WITHOUT_TEXTS });
  const seeded = await seedConfiguration(store);
  const admin = scopedStore(store, "config_admin");
  const { repo, reader, orders } = repositories(admin);
  await publish(repo, { include: seeded.awaitingPublish });
  const pages = createPagesRepository({ store: admin, clock: createFixedClock(NOW) });
  const catalogue = createCatalogueRepository({ store: admin });

  /** A version that was handed in, or also approved by the owner. */
  async function page(key: string, words: PageWords = wordsFor(key), approve = true) {
    const draft = await pages.createDraft({ key, words, actorId });
    const { version } = draft.en;
    const waiting = await pages.submit({ key, version, expectedRev: 0 });
    if (approve) {
      await pages.approve({
        key,
        version,
        expectedRev: 1,
        checksums: { en: waiting.en.checksum, hi: waiting.hi.checksum },
        actorId,
      });
    }
    return { key, version };
  }
  async function product(priceMinor = 0, slug = "dhan-yog") {
    const row = (await store.get("product_versions", SYNTHETIC_PRODUCT_VERSION_ID))!;
    const definitions = {
      formDefinitionId: String(row.formDefinitionId),
      calculationPlanId: String(row.calculationPlanId),
      reportDefinitionId: String(row.reportDefinitionId),
      pdfTemplateId: String(row.pdfTemplateId),
    };
    const made = await catalogue.createProduct({
      slug,
      kind: "birth_report",
      categoryId: null,
      sortOrder: 1,
    });
    const addVersion = (price: number) =>
      catalogue.createVersion({
        productId: made.id,
        priceMinor: price,
        currency: "INR",
        languageCodes: ["en", "hi"],
        definitions,
        actorId,
      });
    const version = await addVersion(priceMinor);
    return { id: made.id, versionId: version.id, addVersion };
  }
  /** Every page and the product, live. */
  async function wholeSite() {
    const item = await product();
    const all = [];
    for (const key of PAGE_KEYS) all.push(await page(key));
    await publish(repo, { products: [{ id: item.id, versionId: item.versionId }], pages: all });
    return item;
  }
  async function goBack(
    toActivation: number,
    more: { ordinaryOnly?: boolean; acceptNoPages?: boolean } = {},
  ) {
    const preview = await repo.previewRollback(toActivation);
    return repo.rollback({
      toActivation,
      expectedActivation: preview.expectedActivation,
      approvedChecksum: preview.checksum,
      idempotencyKey: nextKey("back"),
      actorId,
      ...more,
    });
  }
  return { store, admin, repo, reader, orders, pages, catalogue, page, product, wholeSite, goBack };
}
