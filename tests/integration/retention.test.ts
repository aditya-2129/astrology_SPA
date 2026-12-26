/** Deleting guest details, by the guest and by date (H-01 to H-05). */
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { StoreError, createFixedClock, digest, rowIdFrom } from "@arthaveda/core";
import {
  MemoryRowStore,
  createJobsRepository,
  runRetention,
  scopedStore,
  type CommitFault,
  type RowStore,
} from "@arthaveda/database";
import {
  KNOWN_NUMBER,
  Shopper,
  checkoutFixture,
  type CheckoutFixture,
} from "./checkout-fixture.ts";
import { NOW } from "./config-fixture.ts";

const DAY = 24 * 60 * 60;
const CANCEL = "POST orders/[ref]/cancel" as const;
const confirm = { body: { confirm: true } };

const claim = (store: RowStore, f: CheckoutFixture) =>
  createJobsRepository({ store, clock: f.clock }).claimNext({
    queue: "report",
    allowedKinds: ["synthetic_report"],
    leaseOwner: "worker-1",
    leaseSeconds: 60,
  });

const run = (f: CheckoutFixture, apply = true, store: RowStore = f.store) =>
  runRetention(
    { store: scopedStore(store, "retention"), clock: f.clock },
    { apply, requestId: "cli_test" },
  );

const NOTHING = {
  ...{ closed: 0, erased: 0, unlinked: 0, answers: 0, reports: 0 },
  ...{ files: 0, strays: 0, waiting: 0 },
};

/** Every personal value or digest an order saved, taken before deletion. */
function personalValues(f: CheckoutFixture): string[] {
  const [customer] = f.rows("customers");
  const [profile] = f.rows("birth_profiles");
  return [
    customer!.displayNameSealed,
    customer!.phoneSealed,
    customer!.phoneLookup,
    profile!.subjectSealed,
    profile!.placeSealed,
    profile!.inputHash,
    JSON.parse(String(f.rows("orders")[0]!.snapshotJson)).request.digest,
    f.rows("orders")[0]!.requestHash,
    f.rows("orders")[0]!.snapshotChecksum,
  ].map(String);
}

function expectNothingLeft(f: CheckoutFixture, values: readonly string[]) {
  const text = JSON.stringify(f.store.snapshot()) + f.logs.join();
  expect(values.every((v) => v.length > 20)).toBe(true);
  for (const value of [...values, "Madeup", KNOWN_NUMBER]) expect(text).not.toContain(value);
  expect(f.rows("customers")[0]).toMatchObject({ status: "anonymised" });
  expect(f.rows("birth_profiles")[0]).toMatchObject({
    isActive: false,
    relation: "other",
    timePrecision: "unknown",
  });
  // The settings the order was placed under stay readable, and the checksum still fits.
  const order = f.rows("orders")[0]!;
  expect(digest(String(order.snapshotJson))).toBe(order.snapshotChecksum);
  expect(JSON.parse(String(order.snapshotJson)).configuration).toBeTruthy();
  expect(f.rows("birth_profiles")[0]!.erasedAt).toBeTruthy();
}

/** The worker finishes the order `days` after it was placed. */
async function finish(f: CheckoutFixture, index = 0) {
  const order = f.rows("orders")[index]!;
  const job = f.rows("jobs").find((j) => j.orderId === order.$id)!;
  const now = f.clock.nowIso();
  await f.store.commit([
    {
      kind: "update",
      table: "orders",
      rowId: order.$id,
      data: { status: "completed", closedAt: now },
    },
    {
      kind: "update",
      table: "jobs",
      rowId: job.$id,
      data: { status: "succeeded", finishedAt: now },
    },
  ]);
}

describe("cancel and delete", () => {
  it("cancels, deletes every detail and ends access at once (H-05)", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const ref = await shopper.order();
    const copy = new Shopper(f);
    for (const entry of shopper.cookies) copy.cookies.set(...entry);
    const values = personalValues(f);
    expect((await shopper.call(CANCEL, ref, { body: {} })).code).toBe("invalid_request");
    expect((await shopper.call(CANCEL, ref, { body: { confirm: false } })).code).toBe(
      "invalid_request",
    );
    expect((await shopper.call(CANCEL, ref, confirm)).data).toEqual({});
    expectNothingLeft(f, values);
    expect(f.rows("orders")[0]).toMatchObject({ status: "cancelled", closedAt: NOW });
    expect(f.rows("jobs")[0]).toMatchObject({ status: "cancelled" });
    expect(f.rows("consents").map((c) => c.decision)).toContain("withdrawn");
    expect(shopper.cookies.size).toBe(0);
    expect((await copy.view(ref)).code).toBe("order_unavailable");
    expect(await claim(f.store, f)).toBeNull();
    const audits = f.rows("audit_logs").filter((a) => a.actorId === "guest");
    expect(audits.map((a) => a.actionCode).sort()).toEqual([
      "customer.erased",
      "order.cancelled_by_guest",
    ]);
    // A repeat after a lost answer says the same and changes nothing.
    const before = f.store.snapshot();
    expect((await copy.call(CANCEL, ref, confirm)).status).toBe(200);
    expect(f.store.snapshot()).toEqual(before);
  });

  it("refuses a stranger, and an order whose access was only removed", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const ref = await shopper.order();
    expect((await new Shopper(f).call(CANCEL, ref, confirm)).code).toBe("order_unavailable");
    const copy = new Shopper(f);
    for (const entry of shopper.cookies) copy.cookies.set(...entry);
    await shopper.call("POST orders/[ref]/forget", ref);
    expect((await copy.call(CANCEL, ref, confirm)).code).toBe("order_unavailable");
    expect(f.rows("orders")[0]!.status).toBe("queued");
    expect(f.rows("customers")[0]!.phoneSealed).toBeTruthy();
  });

  it("is too late once work has started", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const ref = await shopper.order();
    expect(await claim(f.store, f)).not.toBeNull();
    expect((await shopper.view(ref)).data).toMatchObject({ status: "preparing", canCancel: false });
    expect(await shopper.call(CANCEL, ref, confirm)).toMatchObject({
      status: 409,
      code: "too_late",
    });
    expect(f.rows("customers")[0]!.phoneSealed).toBeTruthy();
    expect((await shopper.view(ref)).status).toBe(200);
  });

  it("lets exactly one of a worker and the guest win (H-04)", async () => {
    // The worker acts between the guest's reads and the save, then the other way round.
    for (const first of ["worker", "guest"] as const) {
      const f = await checkoutFixture();
      const shopper = new Shopper(f);
      const ref = await shopper.order();
      let other: (() => Promise<unknown>) | null = null;
      const racing: RowStore = {
        get: (t, id) => f.store.get(t, id),
        list: (t, q) => f.store.list(t, q),
        commit: async (ops) => {
          if (other && ops.some((o) => o.table === "jobs")) {
            const act = other;
            other = null;
            await act();
          }
          return f.store.commit(ops);
        },
      };
      if (first === "worker") {
        other = () => claim(f.store, f);
        shopper.runtime = f.runtimeFor({ store: racing });
        expect((await shopper.call(CANCEL, ref, confirm)).code).toBe("too_late");
        expect(f.rows("orders")[0]!.status).toBe("processing");
        expect(f.rows("jobs")[0]!.status).toBe("leased");
        expect(f.rows("customers")[0]!.phoneSealed).toBeTruthy();
      } else {
        other = () => shopper.call(CANCEL, ref, confirm);
        expect(await claim(racing, f)).toBeNull();
        expect(f.rows("orders")[0]!.status).toBe("cancelled");
        expect(f.rows("jobs")[0]!.status).toBe("cancelled");
        expect(f.rows("customers")[0]!.status).toBe("anonymised");
      }
    }
  });

  it("lets a worker go on to the next job when a guest cancels under it", async () => {
    // Path 1: between the worker's two reads of the order. Path 2: Appwrite says `conflict`.
    for (const path of ["reads", "conflict"] as const) {
      const f = await checkoutFixture();
      const shopper = new Shopper(f);
      const ref = await shopper.order();
      f.clock.advanceSeconds(1);
      await new Shopper(f).order();
      const cancelled = f.rows("orders").find((o) => o.placedAt === NOW)!.$id;
      let done = false;
      const cancel = async () => {
        done = true;
        expect((await shopper.call(CANCEL, ref, confirm)).status).toBe(200);
      };
      const store: RowStore = {
        get: async (t, id) => {
          const row = await f.store.get(t, id);
          if (path === "reads" && !done && id === cancelled) await cancel();
          return row;
        },
        list: (t, q) => f.store.list(t, q),
        commit: async (ops) => {
          if (path === "conflict" && !done) {
            await cancel();
            throw new StoreError("conflict", "transaction conflict");
          }
          return f.store.commit(ops);
        },
      };
      const result = await claim(store, f);
      expect(done).toBe(true);
      expect(result!.job.orderId, path).not.toBe(cancelled);
      expect(f.rows("orders").find((o) => o.$id === cancelled)!.status).toBe("cancelled");
    }
  });

  it("saves all or nothing at every point of failure", async () => {
    const phases: CommitFault["phase"][] = [
      "before",
      "during_unapplied",
      "during_applied",
      "after_applied",
    ];
    for (const phase of phases) {
      const f = await checkoutFixture();
      const shopper = new Shopper(f);
      const ref = await shopper.order();
      // The first save counts the use, the second one cancels.
      const faulty = new MemoryRowStore({ faultPlan: [{ commitNumber: 2, phase }] });
      faulty.loadSnapshot(f.store.snapshot());
      shopper.runtime = f.runtimeFor({ store: faulty });
      const state = () => {
        const rows = (t: string) => Object.values(faulty.snapshot().tables[t] ?? {})[0]!;
        return [rows("orders").status, rows("jobs").status, rows("customers").status].join();
      };
      const first = await shopper.call(CANCEL, ref, confirm);
      expect(["queued,queued,provisional", "cancelled,cancelled,anonymised"], phase).toContain(
        state(),
      );
      if (first.status !== 200) {
        expect((await shopper.call(CANCEL, ref, confirm)).status, phase).toBe(200);
      }
      expect(state(), phase).toBe("cancelled,cancelled,anonymised");
    }
  });
});

describe("clean-up by date", () => {
  it("closes an unfinished order at 30 days and deletes 180 days later (H-01)", async () => {
    const f = await checkoutFixture();
    await new Shopper(f).order();
    const values = personalValues(f);
    f.clock.advanceSeconds(30 * DAY - 1);
    expect(await run(f)).toEqual(NOTHING);
    f.clock.advanceSeconds(1);
    expect(await run(f, false)).toEqual({ ...NOTHING, closed: 1 });
    expect(f.rows("orders")[0]!.status).toBe("queued");
    expect(await run(f)).toEqual({ ...NOTHING, closed: 1 });
    expect(f.rows("orders")[0]!.status).toBe("cancelled");
    expect(f.rows("jobs")[0]!.status).toBe("cancelled");
    expect(f.rows("customers")[0]!.phoneSealed).toBeTruthy();
    f.clock.advanceSeconds(180 * DAY - 1);
    expect(await run(f)).toEqual(NOTHING);
    f.clock.advanceSeconds(1);
    expect(await run(f)).toEqual({ ...NOTHING, erased: 1 });
    expectNothingLeft(f, values);
    expect(f.rows("access_tokens")[0]!.revokedCode).toBe("retention");
  });

  it("counts from the day an order finished, and separates the record after a year (H-01)", async () => {
    const f = await checkoutFixture();
    await new Shopper(f).order();
    f.clock.advanceSeconds(DAY);
    await finish(f);
    f.clock.advanceSeconds(180 * DAY - 1);
    expect(await run(f)).toEqual(NOTHING);
    f.clock.advanceSeconds(1);
    expect(await run(f)).toEqual({ ...NOTHING, erased: 1 });
    f.clock.advanceSeconds(185 * DAY - 1);
    expect(await run(f)).toEqual(NOTHING);
    f.clock.advanceSeconds(1);
    expect(await run(f)).toEqual({ ...NOTHING, unlinked: 1 });
    const [order] = f.rows("orders");
    expect(order).toMatchObject({ status: "completed" });
    expect(order!.customerId ?? null).toBeNull();
    expect(order!.birthProfileId ?? null).toBeNull();
    expect(await run(f)).toEqual(NOTHING);
    // The proof of the choices is not touched by the clean-up.
    expect(f.rows("consents")).toHaveLength(3);
  });

  it("never separates an order from details that still exist", async () => {
    const f = await checkoutFixture();
    await new Shopper(f).order();
    await finish(f);
    const { $id } = f.rows("customers")[0]!;
    await f.store.commit([
      { kind: "update", table: "customers", rowId: $id, data: { status: "verified" } },
    ]);
    f.clock.advanceSeconds(400 * DAY);
    expect(await run(f)).toEqual(NOTHING);
    // A verified customer's details are theirs to delete.
    expect(f.rows("customers")[0]!.phoneSealed).toBeTruthy();
    expect(f.rows("orders")[0]!.customerId).toBe($id);
  });

  it("leaves active work and other customers alone (H-03)", async () => {
    const f = await checkoutFixture();
    await new Shopper(f).order();
    f.clock.advanceSeconds(30 * DAY);
    await new Shopper(f).order();
    const old = f.rows("orders").find((o) => o.placedAt === NOW)!;
    expect((await claim(f.store, f))!.job.orderId).toBe(old.$id);
    const before = structuredClone(f.store.snapshot().tables);
    expect(await run(f)).toEqual({ ...NOTHING, waiting: 1 });
    const after = f.store.snapshot().tables;
    for (const [table, rows] of Object.entries(before)) {
      if (table !== "audit_logs") expect(after[table], table).toEqual(rows);
    }
    // The worker never came back.
    f.clock.advanceSeconds(61);
    expect(await run(f)).toEqual({ ...NOTHING, closed: 1 });
    expect(f.rows("jobs").find((j) => j.orderId === old.$id)!.status).toBe("failed");
    const newer = f.rows("orders").find((o) => o.$id !== old.$id)!;
    expect(newer.status).toBe("queued");
    const kept = f.rows("customers").find((c) => c.$id === newer.customerId)!;
    expect(before.customers![kept.$id]).toEqual(kept);
  });

  it("waits for an operation whose result is not settled", async () => {
    const f = await checkoutFixture();
    await new Shopper(f).order();
    const [order, job] = [f.rows("orders")[0]!, f.rows("jobs")[0]!];
    const set = (pendingOperation: string | null) =>
      f.store.commit([
        { kind: "update", table: "orders", rowId: order.$id, data: { status: "review_hold" } },
        {
          kind: "update",
          table: "jobs",
          rowId: job.$id,
          data: { status: "review_hold", pendingOperation },
        },
      ]);
    await set("paid.call");
    f.clock.advanceSeconds(31 * DAY);
    expect(await run(f)).toEqual({ ...NOTHING, waiting: 1 });
    expect(f.rows("jobs")[0]!.status).toBe("review_hold");
    await set(null);
    expect(await run(f)).toEqual({ ...NOTHING, closed: 1 });
  });

  it("deletes the details at the latest date even if an operation is never settled", async () => {
    const f = await checkoutFixture();
    await new Shopper(f).order();
    const values = personalValues(f);
    const [order, job] = [f.rows("orders")[0]!, f.rows("jobs")[0]!];
    const data = { status: "review_hold" };
    await f.store.commit([
      { kind: "update", table: "orders", rowId: order.$id, data },
      {
        kind: "update",
        table: "jobs",
        rowId: job.$id,
        data: { ...data, pendingOperation: "paid.call" },
      },
    ]);
    f.clock.advanceSeconds(210 * DAY - 1);
    expect(await run(f)).toEqual({ ...NOTHING, waiting: 1 });
    f.clock.advanceSeconds(1);
    expect(await run(f)).toEqual({ ...NOTHING, waiting: 1, erased: 1 });
    expectNothingLeft(f, values);
    // What happened to the paid operation is still there to be settled.
    expect(f.rows("jobs")[0]).toMatchObject({ ...data, pendingOperation: "paid.call" });
    expect(f.rows("orders")[0]!.status).toBe("review_hold");
    // A normal open order is never touched like this.
    const g = await checkoutFixture();
    await new Shopper(g).order();
    await claim(g.store, g);
    await g.store.commit([
      {
        kind: "update",
        table: "jobs",
        rowId: g.rows("jobs")[0]!.$id,
        data: { nextActionAt: "2030-01-01T00:00:00.000Z" },
      },
    ]);
    g.clock.advanceSeconds(300 * DAY);
    expect(await run(g)).toEqual({ ...NOTHING, waiting: 1 });
    expect(g.rows("customers")[0]!.phoneSealed).toBeTruthy();
  });

  /** A paid call whose answer never came, as Phase 07 leaves it. */
  async function heldOnCall(f: Awaited<ReturnType<typeof checkoutFixture>>) {
    await new Shopper(f).order();
    const [order, job] = [f.rows("orders")[0]!, f.rows("jobs")[0]!];
    const pendingOperation = `${job.$id}:planets:1`;
    await f.store.commit([
      {
        kind: "update",
        table: "orders",
        rowId: order.$id,
        data: { status: "review_hold" },
      },
      {
        kind: "update",
        table: "jobs",
        rowId: job.$id,
        data: { status: "review_hold", pendingOperation },
      },
      {
        kind: "create",
        table: "provider_usage",
        rowId: rowIdFrom("pus_", pendingOperation),
        data: {
          operationKey: pendingOperation,
          mode: "simulated",
          providerKey: "astrologyapi",
          endpointId: "x",
          orderId: order.$id,
          jobId: job.$id,
          status: "reserved",
          units: 1,
          estimatedMicros: 100_000,
          currency: "INR",
          reservedAt: f.clock.nowIso(),
          rev: 0,
        },
      },
    ]);
  }

  it("ends an order whose paid call was never settled, at the latest date", async () => {
    const f = await checkoutFixture();
    await heldOnCall(f);
    const values = personalValues(f);
    f.clock.advanceSeconds(210 * DAY - 1);
    expect(await run(f)).toEqual({ ...NOTHING, waiting: 1 });
    f.clock.advanceSeconds(1);
    expect(await run(f)).toEqual({ ...NOTHING, closed: 1, erased: 1 });
    expectNothingLeft(f, values);
    expect(f.rows("jobs")[0]).toMatchObject({ status: "cancelled", pendingOperation: null });
    expect(f.rows("orders")[0]!.status).toBe("cancelled");
    // Nobody learnt whether it was charged, so it stays counted.
    expect(f.rows("provider_usage")[0]).toMatchObject({
      status: "uncertain",
      errorCode: "result_unknown",
      estimatedMicros: 100_000,
    });
    // And one year later the link goes too.
    f.clock.advanceSeconds(366 * DAY);
    expect(await run(f)).toEqual({ ...NOTHING, unlinked: 1 });
  });

  it("deletes the details of an order that ended late at the latest date, not 180 days on", async () => {
    const f = await checkoutFixture();
    await new Shopper(f).order();
    f.clock.advanceSeconds(200 * DAY);
    expect(await run(f)).toEqual({ ...NOTHING, closed: 1 });
    expect(f.rows("customers")[0]!.phoneSealed).toBeTruthy();
    f.clock.advanceSeconds(10 * DAY);
    expect(await run(f)).toEqual({ ...NOTHING, erased: 1 });
  });

  it("goes on with other customers when answers of one are changed at the same moment", async () => {
    const f = await checkoutFixture();
    for (let i = 0; i < 2; i += 1) {
      await new Shopper(f).order();
      await finish(f, i);
    }
    const orders = f.rows("orders");
    await f.store.commit(
      orders.map((order, i) => ({
        kind: "create" as const,
        table: "calculation_cache" as const,
        rowId: `cal_${i}`,
        data: {
          cacheHash: `h${i}`,
          mode: "simulated",
          scopeType: "order",
          scopeId: order.$id,
          endpointId: "x",
          status: "fresh",
          resultSealed: "s",
          resultChecksum: "c",
          sourceVersion: "v",
          calculatedAt: f.clock.nowIso(),
          expiresAt: "2030-01-01T00:00:00.000Z",
        },
      })),
    );
    f.clock.advanceSeconds(181 * DAY);
    let lost = 0;
    const busy = {
      get: f.store.get.bind(f.store),
      list: f.store.list.bind(f.store),
      commit: async (ops: Parameters<typeof f.store.commit>[0]) => {
        if (lost === 0 && ops.every((op) => op.table === "calculation_cache")) {
          lost += 1;
          throw new StoreError("conflict", "madeup");
        }
        return f.store.commit(ops);
      },
    };
    const options = { apply: true, requestId: "cli_test" };
    const first = await runRetention(
      { store: scopedStore(busy, "retention"), clock: f.clock },
      options,
    );
    expect(first).toEqual({ ...NOTHING, waiting: 1, answers: 1, erased: 1 });
    // The customer whose answers are still there was not touched, so the next run finds both.
    expect(await run(f)).toEqual({ ...NOTHING, answers: 1, erased: 1 });
  });

  it("is not stopped by a damaged order, and does not make it look intact", async () => {
    for (const snapshotJson of ["{broken", '{"request":{"digest":"abc"},"changed":true}']) {
      const f = await checkoutFixture();
      for (let i = 0; i < 3; i += 1) {
        await new Shopper(f).order();
        await finish(
          f,
          f.rows("orders").findIndex((o) => o.status === "queued"),
        );
      }
      const rowId = f.rows("orders")[0]!.$id;
      await f.store.commit([{ kind: "update", table: "orders", rowId, data: { snapshotJson } }]);
      f.clock.advanceSeconds(180 * DAY);
      expect((await run(f)).erased).toBe(3);
      const after = f.rows("orders").find((o) => o.$id === rowId)!;
      expect(String(after.snapshotJson)).not.toContain("digest");
      expect(digest(String(after.snapshotJson))).not.toBe(after.snapshotChecksum);
    }
  });

  it("can stop half way, repeat, and run twice at once (H-02)", async () => {
    const f = await checkoutFixture();
    for (let i = 0; i < 5; i += 1) {
      await new Shopper(f).order();
      await finish(
        f,
        f.rows("orders").findIndex((o) => o.status === "queued"),
      );
    }
    f.clock.advanceSeconds(180 * DAY);
    const before = f.store.snapshot();
    expect(await run(f, false)).toEqual({ ...NOTHING, erased: 5 });
    expect(f.store.snapshot()).toEqual(before);
    let left = 2;
    const stops: RowStore = {
      get: (t, id) => f.store.get(t, id),
      list: (t, q) => f.store.list(t, q),
      commit: (ops) =>
        left-- > 0 ? f.store.commit(ops) : Promise.reject(new Error("the computer went off")),
    };
    await expect(run(f, true, stops)).rejects.toThrow("went off");
    const gone = () => f.rows("customers").filter((c) => c.status === "anonymised").length;
    expect(gone()).toBe(2);
    const both = await Promise.all([run(f), run(f)]);
    expect(both[0]!.erased + both[1]!.erased).toBe(3);
    expect(gone()).toBe(5);
    expect(await run(f)).toEqual(NOTHING);
    expect(f.rows("audit_logs").filter((a) => a.actionCode === "customer.erased")).toHaveLength(5);
  });

  it("reads every page, and does no more than its limit", async () => {
    const f = await checkoutFixture();
    const make = (i: number) =>
      ({
        kind: "create",
        table: "customers",
        rowId: `cus_${String(i).padStart(4, "0")}`,
        data: { status: "provisional", retainUntil: NOW, phoneSealed: "x", rev: 0 },
      }) as const;
    for (const from of [0, 100, 200]) {
      await f.store.commit(Array.from({ length: 50 }, (_, i) => make(from + i)));
      await f.store.commit(Array.from({ length: 50 }, (_, i) => make(from + 50 + i)));
    }
    expect((await run(f, false)).erased).toBe(100);
    for (const expected of [100, 100, 100, 0]) expect((await run(f)).erased).toBe(expected);
  });
});

describe("the preview command", () => {
  it("changes the file only when told to, and only under dist", async () => {
    const f = await checkoutFixture();
    await new Shopper(f).order();
    const root = resolve(import.meta.dirname, "../..");
    mkdirSync(join(root, "dist"), { recursive: true });
    const folder = mkdtempSync(join(root, "dist", "retention-"));
    try {
      const file = join(folder, "state.json");
      writeFileSync(file, JSON.stringify({ kept: 1, rows: f.store.snapshot() }));
      const text = readFileSync(file, "utf8");
      const at = createFixedClock(NOW);
      at.advanceSeconds(31 * DAY);
      const call = (...args: string[]) =>
        spawnSync(process.execPath, ["scripts/retention-preview.ts", ...args], {
          cwd: root,
          encoding: "utf8",
        });
      const base = ["--state", file, "--at", at.nowIso()];
      expect(JSON.parse(call(...base).stdout)).toMatchObject({
        mode: "preview",
        ...NOTHING,
        closed: 1,
      });
      expect(readFileSync(file, "utf8")).toBe(text);
      expect(JSON.parse(call(...base, "--apply").stdout)).toMatchObject({
        mode: "applied",
        closed: 1,
      });
      expect(JSON.parse(readFileSync(file, "utf8")).kept).toBe(1);
      expect(JSON.parse(call(...base).stdout)).toEqual({
        mode: "preview",
        ...NOTHING,
        accounts: { challenges: 0, access: 0, accounts: 0, waiting: 0 },
      });
      expect(call("--state", "tests/state.json").status).not.toBe(0);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }, 20_000);
});
