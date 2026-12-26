/** Reads what the checks before publishing need, then runs them. */
import {
  CONTENT_LANGUAGES,
  SAMPLE_TEXTS,
  checkSite,
  checkedPageKey,
  isAppError,
  isReportSample,
  isStoreError,
  landingKey,
  releasePage,
  sampleTextsOf,
  type CheckedPage,
  type CheckedProduct,
  type ReleaseContent,
  type SiteFinding,
} from "@arthaveda/core";
import type { RowStore } from "../store/port.ts";
import { activeContentPin, loadContentRelease } from "./content.ts";
import { definitionsToShow } from "./definitions.ts";
import { readReleasedPage } from "./pages.ts";

/** Appwrite drops connections when dozens of rows are read at the same moment. */
const AT_ONCE = 6;

export async function inGroups<T, R>(
  items: readonly T[],
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  for (let at = 0; at < items.length; at += AT_ONCE) {
    out.push(...(await Promise.all(items.slice(at, at + AT_ONCE).map(run))));
  }
  return out;
}

/** Null for a page or definition that is wrong. A database that does not answer is no finding. */
async function orNull<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    if (isAppError(error) && !isStoreError(error) && error.code !== "unavailable") return null;
    throw error;
  }
}

export async function findSiteProblems(
  store: RowStore,
  content: ReleaseContent,
  before: ReleaseContent | null,
): Promise<readonly SiteFinding[]> {
  // The first format knows no pages, so there is nothing to look at.
  if (content.schema === 1) return [];
  const pages = new Map<string, CheckedPage>();
  await inGroups(content.pages ?? [], async (page) => {
    const record = await orNull(readReleasedPage(store, page));
    pages.set(checkedPageKey(page.key, page.language), {
      definition: record?.definition ?? null,
      status: record?.status ?? "missing",
    });
  });

  const products = new Map<string, CheckedProduct>();
  await inGroups(content.products, async (product) => {
    const version = content.productVersions.find((v) => v.id === product.publishedVersionId);
    const all = version ? await orNull(definitionsToShow(store, version)) : null;
    if (!all) {
      products.set(product.id, { report: null });
      return;
    }
    const { report, form, plan, pdf } = all;
    const isShown = CONTENT_LANGUAGES.some(
      (language) => releasePage(content, landingKey(product.slug!), language) !== null,
    );
    products.set(product.id, {
      report: {
        key: report.key,
        languages: report.definition.languages,
        isPublished: [report, form, plan, pdf].every((d) => d?.status === "published"),
        // No form accepts an unknown time. If one ever does, the pages have to say so.
        needsBirthTime:
          form.definition.schema === 2 || form.definition.inputs.includes("birth_time"),
        isSampleCurrent:
          !isShown ||
          !isReportSample(report.key) ||
          (await isCurrent(store, report.key, report.definition.contentSet)),
      },
    });
  });
  return checkSite({ content, before, pages, products });
}

async function isCurrent(store: RowStore, sample: keyof typeof SAMPLE_TEXTS, set: string) {
  const pin = await orNull(activeContentPin(store, set));
  const release = pin ? await orNull(loadContentRelease(store, pin)) : null;
  return release !== null && sampleTextsOf(release) === SAMPLE_TEXTS[sample];
}
