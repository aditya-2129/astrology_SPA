import { describe, expect, it } from "vitest";
import { StoreError, createFixedClock, createSeededIdSource } from "@arthaveda/core";
import {
  MemoryRowStore,
  buildSyntheticOrderInput,
  createJobsRepository,
  createOrdersRepository,
  createUsageRepository,
  rowToJob,
  type RowStore,
} from "@arthaveda/database";

const NOW = "2026-12-23T12:00:00.000Z";

describe("usage reservations and uncertain recovery (T-E14 to T-E17)", () => {
  it("creates a counter although answers are lost, never resets one, and gives up after three", async () => {
    const memory = new MemoryRowStore({ now: () => NOW });
    let failures = 2;
    let tries = 0;
    const store: RowStore = {
      get: (table, id) => memory.get(table, id),
      list: (table, query) => memory.list(table, query),
      async commit(operations) {
        tries += 1;
        if (failures <= 0) return memory.commit(operations);
        failures -= 1;
        throw new StoreError("unknown_outcome", "The connection broke");
      },
    };
    const usage = createUsageRepository(store);
    const input = {
      metric: "syn_api",
      period: "2026-12",
      unit: "count" as const,
      periodStart: "2026-12-01T00:00:00.000Z",
      periodEnd: "2026-12-31T23:59:59.000Z",
      hardLimit: 2,
    };
    const { $id: rowId } = await usage.ensureCounter(input);
    expect(tries).toBe(3);
    await memory.commit([
      { kind: "update", table: "usage_counters", rowId, data: { consumed: 2 } },
    ]);
    expect((await usage.ensureCounter(input)).consumed).toBe(2);
    failures = 9;
    await expect(usage.ensureCounter({ ...input, period: "2027-01" })).rejects.toThrow("broke");
    expect(tries).toBe(6);
  });

  it("reserves up to limit and refuses the next without calling the operation (T-E14)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const usage = createUsageRepository(store);
    const orders = createOrdersRepository({
      store,
      clock,
      idSource: createSeededIdSource("use-14"),
    });
    const jobs = createJobsRepository({ store, clock });

    const ctr = await usage.ensureCounter({
      metric: "syn_api",
      period: "2026-12",
      unit: "count",
      periodStart: "2026-12-01T00:00:00.000Z",
      periodEnd: "2026-12-31T23:59:59.000Z",
      hardLimit: 2,
    });

    await orders.createWithJob(buildSyntheticOrderInput("syn-use-key-000014"));
    let job = (await jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w1",
      leaseSeconds: 1080,
    }))!.job;

    job = await jobs.beginOperation({
      job,
      leaseOwner: "w1",
      operationKey: `${job.$id}:compose:op:1`,
      counterId: ctr.$id,
      amount: 2,
      effectiveLimit: 2,
    });
    expect((await usage.getById(ctr.$id))?.consumed).toBe(2);

    // Settle the first operation (consuming all 2 units) before attempting another reservation.
    job = await jobs.settleOperation({
      job,
      leaseOwner: "w1",
      counterId: ctr.$id,
      reservedAmount: 2,
      unusedAmount: 0,
      stage: "compose",
      checkpointJson: "{}",
      leaseSeconds: 1080,
    });

    let called = false;
    await expect(
      jobs
        .beginOperation({
          job,
          leaseOwner: "w1",
          operationKey: `${job.$id}:compose:op:2`,
          counterId: ctr.$id,
          amount: 1,
          effectiveLimit: 2,
        })
        .then(() => {
          called = true;
        }),
    ).rejects.toMatchObject({ code: "quota_exhausted" });
    expect(called).toBe(false);
    expect((await usage.getById(ctr.$id))?.consumed).toBe(2);
  });

  it("never exceeds limit under concurrent reservations (T-E15)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const usage = createUsageRepository(store);
    const orders = createOrdersRepository({
      store,
      clock,
      idSource: createSeededIdSource("use-15"),
    });
    const jobs = createJobsRepository({ store, clock });

    const ctr = await usage.ensureCounter({
      metric: "syn_conc",
      period: "2026-12",
      unit: "count",
      periodStart: "2026-12-01T00:00:00.000Z",
      periodEnd: "2026-12-31T23:59:59.000Z",
      hardLimit: 1,
    });

    await orders.createWithJob(buildSyntheticOrderInput("syn-use-key-000015a"));
    await orders.createWithJob(buildSyntheticOrderInput("syn-use-key-000015b"));
    const j1 = (await jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w1",
      leaseSeconds: 1080,
    }))!.job;
    const j2 = (await jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w2",
      leaseSeconds: 1080,
    }))!.job;

    const results = await Promise.allSettled([
      jobs.beginOperation({
        job: j1,
        leaseOwner: "w1",
        operationKey: "op:1",
        counterId: ctr.$id,
        amount: 1,
        effectiveLimit: 1,
      }),
      jobs.beginOperation({
        job: j2,
        leaseOwner: "w2",
        operationKey: "op:2",
        counterId: ctr.$id,
        amount: 1,
        effectiveLimit: 1,
      }),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled");
    const err = results.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(err).toHaveLength(1);
    expect((await usage.getById(ctr.$id))?.consumed).toBe(1);
  });

  it("holds for review after crash with pendingOperation and keeps reservation (T-E16)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const usage = createUsageRepository(store);
    const orders = createOrdersRepository({
      store,
      clock,
      idSource: createSeededIdSource("use-16"),
    });
    const jobs = createJobsRepository({ store, clock });

    const ctr = await usage.ensureCounter({
      metric: "syn_crash",
      period: "2026-12",
      unit: "count",
      periodStart: "2026-12-01T00:00:00.000Z",
      periodEnd: "2026-12-31T23:59:59.000Z",
      hardLimit: 5,
    });
    await orders.createWithJob(buildSyntheticOrderInput("syn-use-key-000016"));
    const j1 = (await jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w1",
      leaseSeconds: 60,
    }))!.job;
    await jobs.beginOperation({
      job: j1,
      leaseOwner: "w1",
      operationKey: "op:uncertain",
      counterId: ctr.$id,
      amount: 2,
      effectiveLimit: 5,
    });

    clock.advanceSeconds(120);
    const recovered = (await jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w2",
      leaseSeconds: 60,
    }))!;
    expect(recovered.heldForUncertainOperation).toBe(true);
    expect(recovered.job.status).toBe("review_hold");
    expect(recovered.job.lastErrorClass).toBe("uncertain");
    expect((await usage.getById(ctr.$id))?.consumed).toBe(2);
    expect((await orders.getById(recovered.job.orderId))?.status).toBe("review_hold");
  });

  it("settles only the unused part once (T-E17)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const usage = createUsageRepository(store);
    const orders = createOrdersRepository({
      store,
      clock,
      idSource: createSeededIdSource("use-17"),
    });
    const jobs = createJobsRepository({ store, clock });

    const ctr = await usage.ensureCounter({
      metric: "syn_settle",
      period: "2026-12",
      unit: "count",
      periodStart: "2026-12-01T00:00:00.000Z",
      periodEnd: "2026-12-31T23:59:59.000Z",
      hardLimit: 10,
    });
    await orders.createWithJob(buildSyntheticOrderInput("syn-use-key-000017"));
    let job = (await jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w1",
      leaseSeconds: 1080,
    }))!.job;
    job = await jobs.beginOperation({
      job,
      leaseOwner: "w1",
      operationKey: "op:settle",
      counterId: ctr.$id,
      amount: 5,
      effectiveLimit: 10,
    });
    job = await jobs.settleOperation({
      job,
      leaseOwner: "w1",
      counterId: ctr.$id,
      reservedAmount: 5,
      unusedAmount: 3,
      stage: "compose",
      checkpointJson: "{}",
      leaseSeconds: 1080,
    });
    expect((await usage.getById(ctr.$id))?.consumed).toBe(2);
    expect(job.pendingOperation).toBeUndefined();

    // Settling again fails and does not decrement twice
    const current = rowToJob((await store.get("jobs", job.$id))!);
    await expect(
      jobs.settleOperation({
        job: current,
        leaseOwner: "w1",
        counterId: ctr.$id,
        reservedAmount: 5,
        unusedAmount: 3,
        stage: "compose",
        checkpointJson: "{}",
        leaseSeconds: 1080,
      }),
    ).rejects.toMatchObject({ code: "invalid" });
    expect((await usage.getById(ctr.$id))?.consumed).toBe(2);
  });

  it("refuses releasing more than reservedAmount and retrying with pendingOperation holds for review (C4)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const usage = createUsageRepository(store);
    const orders = createOrdersRepository({
      store,
      clock,
      idSource: createSeededIdSource("use-c4"),
    });
    const jobs = createJobsRepository({ store, clock });

    const ctr = await usage.ensureCounter({
      metric: "syn_c4",
      period: "2026-12",
      unit: "count",
      periodStart: "2026-12-01T00:00:00.000Z",
      periodEnd: "2026-12-31T23:59:59.000Z",
      hardLimit: 10,
    });
    await orders.createWithJob(buildSyntheticOrderInput("syn-use-key-0000c4"));
    let job = (await jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w1",
      leaseSeconds: 1080,
    }))!.job;
    job = await jobs.beginOperation({
      job,
      leaseOwner: "w1",
      operationKey: "op:c4",
      counterId: ctr.$id,
      amount: 2,
      effectiveLimit: 10,
    });
    await expect(
      jobs.settleOperation({
        job,
        leaseOwner: "w1",
        counterId: ctr.$id,
        reservedAmount: 2,
        unusedAmount: 3,
        stage: "compose",
        checkpointJson: "{}",
        leaseSeconds: 1080,
      }),
    ).rejects.toMatchObject({ code: "invalid" });
    const held = await jobs.retry({
      job,
      leaseOwner: "w1",
      errorCode: "timeout",
      failureClass: "transient",
      nextActionAt: NOW,
    });
    expect(held.status).toBe("review_hold");
    expect(held.lastErrorClass).toBe("uncertain");
  });
});
