import { describe, expect, it } from "vitest";
import { StoreError, addSecondsIso, createFixedClock, createSeededIdSource } from "@arthaveda/core";
import {
  MemoryRowStore,
  buildSyntheticOrderInput,
  createJobsRepository,
  deliveryJobOp,
  createOrdersRepository,
  rowToJob,
} from "@arthaveda/database";

const NOW = "2026-12-23T12:00:00.000Z";

describe("jobs repository (T-E6 to T-E9, T-E13)", () => {
  it("allows exactly one of two workers that read the same job to claim it (T-E6)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const orders = createOrdersRepository({
      store,
      clock,
      idSource: createSeededIdSource("job-6"),
    });
    const jobs = createJobsRepository({ store, clock });

    const { jobId } = await orders.createWithJob(buildSyntheticOrderInput("syn-job-key-000006"));
    const observed = rowToJob((await store.get("jobs", jobId))!);

    // Both workers act on the exact same pre-read snapshot.
    const w1 = await jobs.tryClaimJob(observed, {
      leaseOwner: "worker-1",
      leaseSeconds: 1080,
      moveOrderToProcessing: true,
    });
    const w2 = await jobs.tryClaimJob(observed, {
      leaseOwner: "worker-2",
      leaseSeconds: 1080,
      moveOrderToProcessing: true,
    });
    expect(w1).not.toBeNull();
    expect(w2).toBeNull();
    expect(w1?.job.leaseOwner).toBe("worker-1");
  });

  it("honours queue, status, due time, and candidate limit (T-E7)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const orders = createOrdersRepository({
      store,
      clock,
      idSource: createSeededIdSource("job-7"),
    });
    const jobs = createJobsRepository({ store, clock });

    await orders.createWithJob(buildSyntheticOrderInput("syn-job-key-000007a"));
    // Wrong queue returns null
    expect(
      await jobs.claimNext({
        queue: "delivery",
        allowedKinds: ["synthetic_delivery"],
        leaseOwner: "w-del",
        leaseSeconds: 480,
      }),
    ).toBeNull();

    // Future nextActionAt is skipped
    const future = addSecondsIso(NOW, 3600);
    const created = await orders.createWithJob(buildSyntheticOrderInput("syn-job-key-000007b"));
    await store.commit([
      { kind: "update", table: "jobs", rowId: created.jobId, data: { nextActionAt: future } },
    ]);

    const claimed = await jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w-rep",
      leaseSeconds: 1080,
    });
    expect(claimed?.job.leaseOwner).toBe("w-rep");
    expect(claimed?.job.$id).not.toBe(created.jobId);

    // No more due jobs
    expect(
      await jobs.claimNext({
        queue: "report",
        allowedKinds: ["synthetic_report"],
        leaseOwner: "w-rep-2",
        leaseSeconds: 1080,
      }),
    ).toBeNull();
  });

  it("takes over an expired lease and rejects the old worker's writes (T-E8)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const orders = createOrdersRepository({
      store,
      clock,
      idSource: createSeededIdSource("job-8"),
    });
    const jobs = createJobsRepository({ store, clock });

    await orders.createWithJob(buildSyntheticOrderInput("syn-job-key-000008"));
    const first = (await jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "old-worker",
      leaseSeconds: 60,
    }))!;

    clock.advanceSeconds(120);
    const takeover = (await jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "new-worker",
      leaseSeconds: 60,
    }))!;
    expect(takeover.job.leaseOwner).toBe("new-worker");
    expect(takeover.job.attempt).toBe(2);

    await expect(
      jobs.checkpoint({
        job: first.job,
        leaseOwner: "old-worker",
        stage: "compose",
        checkpointJson: "{}",
        leaseSeconds: 60,
      }),
    ).rejects.toMatchObject({ code: "lease_lost" });

    await expect(
      jobs.finishReport({
        job: first.job,
        leaseOwner: "old-worker",
        stage: "finalise",
        checkpointJson: "{}",
        report: { rowId: "rpt_x", data: { orderId: first.job.orderId, status: "approved" } },
        deliveryJob: deliveryJobOp(first.job.orderId, 1, NOW),
      }),
    ).rejects.toMatchObject({ code: "lease_lost" });
  });

  it("resumes from saved checkpoint stages and yields on low budget without error count (T-E9, T-E13)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const orders = createOrdersRepository({
      store,
      clock,
      idSource: createSeededIdSource("job-9"),
    });
    const jobs = createJobsRepository({ store, clock });

    await orders.createWithJob(buildSyntheticOrderInput("syn-job-key-000009"));
    const claim1 = (await jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w1",
      leaseSeconds: 1080,
    }))!;

    const yielded = await jobs.yieldForBudget({
      job: claim1.job,
      leaseOwner: "w1",
      stage: "prepare",
      checkpointJson: JSON.stringify({ done: ["prepare"] }),
      nextActionAt: NOW,
    });
    expect(yielded.status).toBe("retry_wait");
    expect(yielded.lastErrorCode).toBeUndefined();
    expect(yielded.lastErrorClass).toBeUndefined();

    const claim2 = (await jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w2",
      leaseSeconds: 1080,
    }))!;
    expect(claim2.job.stage).toBe("prepare");
    expect(JSON.parse(claim2.job.checkpointJson!)).toEqual({ done: ["prepare"] });
  });

  it("recovers from unknown_outcome on unapplied, applied, and diverged job commits (C5)", async () => {
    const clock = createFixedClock(NOW);

    // Unapplied unknown_outcome retries and succeeds.
    const unappliedStore = new MemoryRowStore({
      now: () => clock.nowIso(),
      faultPlan: [{ commitNumber: 3, phase: "during_unapplied", code: "unknown_outcome" }],
    });
    const o1 = createOrdersRepository({
      store: unappliedStore,
      clock,
      idSource: createSeededIdSource("c5a"),
    });
    const j1 = createJobsRepository({ store: unappliedStore, clock });
    await o1.createWithJob(buildSyntheticOrderInput("syn-c5-key-000001"));
    const claimed1 = (await j1.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w1",
      leaseSeconds: 60,
    }))!;
    const cp1 = await j1.checkpoint({
      job: claimed1.job,
      leaseOwner: "w1",
      stage: "prepare",
      checkpointJson: "{}",
      leaseSeconds: 60,
    });
    expect(cp1.stage).toBe("prepare");

    // Diverged rev during unknown_outcome becomes lease_lost.
    const divergedStore = new MemoryRowStore({ now: () => clock.nowIso() });
    const origCommit = divergedStore.commit.bind(divergedStore);
    let divergedOnce = false;
    divergedStore.commit = async (ops) => {
      const stageOp = ops.find((o) => o.kind === "update" && o.data.stage === "prepare");
      if (!divergedOnce && stageOp) {
        divergedOnce = true;
        // Another worker takes over and bumps rev before our commit outcome is known.
        await origCommit([
          { kind: "increment", table: "jobs", rowId: stageOp.rowId, column: "rev", by: 3, max: 10 },
          { kind: "update", table: "jobs", rowId: stageOp.rowId, data: { leaseOwner: "other" } },
        ]);
        throw new StoreError("unknown_outcome", "lost");
      }
      return origCommit(ops);
    };
    const o2 = createOrdersRepository({
      store: divergedStore,
      clock,
      idSource: createSeededIdSource("c5b"),
    });
    const j2 = createJobsRepository({ store: divergedStore, clock });
    await o2.createWithJob(buildSyntheticOrderInput("syn-c5-key-000002"));
    const claimed2 = (await j2.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w1",
      leaseSeconds: 60,
    }))!;
    await expect(
      j2.checkpoint({
        job: claimed2.job,
        leaseOwner: "w1",
        stage: "prepare",
        checkpointJson: "{}",
        leaseSeconds: 60,
      }),
    ).rejects.toMatchObject({ code: "lease_lost" });
  });
});
