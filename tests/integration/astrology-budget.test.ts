/** Budgets and reservations (group B), and settling or releasing a call (group R). */
import { describe, expect, it } from "vitest";
import { StoreError } from "@arthaveda/core";
import {
  SERVICE_ACCESS_MATRIX,
  releaseHeldCalculation,
  scopedStore,
  spendPeriods,
  type CommitFault,
  type Row,
  type RowStore,
} from "@arthaveda/database";
import { CALL, LEASE, NOW, astrologyFixture } from "./astrology-fixture.ts";

const DAY = "2026-12-24";
const MONTH = "2026-12";
type Fixture = ReturnType<typeof astrologyFixture>;
type Claimed = Awaited<ReturnType<Fixture["claimed"]>>;

const reserve = (f: Fixture, c: Claimed, limits = {}, call = CALL, on: RowStore = f.store) =>
  f.calls(limits, on).reserve({ job: c.job, leaseOwner: c.leaseOwner, leaseSeconds: LEASE, call });
const reserved = async (f: Fixture, c: Claimed, call = CALL) => {
  const result = await reserve(f, c, {}, call);
  if (!result.ok) throw new Error(`full: ${result.full}`);
  return result;
};
const release = (f: Fixture, jobId: string, extra = {}) =>
  releaseHeldCalculation(
    { store: scopedStore(f.store, "calculation_review"), clock: f.clock },
    { jobId, actorId: "owner-1", reason: "no_charge_seen", requestId: "cli_test", ...extra },
  );

describe("reserving money", () => {
  it("raises both counters, writes the usage row and notes the call together", async () => {
    const f = astrologyFixture();
    const c = await f.claimed();
    const { job, reservation } = await reserved(f, c);
    expect([f.counter(DAY), f.counter(MONTH)]).toEqual([100_000, 100_000]);
    expect(job.pendingOperation).toBe(`${job.$id}:planets:1`);
    expect(f.rows("provider_usage")).toEqual([
      expect.objectContaining({
        $id: reservation.usageId,
        operationKey: job.pendingOperation,
        mode: "simulated",
        status: "reserved",
        estimatedMicros: 100_000,
        orderId: c.order.$id,
      }),
    ]);
  });

  it("stops at the report, day and month limit and changes nothing", async () => {
    for (const [name, limits] of [
      ["report", { reportMicros: 99_999 }],
      ["day", { dayMicros: 99_999 }],
      ["month", { monthMicros: 99_999 }],
      ["day", { dayMicros: 0 }],
    ] as const) {
      const f = astrologyFixture();
      const c = await f.claimed();
      const full = { full: name };
      expect(await f.calls(limits).blockedBy(c.order.$id, 100_000)).toMatchObject(full);
      expect(await reserve(f, c, limits)).toMatchObject({ ok: false, ...full });
      expect(f.rows("provider_usage")).toEqual([]);
      expect([f.counter(DAY), f.counter(MONTH)]).toEqual([0, 0]);
      expect((await f.job(c.job.$id)).pendingOperation).toBeUndefined();
    }
  });

  it("never trusts a stored limit above the one in the code", async () => {
    const f = astrologyFixture();
    const c = await f.claimed();
    await f.calls({ dayMicros: 50_000 }).blockedBy(c.order.$id, 1);
    for (const row of f.rows("usage_counters")) {
      const data = { hardLimit: 10 ** 12 };
      await f.store.commit([{ kind: "update", table: "usage_counters", rowId: row.$id, data }]);
    }
    expect(await reserve(f, c, { dayMicros: 50_000 })).toMatchObject({ ok: false, full: "day" });
  });

  it("lets a raised limit work at once, not only in the next month", async () => {
    const f = astrologyFixture();
    const c = await f.claimed();
    expect((await reserve(f, c, { dayMicros: 0, monthMicros: 0 })).ok).toBe(false);
    expect((await reserve(f, c)).ok).toBe(true);
    // A stored limit that somebody lowered still counts.
    const d = await f.claimed();
    for (const row of f.rows("usage_counters")) {
      const data = { hardLimit: 100_000 };
      await f.store.commit([{ kind: "update", table: "usage_counters", rowId: row.$id, data }]);
    }
    expect(await reserve(f, d)).toMatchObject({ ok: false, full: "month" });
  });

  it("treats a missing or damaged number in a counter as no room", async () => {
    for (const change of [{ hardLimit: undefined }, { hardLimit: null }, { consumed: undefined }]) {
      const f = astrologyFixture();
      const c = await f.claimed();
      await f.calls().blockedBy(c.order.$id, 1);
      const damaged: RowStore = {
        list: (table, query) => f.store.list(table, query),
        commit: (ops) => f.store.commit(ops),
        async get(table, id) {
          const row = await f.store.get(table, id);
          return row && table === "usage_counters" ? ({ ...row, ...change } as Row) : row;
        },
      };
      expect(await f.calls({}, damaged).blockedBy(c.order.$id, 1), JSON.stringify(change)).toEqual(
        expect.objectContaining({ full: "month" }),
      );
      if ("hardLimit" in change) {
        expect((await reserve(f, c, {}, CALL, damaged)).ok).toBe(false);
        expect(f.rows("provider_usage")).toEqual([]);
      }
    }
  });

  it("waits for the end of the day that was full, also when midnight passes meanwhile", async () => {
    // One second before midnight in India.
    const f = astrologyFixture({ now: "2026-12-24T18:29:59.000Z" });
    const limits = { dayMicros: 100_000 };
    expect((await reserve(f, await f.claimed(), limits)).ok).toBe(true);
    const c = await f.claimed();
    const slow: RowStore = {
      get: (table, id) => f.store.get(table, id),
      list: (table, query) => f.store.list(table, query),
      commit: (ops) => {
        if (ops.some((op) => op.table === "provider_usage")) f.clock.advanceSeconds(2);
        return f.store.commit(ops);
      },
    };
    const until = "2026-12-24T18:30:00.000Z";
    expect(await reserve(f, c, limits, CALL, slow)).toEqual({ ok: false, full: "day", until });
    expect((await reserve(f, c, limits)).ok).toBe(true);
  });

  it("gives the last ten paise to one of two jobs at the same moment", async () => {
    const f = astrologyFixture();
    const [a, b] = [await f.claimed(), await f.claimed()];
    const limits = { dayMicros: 100_000 };
    const both = await Promise.all([reserve(f, a, limits), reserve(f, b, limits)]);
    expect(both.map((r) => r.ok).sort()).toEqual([false, true]);
    expect(f.counter(DAY)).toBe(100_000);
    expect(f.rows("provider_usage")).toHaveLength(1);
  });

  it("lets one of two workers on the same job reserve", async () => {
    const f = astrologyFixture();
    const c = await f.claimed();
    const both = await Promise.allSettled([reserve(f, c), reserve(f, c)]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(f.rows("provider_usage")).toHaveLength(1);
    expect(f.counter(DAY)).toBe(100_000);
  });

  it("opens again on the next Indian day and month", async () => {
    const f = astrologyFixture({ now: "2026-12-31T18:00:00.000Z" });
    const limits = { dayMicros: 100_000, monthMicros: 100_000 };
    expect((await reserve(f, await f.claimed(), limits)).ok).toBe(true);
    expect((await reserve(f, await f.claimed(), limits)).ok).toBe(false);
    // Midnight in India is 18:30 UTC.
    f.clock.advanceSeconds(30 * 60);
    expect((await reserve(f, await f.claimed(), limits)).ok).toBe(true);
    expect(f.counter("2027-01-01")).toBe(100_000);
    expect(spendPeriods("live", Date.parse(NOW))).toEqual({
      day: {
        metric: "astrology_live",
        period: "2026-12-24",
        start: "2026-12-23T18:30:00.000Z",
        end: "2026-12-24T18:30:00.000Z",
      },
      month: {
        metric: "astrology_live",
        period: "2026-12",
        start: "2026-11-30T18:30:00.000Z",
        end: "2026-12-31T18:30:00.000Z",
      },
    });
  });

  it("does not allow a call when the database never confirms", async () => {
    // Commits: order, claim, two counters, then the reservation.
    const unsaved: CommitFault[] = [5, 6, 7, 8].map((commitNumber) => ({
      commitNumber,
      phase: "during_unapplied",
    }));
    const f = astrologyFixture({ faults: unsaved });
    const c = await f.claimed();
    await expect(reserve(f, c)).rejects.toMatchObject({ code: "unknown_outcome" });
    expect(f.rows("provider_usage")).toEqual([]);

    // Saved, but the confirmation was lost: reading again finds it, and it counts once.
    const g = astrologyFixture({ faults: [{ commitNumber: 5, phase: "after_applied" }] });
    expect((await reserve(g, await g.claimed())).ok).toBe(true);
    expect(g.counter(DAY)).toBe(100_000);
  });

  it("tries its own transaction again after a collision, then gives up", async () => {
    let collisions = 0;
    const colliding = (f: Fixture, times: number): RowStore => ({
      get: (table, id) => f.store.get(table, id),
      list: (table, query) => f.store.list(table, query),
      async commit(ops) {
        if (ops.some((op) => op.table === "provider_usage") && collisions < times) {
          collisions += 1;
          throw new StoreError("conflict", "busy");
        }
        return f.store.commit(ops);
      },
    });
    const f = astrologyFixture();
    const c = await f.claimed();
    expect((await reserve(f, c, {}, CALL, colliding(f, 3))).ok).toBe(true);
    expect(f.counter(DAY)).toBe(100_000);
    collisions = 0;
    const d = await f.claimed();
    await expect(reserve(f, d, {}, CALL, colliding(f, 99))).rejects.toMatchObject({
      code: "conflict",
    });
    expect(f.counter(DAY)).toBe(100_000);
  });
});

describe("ending a call", () => {
  const end = (
    f: Fixture,
    c: Claimed,
    r: Awaited<ReturnType<typeof reserved>>,
    status: "confirmed" | "released" | "uncertain",
    hold = true,
  ) =>
    f.calls().endWithoutAnswer({
      job: r.job,
      leaseOwner: c.leaseOwner,
      reservation: r.reservation,
      errorCode: "some_code",
      status,
      next: hold
        ? { kind: "hold", failureClass: "validation" }
        : { kind: "retry", nextActionAt: NOW },
    });

  it("gives money back only for a request that was never sent", async () => {
    for (const [status, left] of [
      ["released", 0],
      ["confirmed", 100_000],
      ["uncertain", 100_000],
    ] as const) {
      const f = astrologyFixture();
      const c = await f.claimed();
      const job = await end(f, c, await reserved(f, c), status);
      expect([f.counter(DAY), f.counter(MONTH)]).toEqual([left, left]);
      expect(f.rows("provider_usage")[0]).toMatchObject({ status, errorCode: "some_code" });
      expect(job.status).toBe("review_hold");
      expect(job.pendingOperation !== undefined).toBe(status === "uncertain");
      expect((await f.orders.getById(c.order.$id))!.status).toBe("review_hold");
    }
  });

  it("settles once, also when the confirmation was lost", async () => {
    const f = astrologyFixture({ faults: [{ commitNumber: 6, phase: "after_applied" }] });
    const c = await f.claimed();
    const r = await reserved(f, c);
    expect((await end(f, c, r, "released", false)).status).toBe("retry_wait");
    expect(f.counter(DAY)).toBe(0);
    await expect(end(f, c, r, "released", false)).rejects.toMatchObject({ code: "lease_lost" });
    expect(f.counter(DAY)).toBe(0);
  });

  it("counts earlier calls of the order, except those that were never sent", async () => {
    const f = astrologyFixture();
    const c = await f.claimed();
    await end(f, c, await reserved(f, c), "released");
    const calls = f.calls({ reportMicros: 100_000 });
    expect(await calls.blockedBy(c.order.$id, 100_000)).toBeNull();
    const again = await release(f, c.job.$id);
    const claim = await f.jobs.tryClaimJob(again, { leaseOwner: "w9", leaseSeconds: LEASE });
    const next = { ...c, job: claim!.job, leaseOwner: "w9" };
    const r = await reserved(f, next);
    // A repeat has its own number, so it can never be mixed up with the first call.
    expect(r.reservation.operationKey).toBe(`${c.job.$id}:planets:2`);
    expect(await calls.blockedBy(c.order.$id, 1)).toEqual({ full: "report" });
  });
});

describe("a worker that stops, and a person who decides", () => {
  async function stopped() {
    const f = astrologyFixture();
    const c = await f.claimed();
    await reserved(f, c);
    f.clock.advanceSeconds(LEASE + 1);
    const claim = await f.jobs.claimNext({
      queue: "report",
      allowedKinds: ["synthetic_report"],
      leaseOwner: "w2",
      leaseSeconds: LEASE,
    });
    return { f, c, claim };
  }

  it("holds the job, and only a release with a reason lets it continue", async () => {
    const { f, c, claim } = await stopped();
    expect(claim).toMatchObject({ heldForUncertainOperation: true });
    for (const reason of ["", "x", "please continue", "98765 43210"]) {
      await expect(release(f, c.job.$id, { reason })).rejects.toMatchObject({ code: "invalid" });
    }
    const job = await release(f, c.job.$id);
    expect(job).toMatchObject({ status: "queued", attempt: 0 });
    expect(job.pendingOperation).toBeUndefined();
    // The lost call stays counted.
    expect(f.counter(DAY)).toBe(100_000);
    expect(f.rows("provider_usage")[0]).toMatchObject({
      status: "uncertain",
      errorCode: "result_unknown",
    });
    expect(f.rows("audit_logs")).toEqual([
      expect.objectContaining({
        actionCode: "order.calculation_released",
        actorId: "owner-1",
        detailJson: JSON.stringify({ answers: 0, reason: "no_charge_seen" }),
      }),
    ]);
    await expect(release(f, c.job.$id)).rejects.toMatchObject({ code: "invalid_transition" });
  });

  it("lets one of two people release it", async () => {
    const { f, c } = await stopped();
    const both = await Promise.allSettled([release(f, c.job.$id), release(f, c.job.$id)]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(f.rows("audit_logs")).toHaveLength(1);
  });

  it("refuses once the details are due to be deleted, and for work that is not held", async () => {
    const { f, c } = await stopped();
    const other = await f.claimed();
    await expect(release(f, other.job.$id)).rejects.toMatchObject({ code: "invalid_transition" });
    f.clock.advanceSeconds(210 * 24 * 60 * 60);
    await expect(release(f, c.job.$id)).rejects.toMatchObject({ code: "invalid_transition" });
  });
});

describe("the calculation identity", () => {
  it("cannot reach a person, search orders or change settings", async () => {
    const f = astrologyFixture();
    const scoped = scopedStore(f.store, "calculation");
    const refused = { code: "forbidden_table" };
    for (const table of ["customers", "birth_profiles", "consents", "access_tokens"] as const) {
      expect(SERVICE_ACCESS_MATRIX.calculation.read).not.toContain(table);
      await expect(scoped.get(table, "x")).rejects.toMatchObject(refused);
    }
    for (const table of ["orders", "jobs", "calculation_cache", "provider_usage"] as const) {
      await expect(scoped.list(table, {})).rejects.toMatchObject(refused);
    }
    for (const table of ["astrology_endpoints", "calculation_plans", "settings"] as const) {
      const op = { kind: "update", table, rowId: "x", data: {} } as const;
      await expect(scoped.commit([op])).rejects.toMatchObject(refused);
    }
    // Nobody else can write what was spent.
    for (const [name, rule] of Object.entries(SERVICE_ACCESS_MATRIX)) {
      if (name.startsWith("calculation") || name === "retention") continue;
      expect(rule.write, name).not.toContain("provider_usage");
    }
    // The clean-up ends a call that nobody settled. It cannot add one, or look for one.
    const cleaning = scopedStore(f.store, "retention");
    await expect(cleaning.list("provider_usage", {})).rejects.toMatchObject(refused);
    const added = { kind: "create", table: "provider_usage", rowId: "pus_x", data: {} } as const;
    await expect(cleaning.commit([added])).rejects.toMatchObject(refused);
  });
});
