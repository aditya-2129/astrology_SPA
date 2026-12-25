import { describe, expect, it } from "vitest";
import { StoreError } from "@arthaveda/core";
import {
  SYNTHETIC_PRODUCT_ID,
  SYNTHETIC_PRODUCT_VERSION_ID,
  type RowOperation,
  type RowStore,
} from "@arthaveda/database";
import { loadConfigurationSeed } from "@arthaveda/infrastructure";
import {
  actorId,
  fixture,
  nextKey,
  orderInput,
  publish,
  repositories,
  reviewed,
} from "./config-fixture.ts";

/** The first commit reports an unknown outcome and lands only before the next commit. */
function lateApply(store: RowStore): RowStore {
  let held: readonly RowOperation[] | undefined;
  let first = true;
  return {
    get: (t, id) => store.get(t, id),
    list: (t, q) => store.list(t, q),
    async commit(operations) {
      if (first) {
        first = false;
        held = operations;
        throw new StoreError("unknown_outcome", "injected");
      }
      if (held) {
        const late = held;
        held = undefined;
        await store.commit(late);
      }
      return store.commit(operations);
    },
  };
}

const draftInput = {
  scope: "global",
  scopeId: "*",
  key: "limits.familyProfiles",
  value: 8,
  actorId,
} as const;

describe("late writes", () => {
  it("creates one draft when the first write lands late", async () => {
    const { store } = await fixture();
    const created = await repositories(lateApply(store)).repo.createDraft(draftInput);
    expect(created.version).toBe(2);
    const versions = (await store.list("settings", { limit: 100 })).filter(
      (r) => r.settingKey === "limits.familyProfiles",
    );
    expect(versions).toHaveLength(2);
  });

  it("publishes once when the first write lands late", async () => {
    const { repo, store } = await fixture();
    const change = await reviewed(repo, "limits.familyProfiles", 8);
    const result = await publish(repositories(lateApply(store)).repo, { include: [change.id] });
    expect(result.activation).toBe(2);
    expect((await repo.history()).map((a) => a.activation)).toEqual([2, 1]);
  });

  it("creates one order when the first write lands late", async () => {
    const { store } = await fixture({ forSale: true });
    const made = await repositories(lateApply(store)).orders.create(orderInput());
    expect(made.order.status).toBe("queued");
    expect(await store.list("orders", {})).toHaveLength(1);
    expect(await store.list("jobs", {})).toHaveLength(1);
  });
});

describe("concurrent changes", () => {
  it("never activates a revision that a concurrent retire wins", async () => {
    const { repo, reader } = await fixture();
    const change = await reviewed(repo, "limits.familyProfiles", 8);
    const preview = await repo.preview({ include: [change.id] });
    const results = await Promise.allSettled([
      repo.publish({
        include: [change.id],
        expectedActivation: 1,
        approvedChecksum: preview.checksum,
        idempotencyKey: nextKey(),
        actorId,
      }),
      repo.retire({
        id: change.id,
        expectedRev: change.rev,
        expectedActivation: 1,
        idempotencyKey: nextKey(),
        actorId,
      }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const active = (await reader.current()).content.sources.some((s) => s.id === change.id);
    expect((await repo.getRevision(change.id)).status).toBe(active ? "published" : "retired");
  });

  it("lets one of a draft edit and a submit win", async () => {
    const { repo } = await fixture();
    const draft = await repo.createDraft(draftInput);
    const results = await Promise.allSettled([
      repo.updateDraft({ id: draft.id, expectedRev: 0, value: 9, actorId }),
      repo.submitForReview({ id: draft.id, expectedRev: 0, actorId }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const after = await repo.getRevision(draft.id);
    expect(after.rev).toBe(1);
    expect([after.status, after.value]).toSatisfy((got: unknown) =>
      ['["draft",9]', '["in_review",8]'].includes(JSON.stringify(got)),
    );
  });

  it("cannot build a fallback cycle from two concurrent language writes", async () => {
    const { repo, reader } = await fixture();
    const byCode = new Map(loadConfigurationSeed().languages.map((l) => [l.code, l]));
    // mr already falls back to hi. Point gu and pa at each other.
    const results = await Promise.allSettled([
      repo.setLanguage({ ...byCode.get("gu")!, fallbackCode: "pa" }, { expectedRev: 0 }),
      repo.setLanguage({ ...byCode.get("pa")!, fallbackCode: "gu" }, { expectedRev: 0 }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expect(repo.preview({})).resolves.toBeDefined();
    expect((await reader.current()).activation).toBe(1);
  });

  it.each([
    ["products", SYNTHETIC_PRODUCT_ID],
    ["product_versions", SYNTHETIC_PRODUCT_VERSION_ID],
  ] as const)("refuses to roll back onto a retired row in %s", async (table, rowId) => {
    const { repo, store } = await fixture();
    await store.commit([{ kind: "update", table, rowId, data: { status: "retired" } }]);
    await expect(repo.previewRollback(1)).rejects.toMatchObject({ code: "invalid_transition" });
  });
});
