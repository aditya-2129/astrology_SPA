import { describe, expect, it } from "vitest";
import {
  SYNTHETIC_PRODUCT_ID,
  SYNTHETIC_PRODUCT_VERSION_ID,
  flagRowId,
  languageRowId,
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

const retry = (maxAttempts: number) => ({
  maxAttempts,
  baseBackoffSeconds: 60,
  maxBackoffSeconds: 600,
});
const attempts = (values: Record<string, unknown>) =>
  (values["retry.jobs"] as { maxAttempts: number }).maxAttempts;

describe("orders pinned to published configuration", () => {
  it("changes and rolls back a setting while earlier orders keep theirs", async () => {
    const { repo, orders, store } = await fixture({ forSale: true });
    const before = await orders.create(orderInput());
    const change = await reviewed(repo, "retry.jobs", retry(2));
    await publish(repo, { include: [change.id] });
    const during = await orders.create(orderInput());
    const back = await repo.previewRollback(1);
    await repo.rollback({
      toActivation: 1,
      expectedActivation: back.expectedActivation,
      approvedChecksum: back.checksum,
      idempotencyKey: nextKey(),
      actorId,
    });
    const after = await orders.create(orderInput());

    const made = [before, during, after];
    for (const [i, expected] of [5, 2, 5].entries()) {
      expect(attempts(await orders.settingsFor(made[i]!.order.$id))).toBe(expected);
      expect((await store.get("jobs", made[i]!.jobId))?.maxAttempts).toBe(expected);
      expect(made[i]!.order).toMatchObject({
        productVersionId: SYNTHETIC_PRODUCT_VERSION_ID,
        priceMinor: 0,
        currency: "INR",
      });
    }
    expect((await store.get("orders", before.order.$id))?.snapshotJson).toBe(
      before.order.snapshotJson,
    );
  });

  it("pins only identifiers, versions and checksums", async () => {
    const { orders } = await fixture({ forSale: true });
    const { order } = await orders.create(orderInput());
    const { configuration } = JSON.parse(order.snapshotJson) as {
      configuration: Record<string, unknown> & { sources: object[]; productVersion: object };
    };
    expect(Object.keys(configuration).sort()).toEqual([
      "activation",
      "productVersion",
      "releaseChecksum",
      "releaseNumber",
      "sources",
    ]);
    expect(Object.keys(configuration.productVersion).sort()).toEqual(["checksum", "id"]);
    expect(configuration.sources.length).toBeGreaterThan(0);
    for (const s of configuration.sources) {
      expect(Object.keys(s).sort()).toEqual(["checksum", "id", "version"]);
    }
  });

  it("answers a retry from the existing order, whatever is now published", async () => {
    const { repo, orders, store } = await fixture({ forSale: true });
    const input = orderInput();
    const first = await orders.create(input);
    const change = await reviewed(repo, "retry.jobs", retry(2));
    await publish(repo, { include: [change.id] });
    await repo.setFlag(
      { flagKey: "ordering.enabled", scope: "global", scopeId: "*", isEnabled: false },
      { expectedRev: 0, actorId },
    );

    const again = await orders.create(input);
    expect(again).toMatchObject({ replayed: true, jobId: first.jobId });
    expect(again.order).toEqual(first.order);
    for (const changed of [
      { ...input, languageCode: "hi" },
      { ...input, productId: "other" },
      { ...input, productVersionId: SYNTHETIC_PRODUCT_VERSION_ID },
    ]) {
      await expect(orders.create(changed)).rejects.toMatchObject({ code: "idempotency_mismatch" });
    }
    expect(await store.list("orders", {})).toHaveLength(1);
  });

  it("resolves a create conflict against a winner from an older release", async () => {
    const { repo, orders, store, reader } = await fixture({ forSale: true });
    const input = orderInput();
    const winner = await orders.create(input);
    const change = await reviewed(repo, "retry.jobs", retry(2));
    await publish(repo, { include: [change.id] });

    // The loser checks before the winner exists, then collides on create.
    let hidden = true;
    const racing: RowStore = {
      async get(table, id) {
        if (table === "orders" && hidden) {
          hidden = false;
          return null;
        }
        return store.get(table, id);
      },
      list: (t, q) => store.list(t, q),
      commit: (ops) => store.commit(ops),
    };
    const loser = repositories(racing).orders;
    await expect(loser.create(input)).resolves.toMatchObject({
      replayed: true,
      order: winner.order,
    });
    hidden = true;
    await expect(loser.create({ ...input, languageCode: "hi" })).rejects.toBeDefined();
    expect(await reader.current()).toMatchObject({ activation: 2 });
    expect(await store.list("jobs", {})).toHaveLength(1);
  });

  it("creates one order when identical requests run together", async () => {
    const { orders, store } = await fixture({ forSale: true });
    const input = orderInput();
    const results = await Promise.all([orders.create(input), orders.create(input)]);
    expect(results.map((r) => r.replayed).sort()).toEqual([false, true]);
    expect(await store.list("orders", {})).toHaveLength(1);
  });

  it("refreshes another reader's cache on publish", async () => {
    const { repo, store } = await fixture({ forSale: true });
    const other = repositories(store).reader;
    const read = async () => (await other.publicView()).settings["site.notice"];
    const first = await read();
    const change = await reviewed(repo, "site.notice", "seen at once", { isPublic: true });
    expect(await read()).toBe(first);
    await publish(repo, { include: [change.id] });
    expect(await read()).toBe("seen at once");
  });
});

describe("emergency disables and fail-closed behaviour", () => {
  const off = { isEnabled: false } as const;

  it.each([
    ["global", "*"],
    ["product", SYNTHETIC_PRODUCT_ID],
    ["language", "en"],
  ])("a live %s flag stops new orders without a publish", async (scope, scopeId) => {
    const { repo, orders, store } = await fixture({ forSale: true });
    const flag = { flagKey: "ordering.enabled", scope, scopeId };
    const existing = await store.get("feature_flags", flagRowId(flag));
    await repo.setFlag({ ...flag, ...off }, { expectedRev: existing ? 0 : null, actorId });
    await expect(orders.create(orderInput())).rejects.toMatchObject({
      detailCode: "config_refused",
    });
    expect(await store.list("orders", {})).toHaveLength(0);
  });

  it("cannot loosen a restriction frozen in the release", async () => {
    const { repo, orders } = await fixture({ forSale: true, publishSeed: false }).then(
      async (f) => {
        await f.repo.setFlag(
          { flagKey: "ordering.enabled", scope: "global", scopeId: "*", isEnabled: false },
          { expectedRev: 0, actorId },
        );
        await publish(f.repo, { include: f.seeded.awaitingPublish });
        return f;
      },
    );
    await repo.setFlag(
      { flagKey: "ordering.enabled", scope: "global", scopeId: "*", isEnabled: true },
      { expectedRev: 1, actorId },
    );
    await expect(orders.create(orderInput())).rejects.toMatchObject({
      detailCode: "config_refused",
    });
  });

  it("tightens languages, providers, products and versions from live rows", async () => {
    const { repo, orders, reader, store } = await fixture({ forSale: true });
    const input = () => ({ productId: SYNTHETIC_PRODUCT_ID, languageCode: "en" });
    expect((await reader.forNewOrder(input())).providers.map((p) => p.mode)).toContain("mock");

    const astrology = (await reader.current()).content.providers.find(
      (p) => p.providerKey === "astrologyapi",
    )!;
    const { rev, ...provider } = astrology;
    await repo.setProvider({ ...provider, mode: "disabled" }, { expectedRev: rev });
    expect((await reader.forNewOrder(input())).providers.every((p) => p.mode === "disabled")).toBe(
      true,
    );

    const row = (await store.get("languages", languageRowId("en")))!;
    const { rev: _rev, ...english } = (await reader.current()).content.languages.find(
      (l) => l.code === "en",
    )!;
    void _rev;
    await repo.setLanguage({ ...english, status: "disabled" }, { expectedRev: Number(row.rev) });
    await expect(orders.create(orderInput())).rejects.toMatchObject({
      detailCode: "config_refused",
    });
    expect((await reader.publicView()).settings["language.policy"]).toBeUndefined();

    for (const [table, id, status] of [
      ["products", SYNTHETIC_PRODUCT_ID, "paused"],
      ["product_versions", SYNTHETIC_PRODUCT_VERSION_ID, "retired"],
    ] as const) {
      const fresh = await fixture({ forSale: true });
      await fresh.store.commit([{ kind: "update", table, rowId: id, data: { status } }]);
      await expect(fresh.orders.create(orderInput())).rejects.toMatchObject({
        detailCode: "config_refused",
      });
    }
  });

  it("refuses new orders when configuration cannot be read or is missing", async () => {
    const unpublished = await fixture({ forSale: true, publishSeed: false });
    await expect(unpublished.orders.create(orderInput())).rejects.toMatchObject({
      code: "unavailable",
    });

    const { store, reader } = await fixture({ forSale: true });
    await reader.current();
    for (const table of ["settings", "feature_flags", "languages", "service_providers"]) {
      const broken: RowStore = {
        get: (t, id) => store.get(t, id),
        list: async (t, q) => {
          if (t === table) throw new Error("outage");
          return store.list(t, q);
        },
        commit: (ops) => store.commit(ops),
      };
      await expect(repositories(broken).orders.create(orderInput())).rejects.toThrow("outage");
    }
    expect(await store.list("orders", {})).toHaveLength(0);
  });

  it("refuses a tampered release", async () => {
    const { store, orders } = await fixture({ forSale: true });
    const part = (await settingRows(store, "config.release"))[0]!;
    await store.commit([
      {
        kind: "update",
        table: "settings",
        rowId: part.$id,
        data: { valueJson: String(part.valueJson).replace('"mock"', '"live"') },
      },
    ]);
    await expect(orders.create(orderInput())).rejects.toMatchObject({
      detailCode: "config_corrupt",
    });
  });
});
