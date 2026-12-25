/** Saved answers: reuse, damage and deletion (group C). */
import { describe, expect, it } from "vitest";
import { createFieldCipher } from "@arthaveda/core";
import {
  createJobsRepository,
  releaseHeldCalculation,
  rowToOrder,
  runRetention,
  scopedStore,
  type Row,
} from "@arthaveda/database";
import { CALL, LEASE, NOW, astrologyFixture } from "./astrology-fixture.ts";
import { Shopper, checkoutFixture } from "./checkout-fixture.ts";

const DAY = 24 * 60 * 60;
const ANSWER = { sign: "Madeup-Libra", degree: 123.456 };
const MATCH = '{"madeup":"question about 1990-05-10"}';

async function withAnswer(match = MATCH) {
  const f = astrologyFixture();
  const c = await f.claimed();
  const calls = f.calls();
  const save = async (slot: string, matching: string, value: unknown, job = c.job) => {
    const held = await calls.reserve({
      job,
      leaseOwner: c.leaseOwner,
      leaseSeconds: LEASE,
      call: { ...CALL, slot },
    });
    if (!held.ok) throw new Error("full");
    return calls.saveAnswer({
      job: held.job,
      leaseOwner: c.leaseOwner,
      leaseSeconds: LEASE,
      order: c.order,
      reservation: held.reservation,
      answer: { match: matching, sourceVersion: "v1/2026-12-24/c1", calculatedAt: NOW, value },
    });
  };
  const job = await save("planets", match, ANSWER);
  const change = (data: Partial<Row>, row = f.rows("calculation_cache")[0]!) =>
    f.store.commit([
      { kind: "update", table: "calculation_cache", rowId: row.$id, data: data as never },
    ]);
  return { f, c, calls, job, save, change };
}

describe("saved answers", () => {
  it("are encrypted, marked and found again by the same question only", async () => {
    const { f, c, calls, job } = await withAnswer();
    expect(job.pendingOperation).toBeUndefined();
    expect(job.status).toBe("leased");
    const saved = await calls.savedAnswers(c.order.$id);
    expect(saved.find(MATCH)).toEqual({
      value: ANSWER,
      sourceVersion: "v1/2026-12-24/c1",
      calculatedAt: NOW,
    });
    expect(saved.find(`${MATCH} `)).toBeNull();
    expect(f.rows("calculation_cache")[0]).toMatchObject({
      mode: "simulated",
      status: "fresh",
      scopeId: c.order.$id,
      // 30 days for the order and 180 for the details.
      expiresAt: "2027-07-22T12:00:00.000Z",
    });
    expect(f.rows("provider_usage")[0]).toMatchObject({
      status: "confirmed",
      actualMicros: 100_000,
    });
    const text = JSON.stringify(f.store.snapshot());
    for (const value of ["Madeup-Libra", "123.456", "1990-05-10"])
      expect(text).not.toContain(value);
  });

  it("are not found by another order, and never paid again because of a wrong lookup key", async () => {
    const { f, c } = await withAnswer();
    const other = await f.claimed();
    expect((await f.calls().savedAnswers(other.order.$id)).find(MATCH)).toBeNull();
    f.keys.lookupKey.fill(7);
    const saved = await f.calls().savedAnswers(c.order.$id);
    expect(() => saved.find(MATCH)).toThrow(/damaged/);
    // A question that was never asked is still only a new question.
    expect(saved.find(`${MATCH} `)).toBeNull();
  });

  it("count as damaged when anything in the row was changed", async () => {
    const damaged = { code: "invalid", detailCode: "answer_damaged" };
    const changes: Partial<Row>[] = [
      { resultSealed: null },
      { resultSealed: "s1.1.AAAA" },
      { resultChecksum: "0".repeat(64) },
      { mode: "live" },
      { status: "stale" },
      { cacheHash: "0".repeat(64) },
    ];
    for (const change of changes) {
      const t = await withAnswer();
      await t.change(change);
      const saved = await t.calls.savedAnswers(t.c.order.$id);
      expect(() => saved.find(MATCH), JSON.stringify(change)).toThrow(
        expect.objectContaining(damaged),
      );
    }
    // Another key, for example after a wrong setting: refused, and nothing is thrown away.
    const t = await withAnswer();
    const wrongKey = {
      ...t.f.keys,
      cipher: createFieldCipher(new Map([[1, Buffer.alloc(32, 9)]])),
    };
    Object.assign(t.f.keys, wrongKey);
    const saved = await t.f.calls().savedAnswers(t.c.order.$id);
    expect(() => saved.find(MATCH)).toThrow(expect.objectContaining(damaged));
    expect(t.f.rows("calculation_cache")[0]!.status).toBe("fresh");
  });

  it("cannot be exchanged with each other", async () => {
    const { f, c, calls, job, save, change } = await withAnswer();
    await save("shadbala", "other question", { strong: true }, job);
    const [first, second] = f.rows("calculation_cache") as [Row, Row];
    await change({ cacheHash: "x" }, first);
    await change({ cacheHash: first.cacheHash! }, second);
    const saved = await calls.savedAnswers(c.order.$id);
    expect(() => saved.find(MATCH)).toThrow(/damaged/);
  });
});

/** Nothing left that comes from the birth details, and the row cannot be used. */
function expectEmptied(rows: readonly Row[], before: readonly Row[]) {
  expect(rows).toHaveLength(before.length);
  for (const [n, row] of rows.entries()) {
    expect(row).toMatchObject({ status: "invalid", resultSealed: null, birthProfileId: null });
    for (const key of ["cacheHash", "resultSealed", "resultChecksum"] as const) {
      expect(before[n]![key]).toBeTruthy();
      expect(JSON.stringify(rows)).not.toContain(String(before[n]![key]));
    }
  }
}

describe("deletion", () => {
  /** A guest order whose worker saved an answer. */
  async function guestWithAnswer() {
    const g = await checkoutFixture();
    const shopper = new Shopper(g);
    const ref = await shopper.order();
    const f = astrologyFixture();
    const calls = createCalls(g, f);
    const order = g.rows("orders")[0]!;

    const jobs = createJobsRepository({ store: g.store, clock: g.clock });
    const claim = await jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w1",
      leaseSeconds: LEASE,
    });
    const work = { leaseOwner: "w1", leaseSeconds: LEASE };
    const held = await calls.reserve({ job: claim!.job, ...work, call: CALL });
    if (!held.ok) throw new Error("full");
    const job = await calls.saveAnswer({
      job: held.job,
      ...work,
      order: rowToOrder(order),
      reservation: held.reservation,
      answer: { match: MATCH, sourceVersion: "v1", calculatedAt: NOW, value: ANSWER },
    });
    return { g, shopper, ref, jobs, job, calls, orderId: order.$id };
  }
  function createCalls(
    g: Awaited<ReturnType<typeof checkoutFixture>>,
    f: ReturnType<typeof astrologyFixture>,
  ) {
    return f.calls({}, g.store);
  }

  it("empties answers when the guest cancels a calculation that was released", async () => {
    const { g, shopper, ref, jobs, job } = await guestWithAnswer();
    await jobs.hold({ job, leaseOwner: "w1", errorCode: "x", failureClass: "validation" });
    await releaseHeldCalculation(
      { store: scopedStore(g.store, "calculation_review"), clock: g.clock },
      { jobId: job.$id, actorId: "owner-1", reason: "checked", requestId: "cli_test" },
    );
    const before = g.rows("calculation_cache");
    expect(before[0]!.birthProfileId).toBeTruthy();
    const answer = await shopper.call("POST orders/[ref]/cancel", ref, { body: { confirm: true } });
    expect(answer.status).toBe(200);
    expectEmptied(g.rows("calculation_cache"), before);
  });

  it("empties answers together with the birth details, by date", async () => {
    const { g, job } = await guestWithAnswer();
    // The order had ended with this, so its details end 180 days later.
    const order = g.rows("orders")[0]!;
    const closedAt = g.clock.nowIso();
    await g.store.commit([
      {
        kind: "update",
        table: "orders",
        rowId: order.$id,
        data: { status: "failed", closedAt },
      },
      { kind: "update", table: "jobs", rowId: job.$id, data: { status: "failed" } },
    ]);
    const before = g.rows("calculation_cache");
    const run = (apply: boolean) =>
      runRetention(
        { store: scopedStore(g.store, "retention"), clock: g.clock },
        { apply, requestId: "cli_test" },
      );
    g.clock.advanceSeconds(179 * DAY);
    expect(await run(true)).toMatchObject({ erased: 0, answers: 0 });
    g.clock.advanceSeconds(2 * DAY);
    expect(await run(false)).toMatchObject({ erased: 1, answers: 1 });
    expect(g.rows("calculation_cache")).toEqual(before);
    expect(await run(true)).toMatchObject({ erased: 1, answers: 1 });
    expectEmptied(g.rows("calculation_cache"), before);
    expect(await run(true)).toMatchObject({ erased: 0, answers: 0 });
  });

  it("empties answers of an order without a customer at the latest date", async () => {
    const { f } = await withAnswer();
    const before = f.rows("calculation_cache");
    const run = () =>
      runRetention(
        { store: scopedStore(f.store, "retention"), clock: f.clock },
        { apply: true, requestId: "cli_test" },
      );
    f.clock.advanceSeconds(209 * DAY);
    expect(await run()).toMatchObject({ answers: 0 });
    f.clock.advanceSeconds(2 * DAY);
    expect(await run()).toMatchObject({ answers: 1 });
    expectEmptied(f.rows("calculation_cache"), before);
  });

  it("can discard answers when a person releases a held job", async () => {
    const { f, c, calls, job } = await withAnswer();
    const before = f.rows("calculation_cache");
    await f.jobs.hold({
      job,
      leaseOwner: c.leaseOwner,
      errorCode: "answer_damaged",
      failureClass: "validation",
    });
    await releaseHeldCalculation(
      { store: scopedStore(f.store, "calculation_review"), clock: f.clock },
      {
        jobId: job.$id,
        actorId: "owner-1",
        reason: "answer_damaged",
        requestId: "cli_test",
        discardAnswers: true,
      },
    );
    expectEmptied(f.rows("calculation_cache"), before);
    expect((await calls.savedAnswers(c.order.$id)).find(MATCH)).toBeNull();
  });
});
