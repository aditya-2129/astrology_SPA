/**
 * A page as visitors would get it, with one version put in the place of the published one. It
 * goes through the same code as the public pages. Only a signed-in admin gets one.
 */
import {
  isNoticeKey,
  landingSlug,
  pageTypeOf,
  publicView,
  siteFrameView,
  type PageLanguage,
  type PublicTarget,
  type PublicView,
  type ReleaseContent,
  type SiteFrameView,
  type SiteSource,
} from "@arthaveda/core";
import {
  createCatalogueRepository,
  createPagesRepository,
  createSiteReader,
  readPageVersion,
  type PageVersion,
  type RowStore,
} from "@arthaveda/database";
import { resolveAdminRuntime } from "./environment.ts";
import { authorizePage } from "./pages.ts";
import { configStore, type AdminRuntime } from "./runtime.ts";

export interface SitePreview {
  readonly view: PublicView;
  readonly frame: SiteFrameView;
}

const ROW = /^[a-z0-9][a-z0-9-]{0,35}$/;

/** Null: not allowed, no such version, or nothing it could be shown in. */
export async function previewSitePage(
  headers: Headers,
  asked: { readonly key: string; readonly version: number; readonly language: PageLanguage },
  options: { readonly runtime?: AdminRuntime | null } = {},
): Promise<SitePreview | null> {
  const { key, version, language } = asked;
  const runtime =
    options.runtime !== undefined
      ? options.runtime
      : await resolveAdminRuntime(process.env, headers);
  const access = await authorizePage(headers, "config.read", { runtime });
  if (!runtime || access.status !== "ok") return null;
  if (!ROW.test(key) || pageTypeOf(key) === null || !Number.isSafeInteger(version)) return null;
  const store = configStore(runtime);
  const found = await readPageVersion(store, key, version);
  if (!found) return null;

  const reader = createSiteReader({ headMs: 0, liveMs: 0 });
  const live = await reader.site(store);
  const shown = new Map([[key, found]]);
  // A notice has no address of its own. It stands on the page about consent.
  const target: PublicTarget = isNoticeKey(key)
    ? "page:consent"
    : landingSlug(key)
      ? `report:${landingSlug(key)!}`
      : (`page:${key}` as PublicTarget);
  if (isNoticeKey(key) && !live.content.pages?.some((page) => page.key === "consent")) {
    const [consent] = await createPagesRepository({ store }).listVersions("consent");
    if (consent) shown.set("consent", consent);
  }
  const source: SiteSource = {
    isPreview: true,
    content: withPages(await withProduct(store, live.content, landingSlug(key)), shown),
    values: live.values,
    mayOrder: live.mayOrder,
    page: async (name, wanted) =>
      shown.get(name)?.[wanted].definition ?? reader.page(store, live, name, wanted),
  };
  const [view, frame] = await Promise.all([
    publicView(source, target, language),
    siteFrameView(source, language),
  ]);
  return view && { view, frame };
}

function withPages(
  content: ReleaseContent,
  shown: ReadonlyMap<string, PageVersion>,
): ReleaseContent {
  const added = [...shown.values()].flatMap(({ en, hi }) =>
    [en, hi].map(({ key, language, version, checksum }) => ({ key, language, version, checksum })),
  );
  const rest = (content.pages ?? []).filter((page) => !shown.has(page.key));
  return { ...content, pages: [...rest, ...added] };
}

/** A page is written before its product is published, and has to be seen all the same. */
async function withProduct(store: RowStore, content: ReleaseContent, slug: string | null) {
  if (slug === null || content.products.some((product) => product.slug === slug)) return content;
  const { products, versions } = await createCatalogueRepository({ store }).list();
  const product = products.find((p) => p.slug === slug);
  const version = versions.find((v) => v.productId === product?.id);
  if (!product || !version) return content;
  return {
    ...content,
    products: [
      ...content.products,
      {
        id: product.id,
        slug,
        kind: product.kind,
        status: "active" as const,
        publishedVersionId: version.id,
        sortOrder: product.sortOrder,
        ...(product.categoryId ? { categoryId: product.categoryId } : {}),
      },
    ],
    productVersions: [...content.productVersions, version],
  } as ReleaseContent;
}
