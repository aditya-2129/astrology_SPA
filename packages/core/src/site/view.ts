/**
 * What stands on one public page, from the published release or from a draft that an admin looks
 * at. Both go through here, so a preview shows what visitors will get. Null: there is no such page.
 */
import type { ReleaseContent, ReleaseMark, ReleaseProduct } from "../config/release.ts";
import type { SiteColour, StartLook } from "../config/registry.ts";
import type { PageLanguage } from "../page-language.ts";
import {
  FIXED_PAGE_KEYS,
  NOTICE_KEYS,
  addressOf,
  landingKey,
  linkParts,
  type FixedPage,
  type LinkTarget,
  type PublicTarget,
} from "./addresses.ts";
import type { SiteContact } from "./contact.ts";
import { shownNotice, type ShownNotice } from "./notices.ts";
import type { PageDefinition, SitePage } from "./pages.ts";
import { PICTURES, type ReportSample } from "./pictures.ts";
import { priceOf, productAt, releasePage } from "./release.ts";

export interface SiteSource {
  readonly content: ReleaseContent;
  readonly values: Readonly<Record<string, unknown>>;
  /** Whether orders are taken at all, and for this product and language. */
  mayOrder(productId: string, language: PageLanguage): boolean;
  /** Shows links also to what is not on the website yet. */
  readonly isPreview?: boolean;
  /** Null: not published. A page that cannot be read is an error, never half a page. */
  page(key: string, language: PageLanguage): Promise<SitePage | null>;
}

export interface SiteOffer {
  readonly name: string;
  /** In paise. Null: nobody has decided on a price. */
  readonly priceMinor: number | null;
  /** Null: it cannot be ordered now. */
  readonly orderHref: string | null;
  readonly sampleHref: string;
}
export interface ReportCard {
  readonly slug: string;
  readonly name: string;
  readonly text: string;
  readonly facts: readonly string[];
  readonly priceMinor: number | null;
  readonly canOrder: boolean;
  readonly href: string;
}
export interface ReportGroup {
  /** Null: there are not enough categories to name them. */
  readonly topic: { readonly name: string; readonly href: string } | null;
  readonly cards: readonly ReportCard[];
}

export interface SiteFrameView {
  readonly language: PageLanguage;
  readonly isTest: boolean;
  readonly banner: string;
  readonly colour: SiteColour;
  readonly start: StartLook;
  /** Every published page that exists once, in a fixed order. */
  readonly pages: readonly { readonly key: FixedPage; readonly href: string }[];
  readonly reports: readonly {
    readonly name: string;
    readonly href: string;
    readonly sampleHref: string;
  }[];
  readonly topics: readonly { readonly name: string; readonly href: string }[];
}

interface ViewBase {
  readonly language: PageLanguage;
  readonly target: PublicTarget;
  /** Of this page, and of the same page in the other language. */
  readonly addresses: Readonly<Record<PageLanguage, string>>;
}
export type PublicView = ViewBase &
  (
    | {
        readonly kind: "page";
        readonly page: PageDefinition;
        /** Only on a page about a report. */
        readonly offer: SiteOffer | null;
        readonly groups: readonly ReportGroup[];
        readonly contact: SiteContact;
        readonly notices: readonly ShownNotice[];
      }
    | {
        readonly kind: "sample";
        readonly sample: ReportSample;
        readonly name: string;
        readonly href: string;
        readonly offer: SiteOffer;
      }
    | { readonly kind: "topic"; readonly name: string; readonly cards: readonly ReportCard[] }
  );

/** The first lock before search engines. The second one is a setting of the server. */
export const isForCustomers = ({ mark }: { readonly mark?: ReleaseMark | string }): boolean =>
  mark !== undefined && mark !== "test";

const shownProducts = (content: ReleaseContent): readonly ReleaseProduct[] =>
  content.products
    .filter((product) => productAt(content, product.slug ?? "") === product)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.slug! < b.slug! ? -1 : 1));

/** While a product is paused, nothing leads to it. */
function withoutClosedLinks(source: SiteSource, page: PageDefinition): PageDefinition {
  if (source.isPreview) return page;
  const products = shownProducts(source.content);
  const isOpen = ({ to }: { readonly to: LinkTarget }) => {
    const [kind, name] = linkParts(to);
    if (kind === "topic") {
      const topic = source.content.categories?.find(({ slug }) => slug === name);
      return products.some(({ categoryId }) => topic !== undefined && categoryId === topic.id);
    }
    return !["report", "sample", "order"].includes(kind) || products.some((p) => p.slug === name);
  };
  return {
    ...page,
    links: page.links.filter(isOpen),
    sections: page.sections.map((section) =>
      "links" in section ? { ...section, links: section.links.filter(isOpen) } : section,
    ),
  };
}

async function landing(source: SiteSource, product: ReleaseProduct, language: PageLanguage) {
  const page = await source.page(landingKey(product.slug!), language);
  return page?.kind === "page" && page.report ? { ...page, report: page.report } : null;
}

async function cardOf(
  source: SiteSource,
  product: ReleaseProduct,
  language: PageLanguage,
): Promise<ReportCard[]> {
  const page = await landing(source, product, language);
  if (!page) return [];
  const { priceMinor, orderHref } = offerOf(source, product, page.heading, language);
  return [
    {
      slug: product.slug!,
      name: page.heading,
      text: page.report.card,
      facts: page.report.facts,
      priceMinor,
      canOrder: orderHref !== null,
      href: addressOf(`report:${product.slug!}`, language),
    },
  ];
}
const cardsOf = async (
  source: SiteSource,
  products: readonly ReleaseProduct[],
  language: PageLanguage,
) => (await Promise.all(products.map((product) => cardOf(source, product, language)))).flat();

/** A menu of one category helps nobody, so they appear from two on. */
function topicsOf(content: ReleaseContent) {
  const products = shownProducts(content);
  const used = [...(content.categories ?? [])]
    .filter(({ id }) => products.some((product) => product.categoryId === id))
    .sort((a, b) => a.sortOrder - b.sortOrder || (a.slug < b.slug ? -1 : 1));
  return used.length > 1 ? used : [];
}

async function groupsOf(source: SiteSource, language: PageLanguage): Promise<ReportGroup[]> {
  const products = shownProducts(source.content);
  const topics = topicsOf(source.content);
  const groups = await Promise.all(
    topics.map(async ({ id, slug, labels }) => ({
      topic: { name: labels[language], href: addressOf(`topic:${slug}`, language) },
      cards: await cardsOf(
        source,
        products.filter((product) => product.categoryId === id),
        language,
      ),
    })),
  );
  const rest = await cardsOf(
    source,
    products.filter((product) => !topics.some(({ id }) => id === product.categoryId)),
    language,
  );
  return [...groups, { topic: null, cards: rest }].filter(({ cards }) => cards.length > 0);
}

function offerOf(
  { content, mayOrder }: SiteSource,
  product: ReleaseProduct,
  name: string,
  language: PageLanguage,
): SiteOffer {
  const priceMinor = priceOf(content, product)?.priceMinor ?? null;
  const hasNotice = releasePage(content, "order-notice", language) !== null;
  const canOrder = priceMinor !== null && hasNotice && mayOrder(product.id, language);
  return {
    name,
    priceMinor,
    orderHref: canOrder ? addressOf(`order:${product.slug!}`, language) : null,
    sampleHref: addressOf(`sample:${product.slug!}`, language),
  };
}

export async function publicView(
  source: SiteSource,
  target: PublicTarget,
  language: PageLanguage,
): Promise<PublicView | null> {
  const { content, values } = source;
  const base: ViewBase = {
    language,
    target,
    addresses: { en: addressOf(target, "en"), hi: addressOf(target, "hi") },
  };
  const [kind, name] = linkParts(target);

  if (kind === "topic") {
    const topic = content.categories?.find((category) => category.slug === name);
    const products = shownProducts(content).filter((p) => topic && p.categoryId === topic.id);
    if (!topic || products.length === 0) return null;
    const cards = await cardsOf(source, products, language);
    return { ...base, kind: "topic", name: topic.labels[language], cards };
  }

  const product = kind === "page" ? null : productAt(content, name);
  if (kind !== "page" && !product) return null;
  const page = product
    ? await landing(source, product, language)
    : await source.page(name, language);
  if (page?.kind !== "page") return null;

  if (kind === "sample") {
    return {
      ...base,
      kind: "sample",
      sample: PICTURES[page.report!.cover].sample,
      name: page.heading,
      href: addressOf(`report:${name}`, language),
      offer: offerOf(source, product!, page.heading, language),
    };
  }
  const has = (type: string) => page.sections.some((section) => section.type === type);
  return {
    ...base,
    kind: "page",
    page: withoutClosedLinks(source, page),
    offer: product ? offerOf(source, product, page.heading, language) : null,
    groups: has("reports") ? await groupsOf(source, language) : [],
    contact: values["site.contact"] as SiteContact,
    notices: has("notices") ? await noticesOf(source, language) : [],
  };
}

async function noticesOf(source: SiteSource, language: PageLanguage): Promise<ShownNotice[]> {
  const found = await Promise.all(
    NOTICE_KEYS.map(async (key) => {
      const page = await source.page(key, language);
      const version = releasePage(source.content, key, language)?.version ?? 0;
      return page?.kind === "notice" ? [shownNotice(key, language, version, page)] : [];
    }),
  );
  return found.flat();
}

/** Around every page. A report whose page cannot be read is left out here, and not the frame. */
export async function siteFrameView(
  source: SiteSource,
  language: PageLanguage,
): Promise<SiteFrameView> {
  const { content, values } = source;
  const products = shownProducts(content);
  const pages = await Promise.allSettled(products.map((p) => landing(source, p, language)));
  return {
    language,
    isTest: !isForCustomers(content),
    banner: (values["site.banner"] as Record<PageLanguage, string>)[language],
    colour: values["look.colour"] as SiteColour,
    start: values["look.start"] as StartLook,
    pages: FIXED_PAGE_KEYS.filter((key) => releasePage(content, key, language)).map((key) => ({
      key,
      href: addressOf(`page:${key}`, language),
    })),
    reports: products.flatMap(({ slug }, at) => {
      const page = pages[at]!;
      return page.status === "fulfilled" && page.value
        ? [
            {
              name: page.value.heading,
              href: addressOf(`report:${slug!}`, language),
              sampleHref: addressOf(`sample:${slug!}`, language),
            },
          ]
        : [];
    }),
    topics: topicsOf(content).map(({ slug, labels }) => ({
      name: labels[language],
      href: addressOf(`topic:${slug}`, language),
    })),
  };
}

/** For search engines: every page of the release. The made-up sample is not a search result. */
export function listedTargets(content: ReleaseContent): readonly PublicTarget[] {
  return [
    ...FIXED_PAGE_KEYS.filter((key) => releasePage(content, key, "en")).map(
      (key) => `page:${key}` as const,
    ),
    ...shownProducts(content).map(({ slug }) => `report:${slug!}` as const),
    ...topicsOf(content).map(({ slug }) => `topic:${slug}` as const),
  ];
}
