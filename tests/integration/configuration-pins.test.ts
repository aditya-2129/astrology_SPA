import { describe, expect, it } from "vitest";
import { canonicalJson, digest, digestCanonical } from "@arthaveda/core";
import {
  SYNTHETIC_PRODUCT_ID,
  SYNTHETIC_PRODUCT_VERSION_ID,
  type ConfigurationPins,
  StoreError,
  type Row,
  type RowStore,
} from "@arthaveda/database";
import {
  actorId,
  fixture,
  nextKey,
  orderInput,
  publish,
  repositories,
  reviewed,
  settingRows,
} from "./config-fixture.ts";

async function ordered() {
  const context = await fixture({ forSale: true });
  const { order } = await context.orders.create(orderInput());
  const { configuration: pins } = JSON.parse(order.snapshotJson) as {
    configuration: ConfigurationPins;
  };
  return { ...context, order, pins };
}

const corrupt = { detailCode: "config_corrupt" };
const maxAttempts = (values: Record<string, unknown>) =>
  (values["retry.jobs"] as { maxAttempts: number }).maxAttempts;

async function rollbackTo(repo: Awaited<ReturnType<typeof fixture>>["repo"], to: number) {
  const back = await repo.previewRollback(to);
  return repo.rollback({
    toActivation: to,
    expectedActivation: back.expectedActivation,
    approvedChecksum: back.checksum,
    idempotencyKey: nextKey(),
    actorId,
  });
}

describe("historical source pins", () => {
  it("accepts the exact pins in any order", async () => {
    const { reader, order, pins } = await ordered();
    expect(pins.sources.length).toBeGreaterThan(1);
    const values = await reader.forPins(order.productId, {
      ...pins,
      sources: [...pins.sources].reverse(),
    });
    expect(maxAttempts(values)).toBe(5);
  });

  it.each<[string, (p: ConfigurationPins) => unknown]>([
    ["a missing source", (p) => ({ ...p, sources: p.sources.slice(1) })],
    ["no sources", (p) => ({ ...p, sources: [] })],
    [
      "an extra source",
      (p) => ({ ...p, sources: [...p.sources, { ...p.sources[0]!, id: "set_extra" }] }),
    ],
    ["a repeated source", (p) => ({ ...p, sources: [...p.sources, p.sources[0]] })],
    [
      "a source replacing another",
      (p) => ({ ...p, sources: [p.sources[1], ...p.sources.slice(1)] }),
    ],
    [
      "a wrong source version",
      (p) => ({ ...p, sources: [{ ...p.sources[0]!, version: 2 }, ...p.sources.slice(1)] }),
    ],
    [
      "a wrong source checksum",
      (p) => ({
        ...p,
        sources: [{ ...p.sources[0]!, checksum: "0".repeat(64) }, ...p.sources.slice(1)],
      }),
    ],
    [
      "an unknown source field",
      (p) => ({ ...p, sources: [{ ...p.sources[0]!, key: "x" }, ...p.sources.slice(1)] }),
    ],
    ["a text version", (p) => ({ ...p, sources: [{ ...p.sources[0]!, version: "1" }] })],
    ["sources that are not a list", (p) => ({ ...p, sources: {} })],
    ["a null source", (p) => ({ ...p, sources: [null] })],
    ["a missing product version", (p) => ({ ...p, productVersion: undefined })],
    ["an unknown pin field", (p) => ({ ...p, extra: 1 })],
    ["a zero activation", (p) => ({ ...p, activation: 0 })],
    ["a text release number", (p) => ({ ...p, releaseNumber: "1" })],
    ["an activation that does not exist", (p) => ({ ...p, activation: 99 })],
    ["a wrong release checksum", (p) => ({ ...p, releaseChecksum: "0".repeat(64) })],
    [
      "another product version",
      (p) => ({ ...p, productVersion: { ...p.productVersion, id: "other" } }),
    ],
  ])("refuses %s", async (_name, damage) => {
    const { reader, order, pins } = await ordered();
    await expect(
      reader.forPins(order.productId, damage(pins) as ConfigurationPins),
    ).rejects.toMatchObject(corrupt);
  });

  it("refuses another product", async () => {
    const { reader, pins } = await ordered();
    await expect(reader.forPins("another-product", pins)).rejects.toMatchObject(corrupt);
  });

  it("refuses source pins taken from another release", async () => {
    const { repo, reader, orders, order, pins } = await ordered();
    const change = await reviewed(repo, "retry.jobs", {
      maxAttempts: 2,
      baseBackoffSeconds: 60,
      maxBackoffSeconds: 600,
    });
    await publish(repo, { include: [change.id] });
    const later = await orders.create(orderInput());
    const next = (JSON.parse(later.order.snapshotJson) as { configuration: ConfigurationPins })
      .configuration;

    await expect(
      reader.forPins(order.productId, { ...pins, sources: next.sources }),
    ).rejects.toMatchObject(corrupt);
    // An activation that used a different release cannot vouch for this one.
    await expect(
      reader.forPins(order.productId, { ...pins, activation: next.activation }),
    ).rejects.toMatchObject(corrupt);
    expect(maxAttempts(await orders.settingsFor(order.$id))).toBe(5);
    expect(maxAttempts(await orders.settingsFor(later.order.$id))).toBe(2);
  });

  it("resolves orders made under a rollback or a retirement activation", async () => {
    const { repo, orders, store } = await fixture({ forSale: true });
    const change = await reviewed(repo, "site.notice", "newer", { isPublic: true });
    await publish(repo, { include: [change.id] });
    await rollbackTo(repo, 1);
    const rolled = await orders.create(orderInput());
    const spare = await reviewed(repo, "site.notice", "never used");
    const head = (await repo.history())[0]!;
    await repo.retire({
      id: spare.id,
      expectedRev: spare.rev,
      expectedActivation: head.activation,
      idempotencyKey: nextKey(),
      actorId,
    });
    const retired = await orders.create(orderInput());

    const fresh = repositories(store).orders;
    for (const made of [rolled, retired]) {
      expect(maxAttempts(await fresh.settingsFor(made.order.$id))).toBe(5);
    }
  });

  it("still resolves a release whose revisions and products were retired later", async () => {
    const { repo, orders, store } = await ordered();
    const { order } = await orders.create(orderInput());
    const old = await orders.settingsFor(order.$id);
    const active = (await repo.preview({})).content.sources.find((s) => s.key === "site.notice")!;
    const change = await reviewed(repo, "site.notice", "replacement");
    await publish(repo, { include: [change.id] });
    const revision = await repo.getRevision(active.id);
    await repo.retire({
      id: revision.id,
      expectedRev: revision.rev,
      expectedActivation: 2,
      idempotencyKey: nextKey(),
      actorId,
    });
    await store.commit([
      {
        kind: "update",
        table: "products",
        rowId: SYNTHETIC_PRODUCT_ID,
        data: { status: "retired" },
      },
    ]);
    expect(await repositories(store).orders.settingsFor(order.$id)).toEqual(old);
  });

  it("refuses a snapshot whose pins name a different version than the order", async () => {
    const { orders, store, order } = await ordered();
    await store.commit([
      {
        kind: "update",
        table: "orders",
        rowId: order.$id,
        data: { productVersionId: "other-version" },
      },
    ]);
    await expect(orders.settingsFor(order.$id)).rejects.toMatchObject(corrupt);
  });
});

type Entry = Record<string, unknown>;
type StoredRelease = Record<"sources" | "products" | "productVersions", Entry[]>;

/** Rewrites the stored release and its recorded checksum, as a matched pair. */
async function rewriteRelease(store: RowStore, change: (content: StoredRelease) => void) {
  const [part] = (await settingRows(store, "config.release")) as [Row];
  const [activation] = (await settingRows(store, "config.activation")) as [Row];
  const content = JSON.parse(String(part.valueJson));
  change(content);
  const json = canonicalJson(content);
  const record = JSON.parse(String(activation.valueJson)) as object;
  const recordJson = canonicalJson({ ...record, releaseChecksum: digest(json) });
  await store.commit([
    { kind: "update", table: "settings", rowId: part.$id, data: { valueJson: json } },
    {
      kind: "update",
      table: "settings",
      rowId: activation.$id,
      data: { valueJson: recordJson, checksum: digestCanonical(recordJson) },
    },
  ]);
}

describe("metadata is enforced wherever a release is used", () => {
  it.each<[string, (content: StoredRelease) => void]>([
    ["source", (c) => (c.sources[0]!.checksum = "0".repeat(64))],
    ["product", (c) => (c.products[0]!.status = "archived")],
    ["product version", (c) => (c.productVersions[0]!.currency = "EUR")],
  ])("refuses a damaged %s with a matching release checksum", async (_name, damage) => {
    const { store, repo, order } = await ordered();
    await rewriteRelease(store, damage);
    const fresh = repositories(store);
    const invalid = { detailCode: "config_invalid" };
    await expect(fresh.reader.current()).rejects.toMatchObject(invalid);
    await expect(fresh.orders.create(orderInput())).rejects.toMatchObject(invalid);
    await expect(fresh.orders.settingsFor(order.$id)).rejects.toMatchObject(invalid);
    await expect(repo.previewRollback(1)).rejects.toMatchObject(invalid);
    await expect(repo.preview({})).rejects.toMatchObject(invalid);
  });

  it.each<[string, "products" | "product_versions", string, Record<string, unknown>]>([
    [
      "product version checksum",
      "product_versions",
      SYNTHETIC_PRODUCT_VERSION_ID,
      { checksum: "x" },
    ],
    [
      "version language",
      "product_versions",
      SYNTHETIC_PRODUCT_VERSION_ID,
      { languageCodes: ["en", "fr"] },
    ],
    ["version reference", "products", SYNTHETIC_PRODUCT_ID, { publishedVersionId: "missing" }],
  ])("will not publish a catalogue with a bad %s", async (_name, table, rowId, data) => {
    // Only a first release takes the catalogue from the rows.
    const { store, repo } = await fixture({ forSale: true, publishSeed: false });
    await store.commit([{ kind: "update", table, rowId, data: data as never }]);
    const writes = store.writeCount;
    const change = { include: [] };
    await expect(publish(repo, change)).rejects.toMatchObject({ detailCode: "config_invalid" });
    expect(store.writeCount).toBe(writes);
  });
});

/** Overwrites the activation record of a release, keeping the row checksum consistent. */
async function rewriteActivation(store: RowStore, activation: number, data: Entry, raw = false) {
  const row = (await settingRows(store, "config.activation")).find(
    (r) => r.version === activation,
  )!;
  const json = canonicalJson({ ...(JSON.parse(String(row.valueJson)) as object), ...data });
  await store.commit([
    {
      kind: "update",
      table: "settings",
      rowId: row.$id,
      data: { valueJson: json, ...(raw ? {} : { checksum: digestCanonical(json) }) },
    },
  ]);
}

describe("release and activation records", () => {
  it.each<[string, Entry, boolean]>([
    ["a stale row checksum", { actorId: "someone-else" }, true],
    ["another activation number", { activation: 99 }, false],
    ["a kind that cannot create a release", { kind: "rollback" }, false],
    ["no parts", { parts: 0 }, false],
    ["too many parts", { parts: 1_000_000 }, false],
    ["a publish that points at another release", { releaseNumber: 99 }, false],
    ["a publish without a checksum", { releaseChecksum: null }, false],
    ["an unknown kind", { kind: "bogus" }, false],
  ])("refuses a release record with %s", async (_name, data, raw) => {
    const { store, order } = await ordered();
    await rewriteActivation(store, 1, data, raw);
    await expect(repositories(store).orders.settingsFor(order.$id)).rejects.toMatchObject(corrupt);
  });

  it.each(["not-json", "null"])("reports the activation text %s as corruption", async (json) => {
    const { store, order } = await ordered();
    const row = (await settingRows(store, "config.activation"))[0]!;
    await store.commit([
      {
        kind: "update",
        table: "settings",
        rowId: row.$id,
        data: { valueJson: json, checksum: digestCanonical(json) },
      },
    ]);
    await expect(repositories(store).orders.settingsFor(order.$id)).rejects.toMatchObject(corrupt);
    await expect(repositories(store).reader.current()).rejects.toMatchObject(corrupt);
  });

  it("reports unreadable release bytes as corruption", async () => {
    const { store, order } = await ordered();
    const part = (await settingRows(store, "config.release"))[0]!;
    await store.commit([
      { kind: "update", table: "settings", rowId: part.$id, data: { valueJson: "not-json" } },
    ]);
    await rewriteActivation(store, 1, { releaseChecksum: digest("not-json") });
    await expect(repositories(store).orders.settingsFor(order.$id)).rejects.toMatchObject(corrupt);
  });

  it("refuses to roll back through an activation that records another checksum", async () => {
    const { repo, store } = await fixture({ forSale: true });
    await rollbackTo(repo, 1);
    await rewriteActivation(store, 2, { releaseChecksum: "0".repeat(64) });
    await expect(repo.previewRollback(2)).rejects.toMatchObject(corrupt);
  });

  it.each<[string, (content: StoredRelease & Entry) => void]>([
    ["a null flag", (c) => ((c.flags as unknown[])[0] = null)],
    ["an extra flag field", (c) => ((c.flags as Entry[])[0]!.note = "x")],
    ["a negative language revision", (c) => ((c.languages as Entry[])[0]!.rev = -1)],
    ["an extra provider field", (c) => ((c.providers as Entry[])[0]!.apiKey = "x")],
    ["an unknown section", (c) => (c.extra = [])],
  ])("refuses a release with %s", async (_name, damage) => {
    const { store } = await fixture({ forSale: true });
    await rewriteRelease(store, (c) => damage(c as StoredRelease & Entry));
    await expect(repositories(store).reader.current()).rejects.toMatchObject({
      detailCode: "config_invalid",
    });
  });

  it.each<["products" | "product_versions", string, Entry]>([
    ["product_versions", SYNTHETIC_PRODUCT_VERSION_ID, { languageCodes: "en" }],
    ["products", SYNTHETIC_PRODUCT_ID, { publishedVersionId: 123 }],
    ["product_versions", SYNTHETIC_PRODUCT_VERSION_ID, { priceMinor: null }],
    ["product_versions", SYNTHETIC_PRODUCT_VERSION_ID, { priceMinor: "0" }],
    ["product_versions", SYNTHETIC_PRODUCT_VERSION_ID, { currency: ["INR"] }],
  ])("does not silently drop a wrongly typed column in %s", async (table, rowId, data) => {
    const { repo, store } = await fixture({ forSale: true, publishSeed: false });
    // The memory store enforces column types, so the damage is applied on the way out.
    const damaged: RowStore = {
      get: (t, id) => store.get(t, id),
      commit: (ops) => store.commit(ops),
      async list(t, q) {
        const rows = await store.list(t, q);
        return t === table ? rows.map((r) => (r.$id === rowId ? { ...r, ...data } : r)) : rows;
      },
    } as RowStore;
    await expect(repositories(damaged).repo.preview({})).rejects.toMatchObject({
      detailCode: "config_invalid",
    });
    await expect(repo.preview({})).resolves.toBeDefined();
  });

  it("refuses a shadowed global source in place of the product override", async () => {
    const { repo, reader, orders } = await fixture({ forSale: true });
    const override = await reviewed(
      repo,
      "retry.jobs",
      { maxAttempts: 2, baseBackoffSeconds: 60, maxBackoffSeconds: 600 },
      { scope: "product", scopeId: SYNTHETIC_PRODUCT_ID },
    );
    await publish(repo, { include: [override.id] });
    const { order } = await orders.create(orderInput());
    const pins = (JSON.parse(order.snapshotJson) as { configuration: ConfigurationPins })
      .configuration;
    const global = (await repo.preview({})).content.sources.find(
      (s) => s.key === "retry.jobs" && s.scope === "global",
    )!;
    const swapped = pins.sources.map((s) =>
      s.id === override.id
        ? { id: global.id, version: global.version, checksum: global.checksum }
        : s,
    );
    await expect(
      reader.forPins(order.productId, { ...pins, sources: swapped }),
    ).rejects.toMatchObject(corrupt);
  });

  it("recovers a committed control write when a cleared column is read back as absent", async () => {
    const { store } = await fixture({ forSale: true, publishSeed: false });
    const sparse: RowStore = {
      async get(table, id) {
        const row = await store.get(table, id);
        if (!row) return row;
        return Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null)) as typeof row;
      },
      list: (t, q) => store.list(t, q),
      async commit(ops) {
        await store.commit(ops);
        throw new StoreError("unknown_outcome", "response lost");
      },
    };
    await expect(
      repositories(sparse).repo.setProvider(
        {
          providerKey: "extra-ai",
          kind: "ai",
          adapterKey: "mock-groq",
          mode: "disabled",
          config: {},
          spendCeilingMicros: 0,
          currency: "INR",
        },
        { expectedRev: null },
      ),
    ).resolves.toBeUndefined();
  });
});
