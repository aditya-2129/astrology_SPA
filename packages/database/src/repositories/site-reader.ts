/**
 * The published website for visitors, from a copy in memory. One small question a minute asks
 * whether another release is active. When the database is silent, the last good copy goes on for a
 * day. Drafts cannot be found here: a page is read only by the ID that the active release names.
 * See docs/phase-14/implementation-plan.md section 7.
 */
import {
  isNoticeKey,
  AppError,
  defaultClock,
  isAppError,
  noticeOf,
  releasePage,
  resolveConfig,
  shownNotice,
  type Clock,
  type NoticeKey,
  type PageLanguage,
  type ReleaseContent,
  type ShownNotice,
  type SitePage,
} from "@arthaveda/core";
import type { RowStore } from "../store/port.ts";
import { rowToFlag, rowToProduct } from "./configuration-live.ts";
import { deepFreeze } from "./configuration-reader.ts";
import { listAll, readHead } from "./configuration-rows.ts";
import { loadRelease } from "./configuration.ts";
import { readReleasedPage } from "./pages.ts";

export interface PublishedSite {
  readonly activation: number;
  readonly releaseNumber: number;
  /** Products that were paused or withdrawn since the release are already left out. */
  readonly content: ReleaseContent;
  readonly values: Readonly<Record<string, unknown>>;
  /** Whether orders for this product are switched on. The order form asks again, live. */
  mayOrder(productId: string, language: PageLanguage): boolean;
}

export interface SiteReaderOptions {
  readonly clock?: Clock;
  /** How long a copy is used before the database is asked for a newer release. */
  readonly headMs?: number;
  /** The same for paused products and closed orders. */
  readonly liveMs?: number;
  /** How long a visitor waits for the database while there is a copy to show. */
  readonly patienceMs?: number;
  readonly onProblem?: (code: string) => void;
}

const MINUTE = 60_000;
const LAST_GOOD_MS = 24 * 60 * MINUTE;
/** After a failure the database gets a rest, however many visitors come. */
const RETRY_MS = 10_000;
/** A question without an answer is asked again after this. */
const HUNG_MS = 30_000;
/** How long the very first visitor waits, when there is nothing else to show. */
const FIRST_WAIT_MS = 10_000;

/** What may have been closed since the release. It can only take something away. */
interface Restrictions {
  readonly openProducts: ReadonlySet<string>;
  readonly flags: ReleaseContent["flags"];
}
interface Copy {
  readonly site: PublishedSite;
  readonly checksum: string;
  readonly release: ReleaseContent;
  readonly restrictions: Restrictions;
  readonly goodAt: number;
  readonly liveAt: number;
}

const codeOf = (error: unknown) =>
  isAppError(error) ? (error.detailCode ?? error.code) : "unexpected";

function orderingAllowed(flags: ReleaseContent["flags"], productId: string, language: string) {
  const mine = flags.filter(
    (f) =>
      f.flagKey === "ordering.enabled" &&
      (f.scope === "global" ||
        (f.scope === "product" && f.scopeId === productId) ||
        (f.scope === "language" && f.scopeId === language)),
  );
  return mine.some((f) => f.scope === "global") && mine.every((f) => f.isEnabled);
}

function siteOf(
  activation: number,
  releaseNumber: number,
  release: ReleaseContent,
  { openProducts, flags }: Restrictions,
): PublishedSite {
  return {
    activation,
    releaseNumber,
    content: { ...release, products: release.products.filter((p) => openProducts.has(p.id)) },
    values: resolveConfig(release).values,
    mayOrder: (productId, language) =>
      openProducts.has(productId) &&
      orderingAllowed(release.flags, productId, language) &&
      orderingAllowed(flags, productId, language),
  };
}

async function restrictionsNow(store: RowStore): Promise<Restrictions> {
  const [flags, products] = await Promise.all([
    listAll(store, "feature_flags"),
    listAll(store, "products"),
  ]);
  const open = products.map(rowToProduct).filter((p) => p.status === "active");
  return { flags: flags.map(rowToFlag), openProducts: new Set(open.map((p) => p.id)) };
}

/** Rejects when the time is over. The work itself goes on. */
async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new AppError("unavailable", "No answer in time", "site_slow")),
      Math.max(0, ms),
    );
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** One for each server process. The store is passed in, because its key comes with a request. */
export function createSiteReader(options: SiteReaderOptions = {}) {
  const clock = options.clock ?? defaultClock;
  const { headMs = MINUTE, liveMs = 5 * MINUTE, patienceMs = 2_000 } = options;
  const report = (error: unknown) => options.onProblem?.(codeOf(error));

  let copy: Copy | null = null;
  let failure: { readonly at: number; readonly error: unknown } | null = null;
  let running: { readonly at: number; readonly work: Promise<Copy> } | null = null;
  /** By checksum. The words behind one never change, so a kept page is always the right one. */
  const pages = new Map<string, SitePage>();
  const pageWork = new Map<string, Promise<SitePage>>();
  const lastGood = new Map<string, { readonly page: SitePage; readonly at: number }>();
  const pageFailures = new Map<string, { readonly at: number; readonly error: unknown }>();

  async function load(store: RowStore, previous: Copy | null): Promise<Copy> {
    const goodAt = clock.nowMs();
    const head = await readHead(store);
    if (head?.releaseNumber == null) {
      throw new AppError("unavailable", "Nothing is published", "site_empty");
    }
    const { activation, releaseNumber, releaseChecksum: checksum } = head;
    const isSame = previous?.checksum === checksum;
    let release = previous?.release;
    if (!isSame || !release) {
      const loaded = await loadRelease(store, releaseNumber);
      if (loaded.checksum !== checksum) {
        throw new AppError("invalid", "Release checksum mismatch", "config_corrupt");
      }
      release = deepFreeze(loaded.content);
    }
    // Asked again with every change, so that a release never opens what was closed meanwhile.
    const isLiveFresh =
      previous !== null &&
      previous.site.activation === activation &&
      goodAt - previous.liveAt < liveMs;
    const restrictions = isLiveFresh ? previous.restrictions : await restrictionsNow(store);
    return {
      site: siteOf(activation, releaseNumber, release, restrictions),
      checksum: checksum!,
      release,
      restrictions,
      goodAt,
      liveAt: isLiveFresh ? previous.liveAt : goodAt,
    };
  }

  /** However many visitors come, one question is on its way. */
  function refresh(store: RowStore, now: number) {
    if (running && now - running.at < HUNG_MS) return running;
    const work = load(store, copy);
    const mine = { at: now, work };
    running = mine;
    work.then(
      (loaded) => {
        // An answer that comes after a newer question is not used any more.
        if (running !== mine) return;
        [copy, failure, running] = [loaded, null, null];
        prunePages(loaded.release);
      },
      (error: unknown) => {
        if (running !== mine) return;
        [failure, running] = [{ at: clock.nowMs(), error }, null];
        report(error);
      },
    );
    return mine;
  }

  async function site(store: RowStore): Promise<PublishedSite> {
    const now = clock.nowMs();
    if (copy && now - copy.goodAt < headMs) return copy.site;
    const held = copy && now - copy.goodAt < LAST_GOOD_MS ? copy.site : null;
    if (failure && now - failure.at < RETRY_MS) {
      if (held) return held;
      throw failure.error;
    }
    const { at, work } = refresh(store, now);
    try {
      return (await within(held ? patienceMs - (now - at) : FIRST_WAIT_MS, work)).site;
    } catch (error) {
      if (held) return held;
      throw error;
    }
  }

  function prunePages({ pages: released = [] }: ReleaseContent) {
    const wanted = new Set(released.map((page) => page.checksum));
    for (const checksum of pages.keys()) if (!wanted.has(checksum)) pages.delete(checksum);
    pageFailures.clear();
  }

  /**
   * Null: the release has no such page. If the published words cannot be read, the last good ones
   * of the same address stay for a while. Never for a notice: people agree to its words.
   */
  async function page(
    store: RowStore,
    site: PublishedSite,
    key: string,
    language: PageLanguage,
  ): Promise<SitePage | null> {
    const address = `${key}:${language}`;
    try {
      const asked = released(store, site, key, language);
      // With an old copy at hand nobody has to wait long.
      const hasCopy = lastGood.has(address) && !isNoticeKey(key);
      const found = await (hasCopy ? within(patienceMs, asked) : asked);
      if (found) lastGood.set(address, { page: found, at: clock.nowMs() });
      else lastGood.delete(address);
      return found;
    } catch (error) {
      const old = lastGood.get(address);
      if (!old || isNoticeKey(key) || clock.nowMs() - old.at >= LAST_GOOD_MS) throw error;
      return old.page;
    }
  }

  async function released(
    store: RowStore,
    { content }: PublishedSite,
    key: string,
    language: PageLanguage,
  ): Promise<SitePage | null> {
    const named = releasePage(content, key, language);
    if (!named) return null;
    const { checksum } = named;
    const kept = pages.get(checksum);
    if (kept) return kept;
    const failed = pageFailures.get(checksum);
    if (failed && clock.nowMs() - failed.at < RETRY_MS) throw failed.error;
    let work = pageWork.get(checksum);
    if (!work) {
      work = within(
        FIRST_WAIT_MS,
        readReleasedPage(store, named).then(({ definition }) => deepFreeze(definition)),
      );
      pageWork.set(checksum, work);
      work
        .then(
          (definition) => {
            pages.set(checksum, definition);
            pageFailures.delete(checksum);
          },
          (error: unknown) => {
            pageFailures.set(checksum, { at: clock.nowMs(), error });
            report(error);
          },
        )
        .finally(() => pageWork.delete(checksum));
    }
    return work;
  }

  return { site, page };
}
export type SiteReader = ReturnType<typeof createSiteReader>;

/**
 * The notice that is published now, read live and never from a copy: someone is about to agree to
 * it. Null: there is none, so there is nothing to agree to and no order.
 */
export async function releasedNotice(
  store: RowStore,
  content: Pick<ReleaseContent, "pages">,
  key: NoticeKey,
  language: PageLanguage,
): Promise<ShownNotice | null> {
  const named = releasePage(content, key, language);
  if (!named) return null;
  const { definition } = await readReleasedPage(store, named);
  return definition.kind === "notice"
    ? shownNotice(key, language, named.version, definition)
    : null;
}

/** The notice a page really showed. Null when it is not the published one any more. */
export function isReleasedNotice(
  content: Pick<ReleaseContent, "pages">,
  key: NoticeKey,
  name: string,
): PageLanguage | null {
  const asked = noticeOf(name);
  if (asked?.key !== key) return null;
  return releasePage(content, key, asked.language)?.version === asked.version
    ? asked.language
    : null;
}
