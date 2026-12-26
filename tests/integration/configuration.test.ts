import { describe, expect, it } from "vitest";
import { StoreError, rowIdFrom } from "@arthaveda/core";
import {
  MAX_RELEASE_PARTS,
  MemoryRowStore,
  PART_SIZE,
  SYNTHETIC_PRODUCT_ID,
  scopedStore,
  type RowStore,
} from "@arthaveda/database";
import {
  readLedgerEntries,
  seedConfiguration,
  seedSyntheticFixtures,
} from "@arthaveda/infrastructure";
import { actorId, fixture, nextKey, publish, repositories, reviewed } from "./config-fixture.ts";
import { publishedDefinitions } from "./published-fixture.ts";

const notice = async (reader: ReturnType<typeof repositories>["reader"]) =>
  (await reader.publicView()).settings["site.notice"];

const rows = (store: MemoryRowStore, table: string) =>
  Object.values(store.snapshot().tables[table] ?? {});

describe("configuration workflows", () => {
  it("moves a setting through draft, review and publish without leaking early", async () => {
    const { repo, reader } = await fixture();
    const before = await notice(reader);
    const draft = await repo.createDraft({
      scope: "global",
      scopeId: "*",
      key: "site.notice",
      value: "first text",
      isPublic: true,
      actorId,
    });
    expect(draft).toMatchObject({ status: "draft", version: 2 });
    await expect(repo.preview({ include: [draft.id] })).rejects.toMatchObject({
      code: "invalid_transition",
    });

    const edited = await repo.updateDraft({
      id: draft.id,
      expectedRev: draft.rev,
      value: "second text",
      actorId,
    });
    await expect(
      repo.updateDraft({ id: draft.id, expectedRev: draft.rev, value: "lost", actorId }),
    ).rejects.toMatchObject({ code: "stale" });
    const submitted = await repo.submitForReview({
      id: draft.id,
      expectedRev: edited.rev,
      actorId,
    });
    await expect(
      repo.updateDraft({ id: draft.id, expectedRev: submitted.rev, value: "late", actorId }),
    ).rejects.toMatchObject({ code: "invalid_transition" });
    expect(await notice(reader)).toBe(before);

    await publish(repo, { include: [draft.id] });
    expect(await notice(reader)).toBe("second text");
    expect((await repo.getRevision(draft.id)).status).toBe("published");
  });

  it("applies product and version overrides and removes them again", async () => {
    const { repo, reader } = await fixture();
    const product = await reviewed(repo, "site.notice", "product text", {
      scope: "product",
      scopeId: SYNTHETIC_PRODUCT_ID,
      isPublic: true,
    });
    await publish(repo, { include: [product.id] });
    const target = { productId: SYNTHETIC_PRODUCT_ID };
    expect((await reader.publicView(target)).settings["site.notice"]).toBe("product text");
    expect(await notice(reader)).not.toBe("product text");

    await publish(repo, {
      remove: [{ scope: "product", scopeId: SYNTHETIC_PRODUCT_ID, key: "site.notice" }],
    });
    expect((await reader.publicView(target)).settings["site.notice"]).not.toBe("product text");
  });

  it("requires the approved checksum and the reviewed activation", async () => {
    const { repo, reader } = await fixture();
    const change = await reviewed(repo, "limits.familyProfiles", 7);
    const preview = await repo.preview({ include: [change.id] });
    const approval = {
      include: [change.id],
      expectedActivation: preview.expectedActivation,
      approvedChecksum: preview.checksum,
      actorId,
    };

    await expect(
      repo.publish({ ...approval, approvedChecksum: "0".repeat(64), idempotencyKey: nextKey() }),
    ).rejects.toMatchObject({ code: "stale" });
    // A mutable input changed after the preview.
    await repo.setFlag(
      { flagKey: "ai.writing", scope: "global", scopeId: "*", isEnabled: true },
      { expectedRev: 0, actorId },
    );
    await expect(repo.publish({ ...approval, idempotencyKey: nextKey() })).rejects.toMatchObject({
      code: "stale",
    });
    expect((await reader.current()).activation).toBe(1);
    expect((await repo.getRevision(change.id)).status).toBe("in_review");
  });

  it("is idempotent and rejects a reused key with a different request", async () => {
    const { repo } = await fixture();
    const change = await reviewed(repo, "limits.familyProfiles", 7);
    const preview = await repo.preview({ include: [change.id] });
    const request = {
      include: [change.id],
      expectedActivation: preview.expectedActivation,
      approvedChecksum: preview.checksum,
      idempotencyKey: nextKey(),
      actorId,
    };
    const first = await repo.publish(request);
    const again = await repo.publish(request);
    expect(again).toEqual({ ...first, replayed: true });
    await expect(repo.publish({ ...request, include: [] })).rejects.toMatchObject({
      code: "idempotency_mismatch",
    });
    expect((await repo.history()).map((a) => a.activation)).toEqual([2, 1]);
  });

  it("lets one of two concurrent publishers win and leaves no partial release", async () => {
    const { repo, store } = await fixture();
    const a = await reviewed(repo, "limits.familyProfiles", 7);
    const b = await reviewed(repo, "commerce.maxPriceMinor", 900);
    const [pa, pb] = [
      await repo.preview({ include: [a.id] }),
      await repo.preview({ include: [b.id] }),
    ];
    const releaseRows = () =>
      rows(store, "settings").filter((r) => r.settingKey === "config.release").length;
    const before = releaseRows();
    const results = await Promise.allSettled(
      [[a, pa] as const, [b, pb] as const].map(([change, preview]) =>
        repo.publish({
          include: [change.id],
          expectedActivation: preview.expectedActivation,
          approvedChecksum: preview.checksum,
          idempotencyKey: nextKey(),
          actorId,
        }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { code: "stale" },
    });
    expect(releaseRows()).toBe(before + 1);
    const statuses = [
      (await repo.getRevision(a.id)).status,
      (await repo.getRevision(b.id)).status,
    ].sort();
    expect(statuses).toEqual(["in_review", "published"]);
  });

  it.each([
    ["before", "unavailable"],
    ["during_unapplied", "unknown_outcome"],
    ["during_applied", "unknown_outcome"],
    ["after_applied", "unknown_outcome"],
  ] as const)("publishes exactly once through a %s fault", async (phase, code) => {
    const { repo, store } = await fixture();
    const change = await reviewed(repo, "limits.familyProfiles", 7);
    const preview = await repo.preview({ include: [change.id] });
    const request = {
      include: [change.id],
      expectedActivation: preview.expectedActivation,
      approvedChecksum: preview.checksum,
      idempotencyKey: nextKey(),
      actorId,
    };
    let fail = true;
    const applied = phase === "during_applied" || phase === "after_applied";
    const flaky: RowStore = {
      get: (t, id) => store.get(t, id),
      list: (t, q) => store.list(t, q),
      async commit(operations) {
        if (!fail) return store.commit(operations);
        fail = false;
        if (applied) await store.commit(operations);
        throw new StoreError(code, "injected");
      },
    };
    const attempt = repositories(flaky).repo.publish(request);
    if (phase === "before") {
      await expect(attempt).rejects.toMatchObject({ code: "unavailable" });
      await repositories(flaky).repo.publish(request);
    } else {
      await expect(attempt).resolves.toMatchObject({ activation: 2 });
    }
    expect((await repo.history()).map((a) => a.activation)).toEqual([2, 1]);
  });

  it("rolls back by appending, and refuses a release with a retired revision", async () => {
    const { repo, reader } = await fixture();
    const original = await notice(reader);
    const change = await reviewed(repo, "site.notice", "temporary", { isPublic: true });
    const second = await publish(repo, { include: [change.id] });

    const back = await repo.previewRollback(1);
    const request = {
      toActivation: 1,
      expectedActivation: back.expectedActivation,
      approvedChecksum: back.checksum,
      idempotencyKey: nextKey(),
      actorId,
    };
    await expect(repo.rollback(request)).resolves.toMatchObject({
      activation: 3,
      releaseNumber: 1,
    });
    await expect(repo.rollback(request)).resolves.toMatchObject({ activation: 3, replayed: true });
    expect(await notice(reader)).toBe(original);

    const current = await repo.getRevision(change.id);
    await repo.retire({
      id: change.id,
      expectedRev: current.rev,
      expectedActivation: 3,
      idempotencyKey: nextKey(),
      actorId,
    });
    await expect(repo.previewRollback(second.activation)).rejects.toMatchObject({
      code: "invalid_transition",
    });
    await expect(repo.preview({ include: [change.id] })).rejects.toMatchObject({
      code: "invalid_transition",
    });
    expect((await repo.history({ limit: 2 })).map((a) => a.kind)).toEqual(["retire", "rollback"]);
    expect((await repo.history({ before: 3 })).map((a) => a.activation)).toEqual([2, 1]);
  });

  it("refuses to retire a revision in the active release", async () => {
    const { repo, seeded } = await fixture();
    const active = await repo.getRevision(seeded.awaitingPublish[0]!);
    await expect(
      repo.retire({
        id: active.id,
        expectedRev: active.rev,
        expectedActivation: 1,
        idempotencyKey: nextKey(),
        actorId,
      }),
    ).rejects.toMatchObject({ code: "invalid_transition" });
  });

  it("never exposes system or reserved rows to the workflows", async () => {
    const { repo, store } = await fixture();
    for (const key of ["config.release", "config.activation", "migration:0001-bootstrap"]) {
      await expect(
        repo.createDraft({ scope: "global", scopeId: "*", key, value: {}, actorId }),
      ).rejects.toMatchObject({ code: "invalid" });
    }
    await expect(repo.getRevision(rowIdFrom("set_", "config-activation:1"))).rejects.toMatchObject({
      code: "not_found",
    });
    const reserved = rows(store, "settings").filter((r) =>
      String(r.settingKey).startsWith("config."),
    );
    expect(reserved.every((r) => r.scope === "global" && r.isPublic === false)).toBe(true);
    expect(await readLedgerEntries(store)).toEqual([]);
  });

  it("works within the configuration identity's table permissions", async () => {
    const store = new MemoryRowStore();
    await seedSyntheticFixtures(store);
    const scoped = scopedStore(store, "config_admin");
    const { awaitingPublish } = await seedConfiguration(scoped);
    await publish(repositories(scoped).repo, { include: awaitingPublish });
    await expect(scoped.list("orders", {})).rejects.toMatchObject({ code: "forbidden_table" });
    await expect(scopedStore(store, "report_engine").list("settings", {})).rejects.toMatchObject({
      code: "forbidden_table",
    });
  });
});

describe("size bounds and pagination", () => {
  async function addVersions(store: MemoryRowStore, count: number) {
    const { ids } = await publishedDefinitions(store);
    const template = (await store.get("product_versions", "syn-version-dhan-yog-v1"))!;
    const { $id, $sequence, $createdAt, $updatedAt, ...data } = template;
    void [$id, $sequence, $createdAt, $updatedAt];
    for (let start = 0; start < count; start += 100) {
      await store.commit(
        Array.from({ length: Math.min(100, count - start) }, (_, i) => ({
          kind: "create" as const,
          table: "product_versions" as const,
          rowId: `bulk-version-${start + i}`,
          data: { ...data, ...ids, version: start + i + 2 },
        })),
      );
    }
  }

  it("reads every page of dependencies and splits a large release into parts", async () => {
    // Only a first release takes the catalogue from the rows.
    const { repo, reader, store, seeded } = await fixture({ publishSeed: false });
    await addVersions(store, 250);
    const result = await publish(repo, { include: seeded.awaitingPublish });
    const loaded = await reader.current();
    expect(loaded.content.productVersions).toHaveLength(251);
    const parts = rows(store, "settings").filter(
      (r) => r.settingKey === "config.release" && Math.floor(Number(r.version) / 32) === 1,
    );
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((r) => String(r.valueJson).length <= PART_SIZE)).toBe(true);
    expect((await repositories(store).reader.current()).checksum).toBe(result.checksum);
  });

  it("rejects a release over the size bound without writing anything", async () => {
    const { repo, store } = await fixture({ publishSeed: false });
    await addVersions(store, (MAX_RELEASE_PARTS * PART_SIZE) / 200);
    const writes = store.writeCount;
    await expect(repo.preview({})).rejects.toMatchObject({ code: "limit" });
    expect(store.writeCount).toBe(writes);
  });

  it("limits the revisions in one publish", async () => {
    const { repo } = await fixture();
    const include = Array.from({ length: 41 }, (_, i) => `set_${i}`);
    await expect(repo.preview({ include })).rejects.toMatchObject({ code: "limit" });
  });
});
