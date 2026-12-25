import { beforeEach, describe, expect, it } from "vitest";
import { StoreError, contentRef } from "@arthaveda/core";
import {
  DHAN_YOG_CONTENT,
  MemoryRowStore,
  activeContentPin,
  contentPinOf,
  createContentRepository,
  loadContentRelease,
  readContentHead,
  readWithdrawnContent,
  scopedStore,
  type ContentItem,
  type Row,
  type RowOperation,
  type RowStore,
} from "@arthaveda/database";
import { WITHOUT_TEXTS, fixture, orderInput } from "./config-fixture.ts";
import {
  CHECK,
  CONTENT_NOW,
  OWNER,
  SET,
  approveAll,
  contentOf,
  firstContent,
  nextRequest,
  publishNow,
  publishedContent,
  refusedToday,
  wantedOf,
} from "./content-store-fixture.ts";

const newStore = () => new MemoryRowStore({ now: () => CONTENT_NOW });
const find = async (repo: { listItems(): Promise<ContentItem[]> }, key: string, language = "-") =>
  (await repo.listItems()).findLast((i) => i.key === key && i.language === language)!;
const COMBINATION = "dhan.second_in_eleventh";

describe("from the import to a release", () => {
  let store: MemoryRowStore;
  beforeEach(() => {
    store = newStore();
  });

  it("imports the first set as checked by AI, and a second time changes nothing", async () => {
    const { importer, owner } = contentOf(store);
    const items = firstContent();
    expect((await importer.importItems(items)).added).toHaveLength(items.length);
    const writes = store.writeCount;
    expect(await importer.importItems(items)).toEqual({
      added: [],
      unchanged: items.length,
      withdrawn: [],
    });
    expect(store.writeCount).toBe(writes);
    const saved = await owner.listItems();
    expect(new Set(saved.map((i) => i.status))).toEqual(new Set(["ai_checked"]));
    expect(saved.every((i) => i.check?.by === "ai" && i.approvedBy === null)).toBe(true);
  });

  it("approves and publishes one complete copy that reads back the same", async () => {
    const { owner, reader, first, pin } = await publishedContent(store);
    expect(first).toMatchObject({ activation: 1, kind: "publish", releaseNumber: 1 });
    expect(await activeContentPin(reader, SET)).toEqual(pin);
    const release = await loadContentRelease(reader, pin);
    expect(release.mark).toBe("test");
    expect(release).toEqual((await owner.preview()).content);
  });

  it("saves and reads back a release near the largest size, a few parts at a time", async () => {
    const store = new MemoryRowStore();
    const { importer, owner } = contentOf(store);
    const more = {
      en: " The verse says no more than that, and we add nothing to it.",
      hi: " श्लोक इससे अधिक कुछ नहीं कहता, और हम उसमें कुछ नहीं जोड़ते।",
    };
    const long = firstContent().map((item) => {
      const { text, ...rest } = item.definition as { text?: string };
      if (item.kind !== "text" || !text || !/^(place|stands|work|points)\./.test(item.key)) {
        return item;
      }
      const room = Math.floor((690 - text.length) / more[item.language].length);
      return {
        ...item,
        definition: { ...rest, text: text + more[item.language].repeat(Math.max(0, room)) },
      };
    });
    await importer.importItems(long);
    await approveAll(owner);
    await publishNow(owner);
    const { settings } = store.snapshot().tables;
    const parts = Object.values(settings!).filter((row) => row.settingKey === "content.release");
    expect(parts.length).toBeGreaterThan(20);
    let open = 0;
    let most = 0;
    const slow: RowStore = {
      list: (table, query) => store.list(table, query),
      commit: (operations) => store.commit(operations),
      get: async (table, id) => {
        open += 1;
        most = Math.max(most, open);
        await new Promise((done) => setTimeout(done, 1));
        open -= 1;
        return store.get(table, id);
      },
    };
    const pin = (await activeContentPin(scopedStore(store, "content_reader"), SET))!;
    const read = await loadContentRelease(scopedStore(slow, "content_reader"), pin);
    expect(read.rules.length + read.texts.length).toBe(long.length);
    expect(most).toBeLessThanOrEqual(6);
  });

  it("does not approve a draft, other words than were read, or an old state", async () => {
    const { importer, owner } = contentOf(store);
    await importer.importItems(firstContent(null));
    const draft = await find(owner, COMBINATION);
    expect(draft.status).toBe("draft");
    await expect(owner.approve({ items: wantedOf([draft]), actorId: OWNER })).rejects.toMatchObject(
      {
        code: "invalid_transition",
      },
    );
    // The same words with a check become the next version.
    await importer.importItems(firstContent());
    const checked = await find(owner, COMBINATION);
    expect(checked).toMatchObject({ version: 2, status: "ai_checked" });
    const [wanted] = wantedOf([checked]);
    for (const wrong of [{ checksum: "0".repeat(64) }, { expectedRev: 5 }]) {
      await expect(
        owner.approve({ items: [{ ...wanted!, ...wrong }], actorId: OWNER }),
      ).rejects.toMatchObject({ code: "stale" });
    }
  });

  it("approves all of a group or none of it", async () => {
    const { importer, owner } = contentOf(store);
    await importer.importItems(firstContent());
    const [a, b] = await owner.listItems();
    await owner.sendBack({ id: b!.id, expectedRev: 0, note: "This sounds stiff." });
    await expect(
      owner.approve({ items: wantedOf([a!, b!]), actorId: OWNER }),
    ).rejects.toMatchObject({ code: "stale" });
    expect((await owner.getItem(a!.id)).status).toBe("ai_checked");
    expect((await owner.getItem(b!.id)).ownerNote).toBe("This sounds stiff.");
  });

  it("leaves out a rule until both of its texts are approved", async () => {
    const { importer, owner } = contentOf(store);
    await importer.importItems(firstContent());
    const hindi = await find(owner, COMBINATION, "hi");
    const others = (await owner.listItems()).filter((i) => i.id !== hindi.id);
    for (let at = 0; at < others.length; at += 40) {
      await owner.approve({ items: wantedOf(others.slice(at, at + 40)), actorId: OWNER });
    }
    const { content, waiting } = await owner.preview();
    expect(waiting).toEqual([COMBINATION]);
    expect([...content.rules, ...content.texts].some((i) => i.key === COMBINATION)).toBe(false);
  });

  it("refuses to publish with a needed sentence missing", async () => {
    const { importer, owner } = contentOf(store);
    await importer.importItems(firstContent());
    await expect(owner.preview()).rejects.toThrow();
    await approveAll(owner);
    const frame = (await owner.listItems()).find((i) => i.key.startsWith("frame."))!;
    await owner.withdraw({ id: frame.id, expectedRev: 1, reason: "wrong", actorId: OWNER });
    await expect(publishNow(owner)).rejects.toThrow();
    expect(await readContentHead(store, SET)).toBeNull();
  });
});

describe("withdrawing and going back", () => {
  it("takes effect at once, also for a release that holds it, and closes the way back", async () => {
    const store = newStore();
    const { owner, reader, pin } = await publishedContent(store);
    const rule = await find(owner, COMBINATION);
    await owner.withdraw({ id: rule.id, expectedRev: rule.rev, reason: "wrong", actorId: OWNER });
    expect(await readWithdrawnContent(reader, SET)).toEqual(
      new Set([contentRef(COMBINATION, "-", 1)]),
    );
    // The copy itself stays readable. The engine compares it with the list above.
    expect((await loadContentRelease(reader, pin)).rules.some((r) => r.key === COMBINATION)).toBe(
      true,
    );
    const second = await publishNow(owner);
    expect(second.releaseChecksum).not.toBe(pin.checksum);
    await expect(owner.previewRollback(1)).rejects.toMatchObject({ code: "invalid_transition" });
    await expect(
      owner.withdraw({ id: rule.id, expectedRev: 2, reason: "wrong", actorId: OWNER }),
    ).rejects.toMatchObject({ code: "invalid_transition" });
  });

  it("does not let an import bring withdrawn words back, but takes corrected ones", async () => {
    const store = newStore();
    const { owner, importer } = await publishedContent(store);
    const rule = await find(owner, COMBINATION);
    await owner.withdraw({ id: rule.id, expectedRev: rule.rev, reason: "wrong", actorId: OWNER });
    // Left out and named. Everything else could still come in.
    const again = await importer.importItems(firstContent());
    expect(again).toMatchObject({ added: [], withdrawn: [`${COMBINATION}/-`] });
    if (rule.kind !== "rule") throw new Error("not a rule");
    const definition = { ...rule.definition, priority: rule.definition.priority + 1 };
    await importer.importItems([{ kind: "rule", key: COMBINATION, definition, check: CHECK }]);
    expect(await find(owner, COMBINATION)).toMatchObject({ version: 2, status: "ai_checked" });
    // Not approved yet, so the next release simply has no such rule.
    expect((await owner.preview()).content.rules.some((r) => r.key === COMBINATION)).toBe(false);
  });

  it("goes back to an earlier release, and an old order keeps its own", async () => {
    const store = newStore();
    const { owner, importer, reader, pin } = await publishedContent(store);
    const rule = await find(owner, COMBINATION);
    if (rule.kind !== "rule") throw new Error("not a rule");
    const definition = { ...rule.definition, priority: rule.definition.priority + 1 };
    await importer.importItems([{ kind: "rule", key: COMBINATION, definition, check: CHECK }]);
    await approveAll(owner);
    await publishNow(owner);
    expect((await activeContentPin(reader, SET))!.release).toBe(2);
    expect(await loadContentRelease(reader, pin)).toMatchObject({ mark: "test" });

    const { checksum, expectedActivation } = await owner.previewRollback(1);
    const back = await owner.rollback({
      toRelease: 1,
      approvedChecksum: checksum,
      expectedActivation,
      idempotencyKey: nextRequest(),
      actorId: OWNER,
    });
    expect(back).toMatchObject({ activation: 3, kind: "rollback", releaseNumber: 1 });
    expect(await activeContentPin(reader, SET)).toEqual(pin);
    expect((await owner.history()).map((h) => h.activation)).toEqual([3, 2, 1]);
  });
});

/** Both writers read first. Then the commits run one after the other. */
function together(store: RowStore, writers: number): RowStore {
  let waiting: (() => void)[] = [];
  return {
    get: (t, id) => store.get(t, id),
    list: (t, q) => store.list(t, q),
    async commit(operations) {
      await new Promise<void>((go) => {
        waiting.push(go);
        if (waiting.length === writers) {
          waiting.forEach((next) => next());
          waiting = [];
        }
      });
      return store.commit(operations);
    },
  };
}

/** The write lands, but the answer is lost. */
function lostAnswer(store: RowStore): RowStore {
  let lost = false;
  return {
    get: (t, id) => store.get(t, id),
    list: (t, q) => store.list(t, q),
    async commit(operations: readonly RowOperation[]) {
      await store.commit(operations);
      if (!lost) {
        lost = true;
        throw new StoreError("unknown_outcome", "injected");
      }
    },
  };
}

describe("two people, and lost answers", () => {
  const ready = async () => {
    const store = newStore();
    const content = contentOf(store);
    await content.importer.importItems(firstContent());
    await approveAll(content.owner);
    return { store, ...content };
  };
  const adminOn = (store: RowStore) =>
    createContentRepository({ store: scopedStore(store, "content_admin"), set: SET });

  it("lets one of two people publish and tells the other", async () => {
    const { store } = await ready();
    const both = adminOn(together(store, 2));
    const results = await Promise.allSettled([publishNow(both), publishNow(both)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(refused.reason).toMatchObject({ code: "stale" });
    expect(await adminOn(store).history()).toHaveLength(1);
  });

  /** Loses the answer of every commit it is told to, and writes dates as Appwrite does. */
  const likeAppwrite = (store: RowStore, lost: (n: number) => "after" | "before" | null) => {
    let n = 0;
    const dated = <T extends object>(row: T): T =>
      JSON.parse(JSON.stringify(row).replace(/(T\d\d:\d\d:\d\d\.\d{3})Z"/g, '$1+00:00"')) as T;
    const like: RowStore = {
      get: async (table, id) => {
        const row = await store.get(table, id);
        return row && dated(row);
      },
      list: async (table, query) => (await store.list(table, query)).map(dated),
      async commit(operations) {
        const when = lost((n += 1));
        if (when !== "before") await store.commit(operations);
        if (when) throw new StoreError("unknown_outcome", "injected");
      },
    };
    return like;
  };

  it("imports and approves everything once when answers are lost", async () => {
    for (const [saved, open] of [
      ["after", null],
      [null, "before"],
    ] as const) {
      const store = newStore();
      const every = likeAppwrite(store, (n) => (n % 2 === 1 ? (saved ?? open) : null));
      const { importer } = contentOf(every);
      const items = firstContent();
      expect((await importer.importItems(items)).added).toHaveLength(items.length);
      expect(await importer.importItems(items)).toMatchObject({ added: [], withdrawn: [] });
      expect(await contentOf(store).owner.listItems()).toHaveLength(items.length);
    }
    // An approval that was saved is not reported as unclear.
    const store = newStore();
    await contentOf(store).importer.importItems(firstContent());
    const { owner } = contentOf(likeAppwrite(store, () => "after"));
    await approveAll(owner);
    expect((await owner.listItems()).every((item) => item.status === "approved")).toBe(true);
    // One that was not saved is.
    const other = newStore();
    await contentOf(other).importer.importItems(firstContent());
    await expect(
      approveAll(contentOf(likeAppwrite(other, () => "before")).owner),
    ).rejects.toMatchObject({ code: "unknown_outcome" });
  });

  it("reads what is approved in a few requests, not one for each text", async () => {
    const store = newStore();
    await contentOf(store).importer.importItems(firstContent());
    let atOnce = 0;
    let most = 0;
    const counted =
      <A extends unknown[], T>(read: (...args: A) => Promise<T>) =>
      async (...args: A) => {
        most = Math.max(most, (atOnce += 1));
        await new Promise((done) => setTimeout(done, 1));
        return read(...args).finally(() => (atOnce -= 1));
      };
    const slow = {
      ...store,
      get: counted(store.get.bind(store)),
      list: counted(store.list.bind(store)),
      commit: store.commit.bind(store),
    };
    await approveAll(contentOf(slow).owner);
    expect(most).toBeLessThanOrEqual(4);
  });

  it("lets one of an approval and a withdrawal through", async () => {
    const store = newStore();
    await contentOf(store).importer.importItems(firstContent());
    const both = adminOn(together(store, 2));
    const item = await find(both, COMBINATION);
    const results = await Promise.allSettled([
      both.approve({ items: wantedOf([item]), actorId: OWNER }),
      both.withdraw({ id: item.id, expectedRev: 0, reason: "unsafe", actorId: OWNER }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await both.getItem(item.id)).rev).toBe(1);
  });

  it("publishes once when the answer is lost, and answers a repeat the same way", async () => {
    const { store } = await ready();
    const owner = adminOn(lostAnswer(store));
    const key = nextRequest();
    const { checksum } = await owner.preview();
    const input = {
      expectedActivation: 0,
      approvedChecksum: checksum,
      idempotencyKey: key,
      actorId: OWNER,
    };
    const first = await owner.publish(input);
    expect(await owner.publish(input)).toEqual(first);
    expect(await owner.history()).toHaveLength(1);
    await expect(owner.publish({ ...input, actorId: "another" })).rejects.toMatchObject({
      code: "idempotency_mismatch",
    });
  });

  it("notices a lost answer of an approval", async () => {
    const store = newStore();
    await contentOf(store).importer.importItems(firstContent());
    const owner = adminOn(lostAnswer(store));
    const item = await find(owner, COMBINATION);
    await owner.approve({ items: wantedOf([item]), actorId: OWNER });
    expect(await owner.getItem(item.id)).toMatchObject({ status: "approved", rev: 1 });
  });

  it("does not publish other content than was previewed", async () => {
    const { owner } = await ready();
    const { checksum } = await owner.preview();
    const rule = await find(owner, COMBINATION);
    await owner.withdraw({ id: rule.id, expectedRev: rule.rev, reason: "wrong", actorId: OWNER });
    await expect(
      owner.publish({
        expectedActivation: 0,
        approvedChecksum: checksum,
        idempotencyKey: nextRequest(),
        actorId: OWNER,
      }),
    ).rejects.toMatchObject({ code: "stale" });
  });
});

/** The columns only, without the fields the store adds itself. */
const words = (row: Row) =>
  Object.fromEntries(Object.entries(row).filter(([field]) => !field.startsWith("$")));

describe("changed rows and closed doors", () => {
  const changeRow = (store: MemoryRowStore, op: Omit<RowOperation & { kind: "update" }, "kind">) =>
    store.commit([{ kind: "update", ...op }]);

  it("refuses an item, a release part and an activation that were changed", async () => {
    const store = newStore();
    const { owner, reader, pin } = await publishedContent(store);
    const rule = await find(owner, COMBINATION);
    const rowOf = async (key: string) =>
      (
        await store.list("settings", {
          filters: [{ field: "settingKey", op: "eq", value: key }],
          limit: 1,
        })
      )[0]!;
    const part = await rowOf("content.release");
    await changeRow(store, {
      table: "settings",
      rowId: part.$id,
      data: { valueJson: String(part.valueJson).slice(1) },
    });
    await expect(loadContentRelease(reader, pin)).rejects.toMatchObject({
      detailCode: "content_corrupt",
    });
    await changeRow(store, {
      table: "interpretation_rules",
      rowId: rule.id,
      data: { version: 7 },
    });
    await expect(owner.getItem(rule.id)).rejects.toMatchObject({ detailCode: "content_corrupt" });
    const activation = await rowOf("content.activation");
    await changeRow(store, {
      table: "settings",
      rowId: activation.$id,
      data: { valueJson: String(activation.valueJson).replace(OWNER, "someone-else") },
    });
    await expect(readContentHead(reader, SET)).rejects.toMatchObject({
      detailCode: "content_corrupt",
    });
  });

  it("does not load a release of another set or with another checksum", async () => {
    const { reader, pin } = await publishedContent(newStore());
    await expect(
      loadContentRelease(reader, { ...pin, set: DHAN_YOG_CONTENT }),
    ).rejects.toMatchObject({ detailCode: "content_missing" });
    await expect(
      loadContentRelease(reader, { ...pin, checksum: "0".repeat(64) }),
    ).rejects.toMatchObject({ detailCode: "content_corrupt" });
  });

  it("keeps words, decisions and settings in separate hands", async () => {
    const store = newStore();
    const { owner, pin } = await publishedContent(store);
    const rule = await find(owner, COMBINATION);
    const row = (await store.get("interpretation_rules", rule.id))!;
    const data = words(row);
    const refuse = async (
      identity: Parameters<typeof scopedStore>[1],
      operation: RowOperation,
    ): Promise<void> => {
      await expect(
        scopedStore(store, identity).commit([operation]),
        `${identity} ${operation.kind}`,
      ).rejects.toMatchObject({ code: "forbidden_table" });
    };
    const table = "interpretation_rules";
    const create = (more: object): RowOperation => ({
      kind: "create",
      table,
      rowId: "irl_new",
      data: { ...data, approvedBy: null, approvedAt: null, ...more },
    });
    const update = (more: Record<string, string>): RowOperation => ({
      kind: "update",
      table,
      rowId: rule.id,
      data: more,
    });
    // The import cannot approve, pretend a check, or change what is there.
    await refuse("content_import", create({ status: "approved" }));
    await refuse("content_import", create({ status: "ai_checked", checkJson: null }));
    await refuse("content_import", create({ status: "ai_checked", approvedBy: "x" }));
    await refuse("content_import", update({ status: "draft" }));
    // The owner's code cannot write a word, and cannot put a decision back.
    await refuse("content_admin", create({ status: "ai_checked" }));
    await refuse("content_admin", update({ definitionJson: "{}" }));
    await refuse("content_admin", update({ checksum: "0" }));
    await refuse("content_admin", update({ status: "ai_checked" }));
    // Settings: only the content rows, and only this identity.
    const setting = (rowId: string): RowOperation => ({
      kind: "create",
      table: "settings",
      rowId,
      data: {},
    });
    for (const id of ["config_admin", "migration_operator", "admin_members"] as const) {
      await refuse(id, setting("cnt_new"));
    }
    for (const id of ["set_new", "adm_new"]) await refuse("content_admin", setting(id));
    await refuse("content_reader", setting("cnt_new"));
    // What was published stays as it was.
    const saved = (await store.list("settings", { limit: 100 })).find((r) =>
      r.$id.startsWith("cnt_"),
    )!;
    const at = { table: "settings", rowId: saved.$id } as const;
    await refuse("content_admin", { kind: "update", ...at, data: { valueJson: "{}" } });
    // And it sees no others.
    await store.commit([
      {
        kind: "create",
        table: "settings",
        rowId: "adm_secret",
        data: { ...words((await store.list("settings", { limit: 1 }))[0]!), scopeId: "someone" },
      },
    ]);
    const reader = scopedStore(store, "content_reader");
    await expect(reader.get("settings", "adm_secret")).rejects.toMatchObject({
      code: "forbidden_table",
    });
    const seen = await reader.list("settings", { limit: 100 });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((r) => r.$id.startsWith("cnt_"))).toBe(true);
    expect(await loadContentRelease(reader, pin)).toBeDefined();
  });
});

describe("when today's checks refuse words that were approved before", () => {
  it("still reads and withdraws them, and never publishes them again", async () => {
    const store = newStore();
    const { importer, owner, reader, pin } = await publishedContent(store);
    const changed = await refusedToday(store, pin, COMBINATION);
    await expect(loadContentRelease(reader, changed)).rejects.toMatchObject({ code: "invalid" });
    const bad = await find(owner, COMBINATION, "en");
    expect(bad).toMatchObject({ isUsable: false, status: "approved" });
    // Not even if it still waited for the owner.
    const at = { table: "knowledge_library", rowId: bad.id } as const;
    await store.commit([{ kind: "update", ...at, data: { status: "ai_checked" } }]);
    const waiting = await find(owner, COMBINATION, "en");
    await expect(
      owner.approve({ items: wantedOf([waiting]), actorId: OWNER }),
    ).rejects.toMatchObject({ code: "invalid_transition" });
    await store.commit([{ kind: "update", ...at, data: { status: "approved" } }]);
    // Its rule goes with it, everything else can be published.
    const next = await owner.preview();
    expect(next.waiting).toContain(COMBINATION);
    expect(next.content.rules.map((r) => r.key)).not.toContain(COMBINATION);
    await owner.withdraw({ id: bad.id, expectedRev: bad.rev, reason: "unsafe", actorId: OWNER });
    expect((await find(owner, COMBINATION, "en")).status).toBe("withdrawn");
    expect((await importer.importItems(firstContent())).added).toHaveLength(1);
  });
});

describe("the content of an order", () => {
  it("is refused while a text that every report needs is withdrawn", async () => {
    const { store, orders } = await fixture({ forSale: true });
    const { owner, importer } = contentOf(store);
    const text = await find(owner, "frame.made_by", "en");
    await owner.withdraw({ id: text.id, expectedRev: text.rev, reason: "wrong", actorId: OWNER });
    const writes = store.writeCount;
    await expect(orders.create(orderInput())).rejects.toMatchObject({
      detailCode: "content_withdrawn",
    });
    expect(store.writeCount).toBe(writes);
    // The same words cannot come back, a corrected version can.
    const again = firstContent().filter((i) => i.key === "frame.made_by" && i.kind === "text");
    expect(await importer.importItems(again)).toMatchObject({
      added: [],
      withdrawn: ["frame.made_by/en"],
    });
    const corrected = again.map((item) => ({
      ...item,
      definition: {
        ...(item.definition as object),
        ...("language" in item && item.language === "en"
          ? { text: "This report is prepared by software. Its wording was written by AI." }
          : {}),
      },
    }));
    await importer.importItems(corrected);
    await approveAll(owner);
    await publishNow(owner);
    expect(contentPinOf((await orders.create(orderInput())).order)!.release).toBe(2);
    // Older withdrawn words stay out, also after another version.
    expect((await importer.importItems(again)).withdrawn).toEqual(["frame.made_by/en"]);
  });

  it("is needed for an order, and the order keeps its own afterwards", async () => {
    const { store, orders } = await fixture({ start: WITHOUT_TEXTS });
    await expect(orders.create(orderInput())).rejects.toMatchObject({
      detailCode: "content_missing",
    });
    expect(await store.list("orders", {})).toEqual([]);
    const { pin, owner } = await publishedContent(store, DHAN_YOG_CONTENT);
    const { order } = await orders.create(orderInput());
    expect(contentPinOf(order)).toEqual(pin);
    const rule = await find(owner, COMBINATION);
    await owner.withdraw({ id: rule.id, expectedRev: rule.rev, reason: "wrong", actorId: OWNER });
    await publishNow(owner);
    expect(contentPinOf((await orders.create(orderInput())).order)!.release).toBe(2);
    expect(contentPinOf(order)).toEqual(pin);
    expect(() => contentPinOf({ ...order, snapshotJson: "{}" })).toThrow();
  });
});
