import { describe, expect, it } from "vitest";
import { AppError, pageRowId, resolveConfig } from "@arthaveda/core";
import {
  SYNTHETIC_PRODUCT_ID,
  createSiteReader,
  readReleasedPage,
  scopedStore,
  type ReleaseChange,
  type RowStore,
} from "@arthaveda/database";
import { restoreConfiguration } from "../../infrastructure/appwrite/src/check-config.ts";
import { actorId, nextKey, publish } from "./config-fixture.ts";
import { PAGE_KEYS, siteFixture, wordsFor } from "./site-fixture.ts";

type Site = Awaited<ReturnType<typeof siteFixture>>;
const forSale = async (f: Site, id: string) =>
  (await f.reader.current()).content.products.find((p) => p.id === id)?.publishedVersionId;
const problems = async (f: Site, change: ReleaseChange) =>
  (await f.repo.preview(change)).findings.map(({ level, problem, where }) =>
    [level, problem, where].join(" "),
  );

describe("going back to an older release", () => {
  it("keeps the older version for sale when only a setting is published afterwards", async () => {
    const f = await siteFixture();
    const item = await f.product(10_000);
    await publish(f.repo, { products: [{ id: item.id, versionId: item.versionId }] });
    const second = await item.addVersion(20_000);
    await publish(f.repo, { products: [{ id: item.id, versionId: second.id }] });
    expect(await forSale(f, item.id)).toBe(second.id);

    await f.goBack(2);
    expect(await forSale(f, item.id)).toBe(item.versionId);
    const row = await f.store.get("products", item.id);
    expect(row!.publishedVersionId).toBe(item.versionId);

    const draft = await f.repo.createDraft({
      scope: "global",
      scopeId: "*",
      key: "site.notice",
      value: "hello",
      isPublic: true,
      actorId,
    });
    await f.repo.submitForReview({ id: draft.id, expectedRev: draft.rev, actorId });
    await publish(f.repo, { include: [draft.id] });
    expect(await forSale(f, item.id)).toBe(item.versionId);
  });

  it("never ends a pause", async () => {
    const f = await siteFixture();
    const { id } = await f.wholeSite();
    const { rev } = (await f.catalogue.list()).products.find((p) => p.id === id)!;
    await f.catalogue.setProductStatus({ id, expectedRev: rev, status: "paused" });
    await f.goBack(2);
    expect((await f.store.get("products", id))!.status).toBe("paused");
  });

  it("brings the pages of that release back, and an empty website only through the owner", async () => {
    const f = await siteFixture();
    await f.wholeSite();
    const words = wordsFor("home");
    words.en.heading = "Another heading";
    await publish(f.repo, { pages: [await f.page("home", words)] });
    const homeVersion = async () =>
      (await f.reader.current()).content.pages!.find((p) => p.key === "home")?.version;
    expect(await homeVersion()).toBe(2);
    await f.goBack(2, { ordinaryOnly: true });
    expect(await homeVersion()).toBe(1);

    const { ownerParts } = await f.repo.previewRollback(1);
    expect(ownerParts).toContain("no_pages");
    await expect(f.goBack(1, { ordinaryOnly: true })).rejects.toMatchObject({
      code: "forbidden",
      detailCode: "owner_only",
    });
    await expect(f.goBack(1)).rejects.toMatchObject({ detailCode: "no_pages" });
    await f.goBack(1, { acceptNoPages: true });
    expect(await homeVersion()).toBeUndefined();
  });
});

describe("going back from a damaged release", () => {
  it("still asks before the website is empty", async () => {
    const f = await siteFixture();
    await f.wholeSite();
    const damaged = f.store.snapshot();
    const settings = damaged.tables.settings!;
    const [id, part] = Object.entries(settings)
      .filter(([, row]) => String(row.settingKey).startsWith("config.release"))
      .sort(([, a], [, b]) => Number(b.version) - Number(a.version))[0]!;
    settings[id] = { ...part, valueJson: String(part.valueJson).replace(/[a-z]/, "x") } as never;
    f.store.loadSnapshot(damaged);
    expect((await f.repo.previewRollback(1)).ownerParts).toContain("no_pages");
    await expect(f.goBack(1)).rejects.toMatchObject({ detailCode: "no_pages" });
    await f.goBack(1, { acceptNoPages: true });
  });
});

describe("the operator's way back", () => {
  it("empties a website only when its release is damaged, and not when a read fails", async () => {
    const f = await siteFixture();
    await f.wholeSite();
    for (let failing = 1; failing <= 6; failing++) {
      let reads = 0;
      const store: RowStore = {
        list: (table, query) => f.store.list(table, query),
        commit: (operations) => f.store.commit(operations),
        get: async (table, id) => {
          if (table === "settings" && ++reads === failing) {
            throw new AppError("unavailable", "Made-up lost connection");
          }
          return f.store.get(table, id);
        },
      };
      expect((await restoreConfiguration(store, 1)).release).toBe("failed");
    }
    expect((await f.reader.current()).content.pages).toHaveLength(PAGE_KEYS.length * 2);
  });
});

describe("publishing pages and products", () => {
  it("checks the name of a category and the line at the top like every other text", async () => {
    const f = await siteFixture();
    const category = await f.catalogue.createCategory({
      slug: "money",
      labels: { en: "Guaranteed wealth", hi: "धन" },
      sortOrder: 1,
    });
    const draft = await f.repo.createDraft({
      scope: "global",
      scopeId: "*",
      key: "site.banner",
      value: { en: "Today: guaranteed wealth", hi: "नमस्ते" },
      isPublic: true,
      actorId,
    });
    await f.repo.submitForReview({ id: draft.id, expectedRev: draft.rev, actorId });
    const change = { categories: [category.id], include: [draft.id] };
    const found = await problems(f, change);
    expect(found).toContain("stop claim money");
    expect(found).toContain("stop claim site.banner");
    expect((await f.repo.preview(change)).ownerParts).toEqual(["categories"]);
  });

  it("does not stop a real address that sounds like praise", async () => {
    const f = await siteFixture();
    const { content } = await f.reader.current();
    const contact = resolveConfig(content).values["site.contact"] as object;
    const draft = await f.repo.createDraft({
      scope: "global",
      scopeId: "*",
      key: "site.contact",
      value: { ...contact, address: "Flat No. 1, Made-up Road, Pune" },
      isPublic: true,
      actorId,
    });
    await f.repo.submitForReview({ id: draft.id, expectedRev: draft.rev, actorId });
    const change = { include: [draft.id] };
    expect(await problems(f, change)).toContain("note claim contact");
    await publish(f.repo, change);
  });

  it("lets a corrected policy out while a product is paused", async () => {
    const f = await siteFixture();
    const { id } = await f.wholeSite();
    const { rev } = (await f.catalogue.list()).products.find((p) => p.id === id)!;
    await f.catalogue.setProductStatus({ id, expectedRev: rev, status: "paused" });
    const change = { pages: [await f.page("privacy")] };
    const found = await problems(f, change);
    expect(found.filter((text) => text.startsWith("stop"))).toEqual([]);
    await publish(f.repo, change);
    // The pause goes on, and ends without another release.
    const visitors = scopedStore(f.store, "site_reader");
    const isOpen = async () => {
      const site = await createSiteReader().site(visitors);
      return site.content.products.some((p) => p.id === id);
    };
    expect(await isOpen()).toBe(false);
    const paused = (await f.catalogue.list()).products.find((p) => p.id === id)!;
    expect(paused.status).toBe("paused");
    await f.catalogue.setProductStatus({ id, expectedRev: paused.rev, status: "active" });
    expect(await isOpen()).toBe(true);
  });

  it("publishes the whole draft website for testing, and says what customers still need", async () => {
    const f = await siteFixture();
    await f.wholeSite();
    const { content } = await f.reader.current();
    expect(content).toMatchObject({ schema: 2, mark: "test" });
    expect(content.pages).toHaveLength(PAGE_KEYS.length * 2);
    const found = await f.repo.preview({});
    expect(found.ownerParts).toEqual([]);
    expect(found.findings.filter(({ level }) => level === "stop")).toEqual([]);
    const open = new Set(found.findings.map(({ problem }) => problem));
    expect(open).toContain("price_missing");
    expect(open).toContain("contact_missing");
    expect(open).toContain("gap");
  });

  it("refuses a draft, a broken link, a missing product and a version of another one", async () => {
    const f = await siteFixture();
    await f.pages.createDraft({ key: "home", words: wordsFor("home"), actorId });
    const draft = { pages: [{ key: "home", version: 1 }] };
    await expect(f.repo.preview(draft)).rejects.toMatchObject({ code: "invalid_transition" });

    const landing = await f.page("report-dhan-yog");
    const found = await problems(f, { pages: [landing] });
    expect(found).toContain("stop product_missing report-dhan-yog");
    expect(found).toContain("stop link_broken report-dhan-yog");
    await expect(publish(f.repo, { pages: [landing] })).rejects.toMatchObject({
      detailCode: "site_problems",
    });
    const item = await f.product();
    const foreign = { products: [{ id: SYNTHETIC_PRODUCT_ID, versionId: item.versionId }] };
    await expect(f.repo.preview(foreign)).rejects.toMatchObject({ code: "invalid" });
    expect((await f.reader.current()).content.pages).toEqual([]);
  });

  it("leaves policies, notices, prices and pages without approval to the owner", async () => {
    const f = await siteFixture();
    const item = await f.wholeSite();
    const asHelper = async (change: ReleaseChange) => {
      const preview = await f.repo.preview(change);
      return f.repo.publish({
        ...change,
        expectedActivation: preview.expectedActivation,
        approvedChecksum: preview.checksum,
        idempotencyKey: nextKey("helper"),
        actorId,
        ordinaryOnly: true,
      });
    };
    const ownerOnly = { code: "forbidden", detailCode: "owner_only" };
    for (const key of ["privacy", "order-notice"]) {
      await expect(asHelper({ pages: [await f.page(key)] })).rejects.toMatchObject(ownerOnly);
    }
    const priced = await item.addVersion(29_900);
    const price = { products: [{ id: item.id, versionId: priced.id }] };
    await expect(asHelper(price)).rejects.toMatchObject(ownerOnly);
    const waiting = await f.page("home", wordsFor("home"), false);
    await expect(asHelper({ pages: [waiting] })).rejects.toMatchObject(ownerOnly);
    await expect(asHelper({ pages: [await f.page("home")] })).resolves.toMatchObject({
      activation: 3,
    });
  });

  it("never publishes without a notice that is in use", async () => {
    const f = await siteFixture();
    await f.wholeSite();
    expect(await problems(f, { removePages: ["order-notice"] })).toContain(
      "stop notice_removed order-notice",
    );
  });

  it("notices a page that was changed behind its back", async () => {
    const f = await siteFixture();
    await f.wholeSite();
    const rowId = pageRowId("home", "hi", 1);
    const row = (await f.store.get("page_content", rowId))!;
    const definitionJson = String(row.definitionJson).replace("कुंडली", "राशि");
    expect(definitionJson).not.toBe(row.definitionJson);
    await f.store.commit([
      { kind: "update", table: "page_content", rowId, data: { definitionJson } },
    ]);
    const page = (await f.reader.current()).content.pages!.find(
      (p) => p.key === "home" && p.language === "hi",
    )!;
    const visitor = scopedStore(f.store, "site_reader");
    await expect(readReleasedPage(visitor, page)).rejects.toMatchObject({
      detailCode: "page_corrupt",
    });
    expect(await problems(f, {})).toContain("stop page_damaged home");
  });
});

describe("page versions", () => {
  it("fixes the words when they are handed in, and approves exactly what was shown", async () => {
    const { pages } = await siteFixture();
    const at = { key: "home", version: 1 };
    await pages.createDraft({ key: "home", words: wordsFor("home"), actorId });
    const words = wordsFor("home");
    words.en.heading = "Changed";
    const changed = await pages.updateDraft({ ...at, expectedRev: 0, words, actorId });
    expect(changed.en.definition.kind === "page" && changed.en.definition.heading).toBe("Changed");
    await expect(
      pages.updateDraft({ ...at, expectedRev: 0, words, actorId }),
    ).rejects.toMatchObject({ code: "stale" });
    const waiting = await pages.submit({ ...at, expectedRev: 1 });
    await expect(
      pages.updateDraft({ ...at, expectedRev: 2, words, actorId }),
    ).rejects.toMatchObject({ code: "invalid_transition" });
    const checksums = { en: waiting.en.checksum, hi: waiting.hi.checksum };
    await expect(
      pages.approve({
        ...at,
        expectedRev: 2,
        checksums: { ...checksums, hi: "0".repeat(64) },
        actorId,
      }),
    ).rejects.toMatchObject({ code: "stale" });
    const approved = await pages.approve({ ...at, expectedRev: 2, checksums, actorId });
    expect([approved.en.status, approved.hi.status]).toEqual(["published", "published"]);
  });

  it("refuses markup, forbidden claims and languages that do not match", async () => {
    const { pages } = await siteFixture();
    const make = async (change: (words: ReturnType<typeof wordsFor>) => void) => {
      const words = wordsFor("home");
      change(words);
      const { en } = await pages.createDraft({ key: "home", words, actorId });
      return pages.submit({ key: "home", version: en.version, expectedRev: 0 });
    };
    await expect(make((w) => (w.en.heading = "<b>x</b>"))).rejects.toMatchObject({
      detailCode: "config_invalid",
    });
    await expect(make((w) => (w.en.heading = "Guaranteed wealth"))).rejects.toMatchObject({
      detailCode: "page_claim",
    });
    await expect(make((w) => (w.hi.sections as unknown[]).pop())).rejects.toMatchObject({
      detailCode: "page_languages_differ",
    });
  });
});

describe("rights", () => {
  it("lets visitors read a page only by its ID, and write nothing", async () => {
    const f = await siteFixture();
    const visitor = scopedStore(f.store, "site_reader");
    const refused = { code: "forbidden_table" };
    await expect(visitor.list("page_content", {})).rejects.toMatchObject(refused);
    for (const table of ["orders", "customers", "reports", "audit_logs"] as const) {
      await expect(visitor.get(table, "x")).rejects.toMatchObject(refused);
    }
    await expect(
      visitor.commit([{ kind: "update", table: "products", rowId: "x", data: {} }]),
    ).rejects.toMatchObject(refused);
  });

  it("does not let the admin area change a price or approve while it changes words", async () => {
    const f = await siteFixture();
    const { versionId } = await f.product();
    await f.page("home", undefined, false);
    const write = (table: "product_versions" | "page_content", rowId: string, data: object) =>
      f.admin.commit([{ kind: "update", table, rowId, data: { ...data } }]);
    const refused = { code: "forbidden_table" };
    await expect(write("product_versions", versionId, { priceMinor: 1 })).rejects.toMatchObject(
      refused,
    );
    const home = pageRowId("home", "en", 1);
    await expect(
      write("page_content", home, { status: "published", definitionJson: "{}" }),
    ).rejects.toMatchObject(refused);
  });
});
