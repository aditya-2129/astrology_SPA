import { describe, expect, it } from "vitest";
import { canonicalJson, digest, digestCanonical } from "@arthaveda/core";
import {
  SYNTHETIC_PRODUCT_ID,
  buildSyntheticOrderInput,
  createOrdersRepository,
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

/** Counts reads of release parts, which only an uncached release needs. */
function countingStore(store: RowStore) {
  const counts = { parts: 0 };
  const wrapped: RowStore = {
    async get(table, id) {
      const row = await store.get(table, id);
      if (row?.settingKey === "config.release") counts.parts += 1;
      return row;
    },
    list: (t, q) => store.list(t, q),
    commit: (ops) => store.commit(ops),
  };
  return { counts, store: wrapped };
}

describe("cached releases", () => {
  it("cannot be changed through any returned value", async () => {
    const { reader } = await fixture({ forSale: true });
    const current = await reader.current();
    const original = canonicalJson(current.content);
    const order = await reader.forNewOrder({
      productId: SYNTHETIC_PRODUCT_ID,
      languageCode: "en",
    });

    const attacks: (() => unknown)[] = [
      () => Object.assign(current.content, { flags: [] }),
      () => (current.content.providers as unknown[]).push({}),
      () => Object.assign(current.content.providers[0]!.config as object, { timeoutMs: 1 }),
      () => Object.assign(current.content.defaults, { "site.notice": "changed" }),
      () => Object.assign(order.version, { priceMinor: 99 }),
      () => (order.version.languageCodes as string[]).push("hi"),
      () => Object.assign(order.providers[0]!.config as object, { timeoutMs: 1 }),
    ];
    for (const attack of attacks) expect(attack).toThrow(TypeError);

    // Resolved values are private copies: changing them is harmless.
    (order.values["retry.jobs"] as { maxAttempts: number }).maxAttempts = 1;
    Object.assign(current, { checksum: "changed" });

    const again = await reader.current();
    expect(canonicalJson(again.content)).toBe(original);
    expect(again.checksum).not.toBe("changed");
  });

  it("reads a historical release from the store once", async () => {
    const { repo, orders, store } = await fixture({ forSale: true });
    const first = await orders.create(orderInput());
    const change = await reviewed(repo, "site.notice", "newer");
    await publish(repo, { include: [change.id] });

    const counted = countingStore(store);
    const fresh = repositories(counted.store).orders;
    const values = await fresh.settingsFor(first.order.$id);
    const reads = counted.counts.parts;
    expect(reads).toBeGreaterThan(0);
    (values["retry.jobs"] as { maxAttempts: number }).maxAttempts = 1;

    const again = await fresh.settingsFor(first.order.$id);
    expect(counted.counts.parts).toBe(reads);
    expect((again["retry.jobs"] as { maxAttempts: number }).maxAttempts).toBe(5);
  });

  it("refuses an unacceptable release even when its checksum matches", async () => {
    const { store, repo } = await fixture({ forSale: true });
    const [head] = await repo.history();
    const part = (await settingRows(store, "config.release"))[0]!;
    const activation = (await settingRows(store, "config.activation"))[0]!;
    expect(head!.parts).toBe(1);
    const content = JSON.parse(String(part.valueJson)) as { defaults: Record<string, unknown> };
    delete content.defaults["spend.policy"];
    const json = canonicalJson(content);
    const record = canonicalJson({ ...head, releaseChecksum: digest(json) });
    await store.commit([
      { kind: "update", table: "settings", rowId: part.$id, data: { valueJson: json } },
      {
        kind: "update",
        table: "settings",
        rowId: activation.$id,
        data: { valueJson: record, checksum: digestCanonical(record) },
      },
    ]);

    const fresh = repositories(store);
    await expect(fresh.reader.current()).rejects.toMatchObject({ detailCode: "config_invalid" });
    await expect(fresh.orders.create(orderInput())).rejects.toMatchObject({
      detailCode: "config_invalid",
    });
  });
});

describe("order snapshots", () => {
  it("hold only identifiers, versions and checksums", async () => {
    const { orders } = await fixture({ forSale: true });
    const input = orderInput();
    const { order } = await orders.create(input);
    const snapshot = JSON.parse(order.snapshotJson) as Record<string, object>;
    expect(Object.keys(snapshot).sort()).toEqual([
      "configuration",
      "content",
      "definitions",
      "productId",
      "productVersionId",
      "request",
    ]);
    expect(snapshot.request).toEqual({
      digest: digestCanonical({
        productId: input.productId,
        productVersionId: null,
        languageCode: input.languageCode,
      }),
    });
    expect(order.snapshotJson).not.toMatch(/label|name|subject/i);
    expect(order.snapshotChecksum).toBe(digest(order.snapshotJson));
  });

  it("refuses to use a snapshot that no longer matches its checksum", async () => {
    const { orders, store } = await fixture({ forSale: true });
    const input = orderInput();
    const { order } = await orders.create(input);
    await store.commit([
      {
        kind: "update",
        table: "orders",
        rowId: order.$id,
        data: { snapshotJson: order.snapshotJson.replace('"activation":1', '"activation":2') },
      },
    ]);
    const corrupt = { detailCode: "snapshot_corrupt" };
    await expect(orders.settingsFor(order.$id)).rejects.toMatchObject(corrupt);
    await expect(orders.create(input)).rejects.toMatchObject(corrupt);
  });

  it("refuses a pin that does not match the pinned release", async () => {
    const { orders, reader } = await fixture({ forSale: true });
    const { order } = await orders.create(orderInput());
    const { configuration } = JSON.parse(order.snapshotJson) as {
      configuration: Parameters<typeof reader.forPins>[1];
    };
    await expect(
      reader.forPins(order.productId, {
        ...configuration,
        productVersion: { ...configuration.productVersion, checksum: "other" },
      }),
    ).rejects.toMatchObject({ detailCode: "config_corrupt" });
  });

  it("leaves legacy synthetic orders replayable and unpinned", async () => {
    const { orders, store } = await fixture({ forSale: true });
    const legacy = createOrdersRepository({ store });
    const input = buildSyntheticOrderInput(nextKey("legacy"));
    const { order } = await legacy.createWithJob(input);
    await expect(legacy.createWithJob(input)).resolves.toMatchObject({ replayed: true });
    await expect(orders.settingsFor(order.$id)).rejects.toMatchObject({ code: "not_found" });
    await expect(orders.create(orderInput(input.idempotencyKey))).rejects.toMatchObject({
      code: "idempotency_mismatch",
    });
  });
});

describe("publication", () => {
  it("still publishes and rolls back with strict validation", async () => {
    const { repo } = await fixture({ forSale: true });
    const change = await reviewed(repo, "report.rules", [
      { field: "a", operator: "in", value: ["x"] },
    ]);
    await publish(repo, { include: [change.id] });
    const back = await repo.previewRollback(1);
    await expect(
      repo.rollback({
        toActivation: 1,
        expectedActivation: back.expectedActivation,
        approvedChecksum: back.checksum,
        idempotencyKey: nextKey(),
        actorId,
      }),
    ).resolves.toMatchObject({ activation: 3 });
  });
});
