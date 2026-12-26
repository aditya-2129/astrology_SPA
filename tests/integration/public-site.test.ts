/** What a visitor gets at every public address, from the real draft texts and a made-up store. */
import { addressOf, targetAt, type PageLanguage } from "@arthaveda/core";
import { createSiteReader, scopedStore } from "@arthaveda/database";
import { describe, expect, it } from "vitest";
import {
  goTo,
  isOpenForSearch,
  publicOrigin,
  readSiteSettings,
  siteFrame,
  sitePage,
  sitemapEntries,
} from "../../packages/checkout/src/site/index.ts";
import { publish } from "./config-fixture.ts";
import { approvedNotice } from "./notices-fixture.ts";
import { siteFixture, wordsFor } from "./site-fixture.ts";

const headers = new Headers();
const OPEN = {
  ARTHAVEDA_SITE: "appwrite",
  ARTHAVEDA_SITE_ORIGIN: "https://example.test",
  ARTHAVEDA_SITE_SEARCH: "open",
  ARTHAVEDA_CHECKOUT: "simulated",
};

async function world(options: { price?: number; empty?: boolean } = {}) {
  const f = await siteFixture();
  const item = options.empty ? null : await f.wholeSite();
  if (item && options.price) {
    const { id: versionId } = await item.addVersion(options.price);
    await publish(f.repo, { products: [{ id: item.id, versionId }] });
  }
  const reads: string[] = [];
  const inner = scopedStore(f.store, "site_reader");
  const store = {
    get: (...a: Parameters<typeof inner.get>) => (reads.push(a[0]), inner.get(...a)),
    list: (...a: Parameters<typeof inner.list>) => (reads.push(a[0]), inner.list(...a)),
    commit: inner.commit,
  } as typeof inner;
  const runtime = {
    simulated: true,
    store,
    reader: createSiteReader({ headMs: 0, liveMs: 0 }),
  };
  const asked = { headers, env: OPEN, runtime };
  const at = (path: string) => sitePage(asked, path.split("/").filter(Boolean));
  const view = async (path: string) => {
    const result = await at(path);
    if (typeof result === "string") throw new Error(`${path}: ${result}`);
    return result.view;
  };
  return { ...f, item, reads, runtime, asked, at, view };
}

const PATHS = [
  "/",
  "/reports",
  "/reports/dhan-yog",
  "/reports/dhan-yog/sample",
  "/questions",
  "/contact",
  "/delivery",
  "/how-reports-are-made",
  "/privacy",
  "/consent",
  "/refunds",
  "/terms",
];

describe("the public pages", () => {
  it("exist in both languages and lead to each other", async () => {
    const w = await world();
    for (const path of PATHS) {
      const en = await w.view(path);
      expect(en.addresses.en).toBe(path);
      const hi = await w.view(en.addresses.hi);
      expect([hi.language, hi.addresses]).toEqual(["hi", en.addresses]);
      expect(JSON.stringify(hi)).toMatch(/\p{Script=Devanagari}/u);
    }
  });

  it("every link of every page and of the frame leads somewhere", async () => {
    const w = await world();
    const links = new Set<string>();
    const collect = (value: unknown, language: PageLanguage): void => {
      if (typeof value !== "object" || value === null) return;
      for (const [key, inner] of Object.entries(value)) {
        if (key === "to") links.add(addressOf(inner as "account", language));
        else if (/^(href|sampleHref)$/.test(key)) links.add(String(inner));
        else collect(inner, language);
      }
    };
    for (const language of ["en", "hi"] as const) {
      collect(await siteFrame(w.asked, language), language);
      for (const path of PATHS) {
        collect(await w.view(language === "hi" ? `/hi${path}` : path), language);
      }
    }
    expect(links.size).toBeGreaterThan(20);
    for (const link of links) {
      if (link.startsWith("/go/")) expect(goTo(link.split("/").slice(2)), link).not.toBeNull();
      else expect(typeof (await w.at(link)), link).toBe("object");
    }
  });

  it("answer 'missing' for everything else, and a made-up address reads no page", async () => {
    const w = await world();
    await w.at("/");
    for (const path of [
      "/nope",
      "/reports/other",
      "/reports/dhan-yog/sample/more",
      "/reports/dhan-yog/pdf",
      "/reports/Dhan-Yog",
      "/reports/..",
      "/topics/none",
      "/order-notice",
      "/account-notice",
      "/report-dhan-yog",
      "/hi/hi",
      "/en",
      `/reports/${"a".repeat(300)}`,
    ]) {
      w.reads.length = 0;
      expect(await w.at(path), path).toBe("missing");
      expect(w.reads, path).not.toContain("page_content");
    }
  });

  it("never show a draft, a text that waits, or an approved one outside the release", async () => {
    const w = await world();
    const words = wordsFor("home");
    words.en.heading = "Secret draft";
    await w.page("home", words, false);
    await w.page("home", words, true);
    expect(JSON.stringify(await w.view("/"))).not.toContain("Secret draft");
  });

  it("have no page for a paused or a retired product, in any place", async () => {
    const w = await world();
    expect(JSON.stringify(await w.view("/"))).toContain('"report:dhan-yog"');
    const row = (await w.store.get("products", w.item!.id))!;
    await w.store.commit([
      { kind: "update", table: "products", rowId: row.$id, data: { status: "paused" } },
    ]);
    expect(await w.at("/reports/dhan-yog")).toBe("missing");
    expect(await w.at("/hi/reports/dhan-yog/sample")).toBe("missing");
    expect((await siteFrame(w.asked, "en"))!.reports).toEqual([]);
    expect(await w.view("/reports")).toMatchObject({ groups: [] });
    // Nothing leads to it either, whatever the page itself says.
    expect(JSON.stringify(await w.view("/"))).not.toMatch(/"(report|sample|order):/);
  });

  it("without a release there is an error and never an empty page", async () => {
    const w = await world({ empty: true });
    // A release from before the pages: nothing stands anywhere, also not at the start.
    expect(await w.at("/")).toBe("missing");
    const broken = { ...w.runtime, store: { ...w.runtime.store, get: fail, list: fail } };
    await expect(
      sitePage({ ...w.asked, runtime: { ...broken, reader: createSiteReader({}) } }, []),
    ).rejects.toThrow();
  });
});
const fail = () => Promise.reject(new Error("refused"));

describe("price and order", () => {
  const offerOf = async (w: Awaited<ReturnType<typeof world>>, env = OPEN) => {
    const result = await sitePage({ ...w.asked, env }, ["reports", "dhan-yog"]);
    if (typeof result === "string" || result.view.kind !== "page") throw new Error("no page");
    return result.view.offer!;
  };
  it("without a price there is no way to order", async () => {
    expect(await offerOf(await world())).toMatchObject({ priceMinor: null, orderHref: null });
  });
  it("with a price there is one, unless orders are switched off", async () => {
    const w = await world({ price: 29_900 });
    expect(await offerOf(w)).toMatchObject({
      priceMinor: 29_900,
      orderHref: "/go/en/order/dhan-yog",
    });
    expect((await offerOf(w, { ...OPEN, ARTHAVEDA_CHECKOUT: "off" })).orderHref).toBeNull();
    const flag = [...Object.values(w.store.snapshot().tables.feature_flags!)].find((row) =>
      JSON.stringify(row).includes("ordering.enabled"),
    )!;
    await w.store.commit([
      { kind: "update", table: "feature_flags", rowId: flag.$id, data: { isEnabled: false } },
    ]);
    expect((await offerOf(w)).orderHref).toBeNull();
  });
});

describe("the page about consent", () => {
  it("shows the notices in force, with their names", async () => {
    const w = await world();
    const words = wordsFor("order-notice");
    words.en.title = "A new text";
    await publish(w.repo, { pages: [await approvedNotice(w.store, "order-notice", words)] });
    const view = await w.view("/consent");
    if (view.kind !== "page") throw new Error("no page");
    expect(view.notices.map(({ version, title }) => [version, title])).toEqual([
      ["order-notice.v2", "A new text"],
      ["account-notice.v1", expect.any(String)],
    ]);
  });
});

describe("the two locks before search engines", () => {
  it("both have to be open, for a page and for the list of pages", async () => {
    const w = await world();
    const live = {
      ...w.runtime,
      reader: {
        ...w.runtime.reader,
        site: async (store: typeof w.runtime.store) => {
          const site = await w.runtime.reader.site(store);
          return { ...site, content: { ...site.content, mark: "live" as "test" } };
        },
      },
    };
    const closed = { ...OPEN, ARTHAVEDA_SITE_SEARCH: "" };
    for (const [runtime, env, expected] of [
      [w.runtime, closed, false],
      [w.runtime, OPEN, false],
      [live, closed, false],
      [live, OPEN, true],
    ] as const) {
      const asked = { headers, env, runtime };
      const page = await sitePage(asked, []);
      const sample = await sitePage(asked, ["reports", "dhan-yog", "sample"]);
      if (typeof page === "string" || typeof sample === "string") throw new Error("no page");
      expect(page.mayBeFound).toBe(expected);
      expect(sample.mayBeFound).toBe(false);
      const entries = await sitemapEntries(asked);
      expect(entries.length > 0).toBe(expected);
      if (!expected) continue;
      const all = entries.flatMap(({ en, hi }) => [en, hi]);
      expect(all).toContain("https://example.test/");
      expect(all).toContain("https://example.test/hi/reports/dhan-yog");
      expect(all.filter((url) => /sample|order|account|sign-in|admin|notice/.test(url))).toEqual(
        [],
      );
      for (const url of all) {
        const { target } = targetAt(new URL(url).pathname.split("/").filter(Boolean));
        expect(target, url).not.toBeNull();
      }
    }
  });
  it("stay shut without a proper public address", () => {
    for (const origin of ["", "http://example.test", "https://example.test/", "nonsense"]) {
      expect(isOpenForSearch({ ...OPEN, ARTHAVEDA_SITE_ORIGIN: origin }), origin).toBe(false);
    }
    expect(isOpenForSearch({ ...OPEN, ARTHAVEDA_SITE: "simulated" })).toBe(false);
    expect(publicOrigin({ ...OPEN, ARTHAVEDA_SITE_ORIGIN: "" }, headers)).toBeNull();
  });
});

describe("the settings of the website", () => {
  it("are off by default, and off with a note when something is missing", () => {
    expect(readSiteSettings({}, headers)).toEqual({ mode: "off", code: null });
    const code = (env: Record<string, string>, given = headers) => {
      const settings = readSiteSettings(env, given);
      return settings.mode === "off" ? settings.code : settings.mode;
    };
    const base = { ARTHAVEDA_SITE: "appwrite" };
    const place = {
      ...base,
      APPWRITE_SITE_API_ENDPOINT: "https://example.test/v1",
      APPWRITE_SITE_PROJECT_ID: "p",
    };
    expect(code({ ARTHAVEDA_SITE: "other" })).toBe("site_mode_unknown");
    expect(code(base)).toBe("site_endpoint");
    expect(code({ ...base, APPWRITE_SITE_API_ENDPOINT: "http://a.test" })).toBe("site_endpoint");
    expect(code({ ...base, APPWRITE_SITE_API_ENDPOINT: "https://a.test" })).toBe("site_project");
    expect(code(place)).toBe("site_key");
    expect(code(place, new Headers({ "x-appwrite-key": "k" }))).toBe("appwrite");
  });
});

describe("the step that sets the language", () => {
  it("leads to fixed places inside the website only", () => {
    const to = (path: string) => goTo(path.split("/"))?.headers.get("location") ?? null;
    expect(to("hi/order/dhan-yog")).toBe("/order/dhan-yog");
    expect(to("en/account")).toBe("/account");
    expect(to("hi/sign-in")).toBe("/sign-in");
    for (const path of [
      "",
      "hi",
      "fr/account",
      "hi/admin",
      "hi/order",
      "hi/order/",
      "hi/order//evil.test",
      "hi/order/https:%2F%2Fevil.test",
      "hi/order/\\evil.test",
      "hi/order/a/b",
      "hi/account/x",
      "hi//evil.test",
    ]) {
      expect(to(path), path).toBeNull();
    }
    const cookie = goTo(["hi", "account"])!.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^av_lang=hi; /);
    expect(cookie).toContain("SameSite=Lax");
  });
});
