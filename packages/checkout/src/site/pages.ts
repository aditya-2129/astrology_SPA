/** The public pages as the website asks for them. */
import {
  addressOf,
  isForCustomers,
  listedTargets,
  publicView,
  siteFrameView,
  targetAt,
  type PageLanguage,
  type PublicView,
  type SiteFrameView,
  type SiteSource,
} from "@arthaveda/core";
import {
  isOpenForSearch,
  publicOrigin,
  resolveSiteRuntime,
  type SiteRuntime,
} from "./environment.ts";

type Environment = Readonly<Record<string, string | undefined>>;
interface Asked {
  readonly headers: Headers;
  readonly env?: Environment;
  /** For tests. Null: the website is switched off. */
  readonly runtime?: SiteRuntime | null;
}

async function sourceFor({
  headers,
  env = process.env,
  runtime: given,
}: Asked): Promise<(SiteSource & { readonly simulated: boolean }) | null> {
  const runtime = given === undefined ? await resolveSiteRuntime(env, headers) : given;
  if (!runtime) return null;
  const { store, reader, simulated } = runtime;
  const site = await reader.site(store);
  const takesOrders = (env.ARTHAVEDA_CHECKOUT || "off") !== "off";
  return {
    simulated,
    content: site.content,
    values: site.values,
    mayOrder: (productId, language) => takesOrders && site.mayOrder(productId, language),
    page: (key, language) => reader.page(store, site, key, language),
  };
}

/** Null: the website is switched off. An error: it could not be read, and there is no copy. */
export async function siteFrame(
  asked: Asked,
  language: PageLanguage,
): Promise<SiteFrameView | null> {
  const source = await sourceFor(asked);
  return source ? siteFrameView(source, language) : null;
}

export interface SitePageResult {
  readonly view: PublicView;
  /** Both locks are open. */
  readonly mayBeFound: boolean;
  readonly origin: string | null;
}
/** "off": no website yet. "missing": nothing stands at this address. */
export async function sitePage(
  asked: Asked,
  segments: readonly string[],
): Promise<SitePageResult | "off" | "missing"> {
  const { language, target } = targetAt(segments);
  const source = await sourceFor(asked);
  if (!source) return "off";
  // Asked before anything is read, so a made-up address costs nothing.
  const view = target ? await publicView(source, target, language) : null;
  if (!view) return "missing";
  const { headers, env = process.env } = asked;
  return {
    view,
    mayBeFound: view.kind !== "sample" && isForCustomers(source.content) && isOpenForSearch(env),
    origin: publicOrigin(env, headers),
  };
}

/** Each entry in both languages. Empty while one of the two locks is closed. */
export async function sitemapEntries(
  asked: Asked,
): Promise<readonly Readonly<Record<PageLanguage, string>>[]> {
  const { headers, env = process.env } = asked;
  const origin = publicOrigin(env, headers);
  if (!origin || !isOpenForSearch(env)) return [];
  const source = await sourceFor(asked);
  if (!source || !isForCustomers(source.content)) return [];
  return listedTargets(source.content).map((target) => ({
    en: `${origin}${addressOf(target, "en")}`,
    hi: `${origin}${addressOf(target, "hi")}`,
  }));
}
