import { describe, expect, it } from "vitest";
import { createFixedClock, createSeededIdSource } from "@arthaveda/core";
import {
  MemoryRowStore,
  buildSyntheticOrderInput,
  createOrdersRepository,
} from "@arthaveda/database";

const NOW = "2026-12-23T12:00:00.000Z";

describe("orders repository (T-E1 to T-E5)", () => {
  it("creates order and initial job atomically or neither exists (T-E1)", async () => {
    const clock = createFixedClock(NOW);
    const failStore = new MemoryRowStore({
      now: () => clock.nowIso(),
      faultPlan: [{ commitNumber: 1, phase: "before", code: "unavailable" }],
    });
    const orders = createOrdersRepository({
      store: failStore,
      clock,
      idSource: createSeededIdSource("ord-1"),
    });
    await expect(
      orders.createWithJob(buildSyntheticOrderInput("syn-key-00000001")),
    ).rejects.toMatchObject({
      code: "unavailable",
    });
    expect(await failStore.list("orders", {})).toEqual([]);
    expect(await failStore.list("jobs", {})).toEqual([]);

    const okStore = new MemoryRowStore({ now: () => clock.nowIso() });
    const okOrders = createOrdersRepository({
      store: okStore,
      clock,
      idSource: createSeededIdSource("ord-1"),
    });
    const res = await okOrders.createWithJob(buildSyntheticOrderInput("syn-key-00000001"));
    expect(res.replayed).toBe(false);
    expect(res.order.status).toBe("queued");
    expect(await okStore.get("jobs", res.jobId)).not.toBeNull();
  });

  it("replays same key + request without a second job or token (T-E2)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const orders = createOrdersRepository({
      store,
      clock,
      idSource: createSeededIdSource("ord-2"),
    });
    const input = buildSyntheticOrderInput("syn-key-00000002");
    const first = await orders.createWithJob(input);
    const second = await orders.createWithJob(input);
    expect(second.replayed).toBe(true);
    expect(second.order.$id).toBe(first.order.$id);
    expect(await store.list("orders", {})).toHaveLength(1);
    expect(await store.list("jobs", {})).toHaveLength(1);
    expect(await store.list("access_tokens", {})).toHaveLength(0);
  });

  it("returns idempotency_mismatch for same key with different request (T-E3)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const orders = createOrdersRepository({
      store,
      clock,
      idSource: createSeededIdSource("ord-3"),
    });
    await orders.createWithJob(
      buildSyntheticOrderInput("syn-key-00000003", { languageCode: "en" }),
    );
    await expect(
      orders.createWithJob(buildSyntheticOrderInput("syn-key-00000003", { languageCode: "hi" })),
    ).rejects.toMatchObject({ code: "idempotency_mismatch" });
  });

  it("retries order number collision at most 3 times (T-E4)", async () => {
    const clock = createFixedClock(NOW);
    const failStore = new MemoryRowStore({
      now: () => clock.nowIso(),
      faultPlan: [
        { commitNumber: 1, phase: "before", code: "conflict" },
        { commitNumber: 2, phase: "before", code: "conflict" },
        { commitNumber: 3, phase: "before", code: "conflict" },
        { commitNumber: 4, phase: "before", code: "conflict" },
      ],
    });
    const orders = createOrdersRepository({
      store: failStore,
      clock,
      idSource: createSeededIdSource("ord-4"),
    });
    await expect(
      orders.createWithJob(buildSyntheticOrderInput("syn-key-00000004")),
    ).rejects.toMatchObject({
      code: "conflict",
    });

    const succeedOn4th = new MemoryRowStore({
      now: () => clock.nowIso(),
      faultPlan: [
        { commitNumber: 1, phase: "before", code: "conflict" },
        { commitNumber: 2, phase: "before", code: "conflict" },
        { commitNumber: 3, phase: "before", code: "conflict" },
      ],
    });
    const orders2 = createOrdersRepository({
      store: succeedOn4th,
      clock,
      idSource: createSeededIdSource("ord-4b"),
    });
    const ok = await orders2.createWithJob(buildSyntheticOrderInput("syn-key-00000004b"));
    expect(ok.replayed).toBe(false);
  });

  it("recovers from unknown commit whether or not the write applied (T-E5)", async () => {
    const clock = createFixedClock(NOW);

    // Applied before error -> read back returns replay
    const appliedStore = new MemoryRowStore({
      now: () => clock.nowIso(),
      faultPlan: [{ commitNumber: 1, phase: "during_applied", code: "unknown_outcome" }],
    });
    const orders1 = createOrdersRepository({
      store: appliedStore,
      clock,
      idSource: createSeededIdSource("ord-5a"),
    });
    const r1 = await orders1.createWithJob(buildSyntheticOrderInput("syn-key-00000005a"));
    expect(r1.replayed).toBe(true);
    expect(await appliedStore.list("orders", {})).toHaveLength(1);
    expect(await appliedStore.list("jobs", {})).toHaveLength(1);

    // Not applied -> read back finds nothing -> retries and succeeds
    const unappliedStore = new MemoryRowStore({
      now: () => clock.nowIso(),
      faultPlan: [{ commitNumber: 1, phase: "during_unapplied", code: "unknown_outcome" }],
    });
    const orders2 = createOrdersRepository({
      store: unappliedStore,
      clock,
      idSource: createSeededIdSource("ord-5b"),
    });
    const r2 = await orders2.createWithJob(buildSyntheticOrderInput("syn-key-00000005b"));
    expect(r2.replayed).toBe(false);
    expect(await unappliedStore.list("orders", {})).toHaveLength(1);
    expect(await unappliedStore.list("jobs", {})).toHaveLength(1);
  });
});
