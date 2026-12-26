/**
 * What is looked at before a release is published. "stop" ends the publication. "later" is
 * allowed in a test release and would stop one for customers. "note" never stops.
 * See docs/phase-14/implementation-plan.md section 9.
 */
import { SUPPORTED_PRODUCT_KINDS, resolveConfig, type ReleaseContent } from "../config/release.ts";
import { CONTENT_LANGUAGES } from "../content/blocked.ts";
import type { PageLanguage } from "../page-language.ts";
import {
  FIXED_PAGES,
  FIXED_PAGE_KEYS,
  NOTICE_KEYS,
  isNoticeKey,
  landingKey,
  landingSlug,
  linkParts,
  type LinkTarget,
} from "./addresses.ts";
import { claimsIn } from "./claims.ts";
import { contactGaps, type SiteContact } from "./contact.ts";
import { linksOf, structureDifference, wordsOf, type SitePage } from "./pages.ts";
import { PICTURES, isReportSample, type PictureKey } from "./pictures.ts";
import { releasePage } from "./release.ts";
import { hasGap } from "./text.ts";

export const SITE_PROBLEMS = [
  "page_damaged",
  "language_missing",
  "languages_differ",
  "link_broken",
  "claim",
  "gap",
  "not_approved",
  "page_retired",
  "product_missing",
  "product_unsupported",
  "definition_missing",
  "definition_waiting",
  "report_language",
  "needs_differ",
  "sample_missing",
  "sample_old",
  "picture_foreign",
  "product_without_page",
  "price_missing",
  "contact_missing",
  "page_missing",
  "notice_missing",
  "notice_removed",
] as const;
export type SiteProblem = (typeof SITE_PROBLEMS)[number];
export type SiteLevel = "stop" | "later" | "note";
export interface SiteFinding {
  readonly level: SiteLevel;
  readonly problem: SiteProblem;
  /** A page, or the address of a product. */
  readonly where: string;
  readonly language?: PageLanguage;
  /** The place inside the page. */
  readonly path?: string;
  /** The kind of claim, or the target of a link. */
  readonly detail?: string;
}

export interface CheckedPage {
  /** Null: the row is gone, or it is not what the release names. */
  readonly definition: SitePage | null;
  readonly status: string;
}
export interface CheckedProduct {
  /** Null: one of the four definitions is missing or damaged. */
  readonly report: {
    readonly key: string;
    readonly languages: readonly string[];
    readonly isPublished: boolean;
    readonly needsBirthTime: boolean;
    /** False: the texts of the report changed after the sample was made. */
    readonly isSampleCurrent: boolean;
  } | null;
}

export const checkedPageKey = (key: string, language: PageLanguage) => `${key}:${language}`;

const LAST: Readonly<Partial<Record<SiteProblem, SiteLevel>>> = {
  gap: "later",
  not_approved: "later",
  definition_waiting: "later",
  price_missing: "later",
  contact_missing: "later",
  page_missing: "later",
  notice_missing: "later",
  product_without_page: "later",
  sample_old: "note",
  page_retired: "note",
};
const levelOf = (problem: SiteProblem): SiteLevel => LAST[problem] ?? "stop";

export function checkSite(input: {
  readonly content: ReleaseContent;
  readonly before: ReleaseContent | null;
  readonly pages: ReadonlyMap<string, CheckedPage>;
  readonly products: ReadonlyMap<string, CheckedProduct>;
}): readonly SiteFinding[] {
  const { content, before, pages, products } = input;
  const found: SiteFinding[] = [];
  const add = (problem: SiteProblem, where: string, more: Partial<SiteFinding> = {}) =>
    found.push({ level: levelOf(problem), problem, where, ...more });

  const shown = new Map(
    content.products
      .filter((p) => p.status === "active" && p.publishedVersionId !== undefined)
      .map((p) => [p.slug!, p]),
  );
  /** Paused or not, it is in the release. A pause must not stop a corrected notice. */
  const isOnlyPaused = (to: LinkTarget) => {
    const [kind, name] = linkParts(to);
    if (kind === "page" || kind === "account" || kind === "sign-in") return false;
    const topic = (content.categories ?? []).find((c) => c.slug === name);
    return content.products.some(
      (p) =>
        p.status === "paused" &&
        p.publishedVersionId !== undefined &&
        (kind === "topic"
          ? topic !== undefined && p.categoryId === topic.id
          : p.slug === name && hasBoth(landingKey(name))),
    );
  };
  const keys = [...new Set((content.pages ?? []).map((p) => p.key))];
  const hasBoth = (key: string) =>
    CONTENT_LANGUAGES.every((language) => releasePage(content, key, language) !== null);
  const leadsSomewhere = (to: LinkTarget) => {
    const [kind, name] = linkParts(to);
    if (kind === "page") return hasBoth(name);
    // An empty category has no page.
    if (kind === "topic") {
      const topic = (content.categories ?? []).find((c) => c.slug === name);
      return [...shown.values()].some((p) => topic !== undefined && p.categoryId === topic.id);
    }
    if (kind === "account" || kind === "sign-in") return true;
    return shown.has(name) && hasBoth(landingKey(name));
  };

  for (const key of keys) {
    const languages: Partial<Record<PageLanguage, SitePage>> = {};
    for (const language of CONTENT_LANGUAGES) {
      if (!releasePage(content, key, language)) {
        add("language_missing", key, { language });
        continue;
      }
      const page = pages.get(checkedPageKey(key, language));
      if (!page?.definition) {
        add("page_damaged", key, { language });
        continue;
      }
      languages[language] = page.definition;
      if (page.status === "retired") add("page_retired", key, { language });
      else if (page.status !== "published") add("not_approved", key, { language });
      for (const { path, text } of wordsOf(page.definition)) {
        const place = { language, path };
        for (const group of claimsIn(text)) add("claim", key, { ...place, detail: group });
        if (hasGap(text)) add("gap", key, place);
      }
      if (page.definition.kind === "notice" && page.definition.draft !== undefined) {
        add("gap", key, { language, path: "draft" });
      }
      for (const { path, to } of linksOf(page.definition)) {
        if (leadsSomewhere(to)) continue;
        const level = isOnlyPaused(to) ? "note" : "stop";
        add("link_broken", key, { language, path, detail: to, level });
      }
    }
    const { en, hi } = languages;
    const place = en && hi ? structureDifference(en, hi) : null;
    if (place !== null) add("languages_differ", key, { path: place });

    const slug = landingSlug(key);
    if (slug === null) continue;
    const product = content.products.find((p) => p.slug === slug);
    if (!product) {
      add("product_missing", key);
      continue;
    }
    const report = products.get(product.id)?.report ?? null;
    if (!report) continue;
    if (!isReportSample(report.key)) add("sample_missing", key);
    else if (!report.isSampleCurrent) add("sample_old", key);
    for (const language of CONTENT_LANGUAGES) {
      const page = languages[language];
      if (page?.kind !== "page" || !page.report) continue;
      if (page.report.needsBirthTime !== report.needsBirthTime) {
        add("needs_differ", key, { language, path: "report.needsBirthTime" });
      }
      for (const { path, picture } of picturesOf(page)) {
        if (PICTURES[picture].sample !== report.key) {
          add("picture_foreign", key, { language, path, detail: picture });
        }
      }
    }
  }

  for (const product of content.products) {
    if (product.publishedVersionId === undefined) continue;
    const slug = product.slug!;
    if (!SUPPORTED_PRODUCT_KINDS.includes(product.kind!)) add("product_unsupported", slug);
    const version = content.productVersions.find((v) => v.id === product.publishedVersionId);
    const report = products.get(product.id)?.report ?? null;
    const isBare = version !== undefined && version.reportDefinitionId === undefined;
    if (!report) {
      // The first release of a project may hold a version that names nothing. It has no page.
      if (!isBare || hasBoth(landingKey(slug))) add("definition_missing", slug);
    } else {
      if (!report.isPublished) add("definition_waiting", slug);
      for (const code of version?.languageCodes ?? []) {
        if (!report.languages.includes(code)) add("report_language", slug, { detail: code });
      }
    }
    if (version?.priceMinor === 0) add("price_missing", slug);
    if (product.status === "active" && !hasBoth(landingKey(slug))) {
      add("product_without_page", slug);
    }
  }

  const { values } = resolveConfig(content);
  const contact = values["site.contact"] as SiteContact;
  // Texts for visitors that do not stand on a page.
  const outside = (text: string, where: string, more: Partial<SiteFinding>) => {
    for (const group of claimsIn(text)) add("claim", where, { ...more, detail: group });
    if (hasGap(text)) add("gap", where, more);
  };
  for (const language of CONTENT_LANGUAGES) {
    const banner = values["site.banner"] as Readonly<Record<PageLanguage, string>>;
    outside(banner[language], "site.banner", { language });
    for (const { slug, labels } of content.categories ?? []) {
      outside(labels[language], slug, { language, path: `category.${language}` });
    }
  }
  for (const [field, text] of Object.entries(contact)) {
    outside(String(text), "contact", { path: `contact.${field}` });
  }
  for (const field of contactGaps(contact)) add("contact_missing", "contact", { path: field });
  for (const key of FIXED_PAGE_KEYS) {
    if (!keys.includes(key)) add("page_missing", FIXED_PAGES[key].path || "home");
  }
  for (const key of NOTICE_KEYS) if (!keys.includes(key)) add("notice_missing", key);
  for (const key of new Set((before?.pages ?? []).map((p) => p.key))) {
    if (isNoticeKey(key) && !keys.includes(key)) add("notice_removed", key);
  }
  return found;
}

function picturesOf(page: Extract<SitePage, { kind: "page" }>) {
  const out: { path: string; picture: PictureKey }[] = [];
  if (page.report) out.push({ path: "report.cover", picture: page.report.cover });
  page.sections.forEach((section, at) => {
    if (section.type !== "pictures") return;
    section.items.forEach((item, i) =>
      out.push({ path: `sections[${at}].items[${i}]`, picture: item.picture }),
    );
  });
  return out;
}

/** Whether a release with these findings may be published for this use. */
export const maySitePublish = (findings: readonly SiteFinding[], use: "test" | "customers") =>
  !findings.some(({ level }) => level === "stop" || (use === "customers" && level === "later"));
