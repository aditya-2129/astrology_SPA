/**
 * Every public address, and where a link of a page may lead. A page has one address in each
 * language. The address decides the language, and nobody is sent from one to the other.
 */
import { invalid, type Parser } from "../config/validate.ts";
import type { PageLanguage } from "../page-language.ts";

export const PAGE_TYPES = ["landing", "policy", "support", "home"] as const;
export type PageType = (typeof PAGE_TYPES)[number];

/** Pages that exist once. Their address is fixed in the code, their words are not. */
export const FIXED_PAGES = {
  home: { path: "", type: "home" },
  reports: { path: "reports", type: "support" },
  questions: { path: "questions", type: "support" },
  contact: { path: "contact", type: "support" },
  delivery: { path: "delivery", type: "support" },
  "how-reports-are-made": { path: "how-reports-are-made", type: "support" },
  privacy: { path: "privacy", type: "policy" },
  consent: { path: "consent", type: "policy" },
  refunds: { path: "refunds", type: "policy" },
  terms: { path: "terms", type: "policy" },
} as const satisfies Record<string, { path: string; type: PageType }>;
export type FixedPage = keyof typeof FIXED_PAGES;
export const FIXED_PAGE_KEYS = Object.keys(FIXED_PAGES) as readonly FixedPage[];

/** Texts that someone agrees to. They have no address of their own. */
export const NOTICE_KEYS = ["order-notice", "account-notice"] as const;
export type NoticeKey = (typeof NOTICE_KEYS)[number];
export const isNoticeKey = (key: string): key is NoticeKey =>
  (NOTICE_KEYS as readonly string[]).includes(key);

/** So that the key of a landing page fits where the ID of a row does. */
const MAX_SLUG = 28;
/** The part of an address that names a report or a category. */
export const SITE_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const siteSlug: Parser<string> = (value, path) =>
  typeof value === "string" &&
  value.length >= 2 &&
  value.length <= MAX_SLUG &&
  SITE_SLUG.test(value)
    ? value
    : invalid(path, "expected small letters, digits and single hyphens");

const LANDING = "report-";
export const landingKey = (slug: string) => `${LANDING}${slug}`;
export const landingSlug = (key: string) =>
  key.startsWith(LANDING) && SITE_SLUG.test(key.slice(LANDING.length))
    ? key.slice(LANDING.length)
    : null;

/** Null: a page with this key cannot exist. */
export function pageTypeOf(key: string): PageType | null {
  if (Object.hasOwn(FIXED_PAGES, key)) return FIXED_PAGES[key as FixedPage].type;
  if (isNoticeKey(key)) return "policy";
  return landingSlug(key) === null ? null : "landing";
}

/** Where a link leads: `page:privacy`, `report:dhan-yog`, `account`. Never a free address. */
export type LinkTarget =
  | `page:${FixedPage}`
  | `report:${string}`
  | `sample:${string}`
  | `topic:${string}`
  | `order:${string}`
  | "account"
  | "sign-in";

const NAMED = ["report", "sample", "topic", "order"];
export const linkTarget: Parser<LinkTarget> = (value, path) => {
  if (value === "account" || value === "sign-in") return value;
  if (typeof value === "string") {
    const at = value.indexOf(":");
    const [kind, name] = [value.slice(0, at), value.slice(at + 1)];
    if (kind === "page" && Object.hasOwn(FIXED_PAGES, name)) return value as LinkTarget;
    if (NAMED.includes(kind)) {
      siteSlug(name, path);
      return value as LinkTarget;
    }
  }
  return invalid(path, "this link does not lead to a page of the website");
};

export function linkParts(target: LinkTarget): readonly [kind: string, name: string] {
  const at = target.indexOf(":");
  return at < 0 ? [target, ""] : [target.slice(0, at), target.slice(at + 1)];
}

/** The address inside this website, in one language. */
export function addressOf(target: LinkTarget, language: PageLanguage): string {
  const [kind, name] = linkParts(target);
  // These pages have one address for both languages. The step before sets the language.
  if (kind === "order") return `/go/${language}/order/${name}`;
  if (kind === "account" || kind === "sign-in") return `/go/${language}/${kind}`;
  const path =
    kind === "page"
      ? FIXED_PAGES[name as FixedPage].path
      : kind === "report"
        ? `reports/${name}`
        : kind === "sample"
          ? `reports/${name}/sample`
          : `topics/${name}`;
  const parts = [...(language === "hi" ? ["hi"] : []), ...(path ? [path] : [])];
  return `/${parts.join("/")}`;
}

export type PublicTarget = Exclude<LinkTarget, `order:${string}` | "account" | "sign-in">;

/** What stands at an address. Null: nothing can. Whether the page is published is asked later. */
export function targetAt(segments: readonly string[]): {
  language: PageLanguage;
  target: PublicTarget | null;
} {
  const language = segments[0] === "hi" ? "hi" : "en";
  const [first = "", second, third, ...rest] = language === "hi" ? segments.slice(1) : segments;
  const found = (target: PublicTarget | null) => ({ language, target }) as const;
  if (rest.length > 0) return found(null);
  if (second !== undefined) {
    if (!SITE_SLUG.test(second) || second.length < 2 || second.length > MAX_SLUG)
      return found(null);
    if (first === "reports" && third === undefined) return found(`report:${second}`);
    if (first === "reports" && third === "sample") return found(`sample:${second}`);
    if (first === "topics" && third === undefined) return found(`topic:${second}`);
    return found(null);
  }
  const key = FIXED_PAGE_KEYS.find((name) => FIXED_PAGES[name].path === first);
  return found(key ? `page:${key}` : null);
}
