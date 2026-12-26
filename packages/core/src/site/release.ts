/** What a release says about the website, and which of its changes belong to the owner alone. */
import { canonicalJson } from "../canonical.ts";
import type { ReleaseContent, ReleasePage, ReleaseProduct } from "../config/release.ts";
import { resolveConfig } from "../config/release.ts";
import type { PageLanguage } from "../page-language.ts";
import {
  FIXED_PAGE_KEYS,
  isNoticeKey,
  landingKey,
  pageTypeOf,
  type FixedPage,
} from "./addresses.ts";

export const POLICY_PAGE_KEYS = FIXED_PAGE_KEYS.filter(
  (key) => pageTypeOf(key) === "policy",
) as readonly FixedPage[];

export const releasePage = (
  content: Pick<ReleaseContent, "pages">,
  key: string,
  language: PageLanguage,
): ReleasePage | null =>
  content.pages?.find((page) => page.key === key && page.language === language) ?? null;

/** The product and its page. Null: visitors get "page not found". */
export function productAt(content: ReleaseContent, slug: string): ReleaseProduct | null {
  const product = content.products.find((p) => p.slug === slug);
  const isShown =
    product?.status === "active" &&
    product.publishedVersionId !== undefined &&
    releasePage(content, landingKey(slug), "en") !== null;
  return isShown ? product : null;
}

/** Zero means that nobody has decided on a price. It is never shown as "free". */
export function priceOf(content: ReleaseContent, product: ReleaseProduct) {
  const version = content.productVersions.find((v) => v.id === product.publishedVersionId);
  return version && version.priceMinor > 0
    ? { priceMinor: version.priceMinor, currency: version.currency }
    : null;
}

export const OWNER_PARTS = [
  "policies",
  "notices",
  "contact",
  "prices",
  "categories",
  "no_pages",
] as const;
export type OwnerPart = (typeof OWNER_PARTS)[number];

/**
 * Parts that only the owner may change. The release that would become active is compared with the
 * one that is active, so publishing and going back follow the same rule.
 */
export function ownerPartsOf(
  before: ReleaseContent | null,
  after: ReleaseContent,
): readonly OwnerPart[] {
  const pagesOf = (content: ReleaseContent | null, wanted: (key: string) => boolean) =>
    (content?.pages ?? []).filter(({ key }) => wanted(key));
  const pricesOf = (content: ReleaseContent | null) =>
    Object.fromEntries(
      (content?.products ?? []).flatMap((product) => {
        const price = priceOf(content!, product);
        return price ? [[product.id, price]] : [];
      }),
    );
  const contactOf = (content: ReleaseContent | null) =>
    content ? resolveConfig(content).values["site.contact"] : null;
  /** Their names are texts for visitors, and nobody else has approved them. */
  const namesOf = (content: ReleaseContent | null) =>
    Object.fromEntries(
      (content?.categories ?? []).map(({ id, slug, labels }) => [id, { slug, labels }]),
    );
  const differs = (read: (content: ReleaseContent | null) => unknown) =>
    canonicalJson(read(before)) !== canonicalJson(read(after));
  const isPolicy = (key: string) => pageTypeOf(key) === "policy" && !isNoticeKey(key);

  const changed: Record<OwnerPart, boolean> = {
    policies: differs((c) => pagesOf(c, isPolicy)),
    notices: differs((c) => pagesOf(c, isNoticeKey)),
    contact: before !== null && differs(contactOf),
    prices: differs(pricesOf),
    categories: differs(namesOf),
    // Back to a release from before the pages: an empty website, no orders, no new accounts.
    no_pages: (before?.pages?.length ?? 0) > 0 && (after.pages?.length ?? 0) === 0,
  };
  return OWNER_PARTS.filter((part) => changed[part]);
}
