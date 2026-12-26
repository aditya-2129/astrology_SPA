/** The real draft pages, the notices and one report without a price, published in the simulator. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PageLanguage } from "@arthaveda/core";
import {
  SYNTHETIC_PRODUCT_VERSION_ID,
  createCatalogueRepository,
  createConfigurationRepository,
  createPagesRepository,
  scopedStore,
  type RowStore,
} from "@arthaveda/database";

const actorId = "made-up-simulator";
const read = (language: PageLanguage) =>
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, `../content/site/pages.${language}.json`), "utf8"),
  ) as Record<string, unknown>;

export async function addSimulatedSite(rows: RowStore): Promise<number> {
  const store = scopedStore(rows, "config_admin");
  const pages = createPagesRepository({ store });
  const catalogue = createCatalogueRepository({ store });
  const repo = createConfigurationRepository({ store });

  const [en, hi] = [read("en"), read("hi")];
  const approved: { key: string; version: number }[] = [];
  for (const key of Object.keys(en)) {
    const { version } = (
      await pages.createDraft({ key, words: { en: en[key], hi: hi[key] }, actorId })
    ).en;
    const waiting = await pages.submit({ key, version, expectedRev: 0 });
    await pages.approve({
      key,
      version,
      expectedRev: 1,
      checksums: { en: waiting.en.checksum, hi: waiting.hi.checksum },
      actorId,
    });
    approved.push({ key, version });
  }

  const pins = (await rows.get("product_versions", SYNTHETIC_PRODUCT_VERSION_ID))!;
  const product = await catalogue.createProduct({
    slug: "dhan-yog",
    kind: "birth_report",
    categoryId: null,
    sortOrder: 1,
  });
  const version = await catalogue.createVersion({
    productId: product.id,
    priceMinor: 0,
    currency: "INR",
    languageCodes: ["en", "hi"],
    definitions: {
      formDefinitionId: String(pins.formDefinitionId),
      calculationPlanId: String(pins.calculationPlanId),
      reportDefinitionId: String(pins.reportDefinitionId),
      pdfTemplateId: String(pins.pdfTemplateId),
    },
    actorId,
  });
  const change = { products: [{ id: product.id, versionId: version.id }], pages: approved };
  const preview = await repo.preview(change);
  const stops = preview.findings.filter(({ level }) => level === "stop");
  if (stops.length > 0) throw new Error(`The website cannot be shown: ${JSON.stringify(stops)}`);
  await repo.publish({
    ...change,
    expectedActivation: preview.expectedActivation,
    approvedChecksum: preview.checksum,
    idempotencyKey: "made-up-simulated-site",
    actorId,
  });
  return approved.length;
}
