import { createFixedClock } from "@arthaveda/core";
import { createSiteReader, scopedStore, type RowStore } from "@arthaveda/database";
import { describe, expect, it } from "vitest";
import { NOW, actorId, publish } from "./config-fixture.ts";
import { siteFixture, wordsFor } from "./site-fixture.ts";

const MINUTE = 60;
const HOUR = 60 * MINUTE;

async function setup() {
  const f = await siteFixture();
  const item = await f.wholeSite();
  const clock = createFixedClock(NOW);
  const problems: string[] = [];
  const reads: string[] = [];
  let state: "up" | "down" | "silent" = "up";
  const scoped = scopedStore(f.store, "site_reader");
  const through = async <T>(name: string, read: () => Promise<T>): Promise<T> => {
    reads.push(name);
    if (state === "down") throw new Error("connection refused");
    if (state === "silent") return new Promise<never>(() => {});
    return read();
  };
  const store: RowStore = {
    get: (table, id) => through(table, () => scoped.get(table, id)),
    list: (table, query) => through(table, () => scoped.list(table, query)),
    commit: (operations) => scoped.commit(operations),
  };
  const reader = createSiteReader({ clock, patienceMs: 20, onProblem: (c) => problems.push(c) });
  const heading = async (key = "home") => {
    const page = await reader.page(store, await reader.site(store), key, "en");
    return page?.kind === "page" ? page.heading : null;
  };
  const publishHeading = async (text: string) => {
    const words = wordsFor("home");
    words.en.heading = text;
    await publish(f.repo, { pages: [await f.page("home", words)] });
  };
  return {
    ...f,
    item,
    clock,
    problems,
    reads,
    visitor: store,
    reader,
    heading,
    publishHeading,
    set: (next: typeof state) => void (state = next),
  };
}

describe("The website for visitors", () => {
  it("answers from memory and asks once a minute for a newer release", async () => {
    const w = await setup();
    const before = await w.heading();
    const first = w.reads.length;
    for (let n = 0; n < 50; n++) await w.heading();
    expect(w.reads.length).toBe(first);

    await w.publishHeading("Another start");
    expect(await w.heading()).toBe(before);
    w.clock.advanceSeconds(MINUTE);
    w.reads.length = 0;
    expect(await w.heading()).toBe("Another start");

    // Nothing new: a single small question.
    w.clock.advanceSeconds(MINUTE);
    w.reads.length = 0;
    await w.heading();
    expect(w.reads).toEqual(["settings"]);
  });

  it("asks once, however many visitors come at the same time", async () => {
    const w = await setup();
    await Promise.all(Array.from({ length: 40 }, () => w.heading()));
    expect(w.reads.filter((table) => table === "page_content")).toHaveLength(1);
    expect(w.reads.filter((table) => table === "products")).toHaveLength(1);
  });

  it("goes back with the release", async () => {
    const w = await setup();
    const before = await w.heading();
    const { activation } = await w.reader.site(w.visitor);
    await w.publishHeading("A mistake");
    w.clock.advanceSeconds(MINUTE);
    expect(await w.heading()).toBe("A mistake");
    await w.goBack(activation);
    w.clock.advanceSeconds(MINUTE);
    expect(await w.heading()).toBe(before);
  });

  it("takes a paused product and closed orders away within five minutes, without a release", async () => {
    const w = await setup();
    const { id } = w.item;
    const shows = async () =>
      (await w.reader.site(w.visitor)).content.products.some((p) => p.id === id);
    expect(await shows()).toBe(true);
    const row = (await w.store.get("products", id))!;
    await w.catalogue.setProductStatus({
      id,
      status: "paused",
      expectedRev: Number(row.rev),
    });
    w.clock.advanceSeconds(5 * MINUTE);
    expect(await shows()).toBe(false);
    expect((await w.reader.site(w.visitor)).mayOrder(id, "en")).toBe(false);
  });

  it("shows the last good copy for a day when the database is down, and recovers", async () => {
    const w = await setup();
    const before = await w.heading();
    w.set("down");
    w.clock.advanceSeconds(HOUR);
    w.reads.length = 0;
    for (let n = 0; n < 20; n++) expect(await w.heading()).toBe(before);
    // The database gets a rest after a failure.
    expect(w.reads).toHaveLength(1);
    expect(w.problems).toEqual(["unexpected"]);

    w.set("up");
    await w.publishHeading("After the outage");
    w.clock.advanceSeconds(MINUTE);
    expect(await w.heading()).toBe("After the outage");

    w.set("down");
    w.clock.advanceSeconds(25 * HOUR);
    await expect(w.heading()).rejects.toThrow();
  });

  it("does not let visitors wait for a silent database when there is a copy", async () => {
    const w = await setup();
    const before = await w.heading();
    w.set("silent");
    w.clock.advanceSeconds(MINUTE);
    const start = performance.now();
    expect(await w.heading()).toBe(before);
    expect(performance.now() - start).toBeLessThan(1_000);
    // The question that never got an answer is given up.
    w.set("up");
    await w.publishHeading("Awake again");
    w.clock.advanceSeconds(MINUTE);
    expect(await w.heading()).toBe("Awake again");
  });

  it("keeps the old copy when the new release is damaged", async () => {
    const w = await setup();
    const before = await w.heading();
    await w.publishHeading("Damaged");
    const damaged = w.store.snapshot();
    const settings = damaged.tables.settings!;
    const [id, part] = Object.entries(settings)
      .filter(([, row]) => String(row.settingKey).startsWith("config.release"))
      .sort(([, a], [, b]) => Number(b.version) - Number(a.version))[0]!;
    settings[id] = { ...part, valueJson: String(part.valueJson).replace(/[a-z]/, "x") } as never;
    w.store.loadSnapshot(damaged);
    w.clock.advanceSeconds(MINUTE);
    expect(await w.heading()).toBe(before);
    expect(w.problems).toHaveLength(1);
  });

  it("refuses a page that was changed after it was approved, and shows no half page", async () => {
    const w = await setup();
    const site = await w.reader.site(w.visitor);
    const damaged = w.store.snapshot();
    const table = damaged.tables.page_content!;
    for (const [id, row] of Object.entries(table)) {
      if (row.defKey !== "privacy" || row.languageCode !== "en") continue;
      table[id] = {
        ...row,
        definitionJson: String(row.definitionJson).replace("Privacy", "Prjvacy"),
      } as never;
    }
    w.store.loadSnapshot(damaged);
    await expect(w.reader.page(w.visitor, site, "privacy", "en")).rejects.toThrow("changed");
    expect(w.problems).toEqual(["page_corrupt"]);
  });

  it("keeps the last good words when new ones cannot be read, but never those of a notice", async () => {
    const w = await setup();
    const before = await w.heading();
    const notice = async () =>
      w.reader.page(w.visitor, await w.reader.site(w.visitor), "order-notice", "en");
    expect(await notice()).not.toBeNull();
    await w.publishHeading("Unreadable");
    await publish(w.repo, { pages: [await w.page("order-notice")] });
    const damaged = w.store.snapshot();
    const table = damaged.tables.page_content!;
    for (const [id, row] of Object.entries(table)) {
      if (row.version !== 2) continue;
      const definitionJson = String(row.definitionJson).replace(/ [a-z]/, " Q");
      table[id] = { ...row, definitionJson } as never;
    }
    w.store.loadSnapshot(damaged);
    w.clock.advanceSeconds(MINUTE);
    expect(await w.heading()).toBe(before);
    await expect(notice()).rejects.toThrow();
    w.clock.advanceSeconds(25 * HOUR);
    await expect(w.heading()).rejects.toThrow();
  });

  it("never finds a draft, an approved page that is in no release, or another table", async () => {
    const w = await setup();
    const words = wordsFor("home");
    words.en.heading = "Secret draft";
    await w.pages.createDraft({ key: "home", words, actorId });
    w.clock.advanceSeconds(MINUTE);
    expect(await w.heading()).not.toBe("Secret draft");
    await expect(w.visitor.list("page_content", {})).rejects.toThrow();
    await expect(w.visitor.get("orders", "ord_x")).rejects.toThrow();
    const row = (await w.store.get("products", w.item.id))!;
    await expect(
      w.visitor.commit([
        { kind: "update", table: "products", rowId: row.$id, data: { status: "paused" } },
      ]),
    ).rejects.toThrow();
  });
});
