/** A person corrects the birth details of a waiting order: groups C and W of the Phase 08 plan. */
import { describe, expect, it } from "vitest";
import { StoreError, createSeededIdSource, createLogger } from "@arthaveda/core";
import { createSimulatedSender, type SimulatedSender } from "@arthaveda/astrology";
import {
  correctBirthDetails,
  releaseHeldCalculation,
  runRetention,
  scopedStore,
  type BirthChange,
  type RowStore,
} from "@arthaveda/database";
import { handleReportRequest } from "../../functions/report-engine/src/handler.ts";
import { BIRTH, NOW, TOWN, astrologyFixture } from "./astrology-fixture.ts";
import { Shopper, checkoutFixture } from "./checkout-fixture.ts";
import { filesOf, quickPdf } from "./pdf-fixture.ts";
import { PUBLISHED } from "./published-fixture.ts";
import { buildSyntheticBirthOrderInput, type MadeUpBirth } from "@arthaveda/database";

function world() {
  const f = astrologyFixture({ start: PUBLISHED.start });
  let runs = 0;
  let orders = 0;
  const logs: string[] = [];
  const order = (birth: MadeUpBirth = BIRTH) =>
    f.orders.createWithJob(
      buildSyntheticBirthOrderInput(f.keys, `syn-correct-key-${String((orders += 1))}`, birth, {
        content: PUBLISHED.pin,
        definitions: PUBLISHED.definitions.pins,
      }),
    );
  const run = async (sender: SimulatedSender, store: RowStore = f.store) => {
    runs += 1;
    const { body } = await handleReportRequest(
      { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 5 }) },
      {
        store,
        clock: f.clock,
        idSource: createSeededIdSource(`correct-${runs}`),
        logger: createLogger((line) => void logs.push(line)),
        calculation: { sender, keys: f.keys, sleep: async () => undefined },
        pdf: { maker: quickPdf(), files: filesOf(f.store) },
      },
    );
    return body.counts;
  };
  const correct = (orderId: string, change: BirthChange, store: RowStore = f.store) =>
    correctBirthDetails(
      { store: scopedStore(store, "birth_correction"), keys: f.keys, clock: f.clock },
      { orderId, actorId: "owner-1", reason: "customer_corrected", requestId: "cli_t", change },
    );
  const orderRow = (id: string) => f.rows("orders").find((o) => o.$id === id)!;
  return { ...f, logs, order, run, correct, orderRow };
}
const refused = (work: Promise<unknown>) =>
  work.then(
    () => "accepted",
    (error: { detailCode?: string; code: string }) => error.detailCode ?? error.code,
  );

describe("correcting birth details (C)", () => {
  it("a held order without a time goes on once a person adds it", async () => {
    const w = world();
    const { order, jobId } = await w.order({ ...BIRTH, birthTime: null });
    const sender = createSimulatedSender();
    expect(await w.run(sender)).toMatchObject({ held: 1 });
    expect(await refused(w.correct(order.$id, { birthTime: "05:30" }))).toBe("birth_time_needed");
    const done = await w.correct(order.$id, { precision: "exact", birthTime: "05:30" });
    expect(done.revision).toBe(2);
    expect(await w.job(jobId)).toMatchObject({ status: "queued", attempt: 0, stage: "start" });
    expect(w.orderRow(order.$id)).toMatchObject({
      status: "queued",
      birthProfileId: done.birthProfileId,
    });
    expect(await w.run(sender)).toMatchObject({ succeeded: 1 });

    const [old, now] = w.rows("birth_profiles");
    expect(old).toMatchObject({ subjectSealed: null, placeSealed: null, inputHash: null });
    expect(old!.erasedAt).toBe(NOW);
    expect(now).toMatchObject({ revision: 2, profileGroupId: old!.$id, isActive: true });
    const audit = w.rows("audit_logs").find((a) => a.actionCode === "order.birth_corrected")!;
    expect(audit).toMatchObject({ outcome: "success", resourceId: order.$id });
    // A reason code and counts. Nothing that was changed.
    expect(JSON.parse(String(audit.detailJson))).toEqual({
      reason: "customer_corrected",
      revision: 2,
      answers: 0,
    });
    expect(JSON.stringify([w.rows("jobs"), w.rows("orders"), w.logs])).not.toContain("05:30");
  });

  it("never uses an answer about the old details, and empties all of them", async () => {
    const w = world();
    const { order, jobId } = await w.order();
    const first = createSimulatedSender({
      fault: (path) => (path === "sarvashtak" ? { kind: "status", status: 429 } : undefined),
    });
    expect(await w.run(first)).toMatchObject({ retried: 1 });
    const saved = w.rows("calculation_cache");
    expect(saved.length).toBeGreaterThan(4);
    await w.correct(order.$id, { birthTime: "14:20" });
    expect(await w.job(jobId)).toMatchObject({ status: "retry_wait", attempt: 0 });
    for (const row of w.rows("calculation_cache")) {
      expect(row).toMatchObject({ status: "invalid", resultSealed: null, birthProfileId: null });
    }
    const second = createSimulatedSender();
    expect(await w.run(second)).toMatchObject({ succeeded: 1 });
    // Everything is asked again, and the money of both runs counts for the order.
    expect(second.requests.length).toBeGreaterThanOrEqual(8);
    expect(second.requests).toContain("birth_details");
  });

  it("stops at three rupees, however often details are corrected", async () => {
    const w = world();
    const { order, jobId } = await w.order();
    const sender = createSimulatedSender({
      fault: (path) => (path.startsWith("sub_vdasha") ? { kind: "cut" } : undefined),
    });
    let paid = 0;
    for (const birthTime of ["05:10", "06:10", "07:10", "08:10", "09:10"]) {
      await w.run(sender);
      if ((await w.job(jobId)).lastErrorCode === "budget_exhausted") break;
      paid += 1;
      await w.correct(order.$id, { birthTime });
    }
    expect(paid).toBe(3);
    expect(sender.requests.length * 100_000).toBeLessThanOrEqual(3_000_000);
    expect(await w.job(jobId)).toMatchObject({ status: "review_hold" });
  });

  it("a person confirms an unsure offset, and the result says so", async () => {
    const w = world();
    const birthDate = "1950-03-04";
    const { order, jobId } = await w.order({
      ...BIRTH,
      birthDate,
      town: { ...TOWN, latitude: 18.98 },
    });
    await w.run(createSimulatedSender());
    expect(await w.job(jobId)).toMatchObject({ lastErrorCode: "offset_unsure" });
    // Saving the same again would only hold it again.
    expect(await refused(w.correct(order.$id, { birthTime: "05:10" }))).toBe("offset_unsure");
    expect(await refused(w.correct(order.$id, { offsetSeconds: 90_000 }))).toBe("offset");
    // Minutes instead of seconds, or the wrong sign.
    for (const offsetSeconds of [330, -17_460]) {
      expect(await refused(w.correct(order.$id, { offsetSeconds }))).toBe("offset_far");
    }
    await w.correct(order.$id, { offsetSeconds: 17_460 });
    expect(await w.run(createSimulatedSender())).toMatchObject({ succeeded: 1 });
  });

  it("refuses impossible values, and orders that cannot be corrected", async () => {
    const w = world();
    const { order, jobId } = await w.order();
    const wrong: [BirthChange, string][] = [
      [{ birthDate: "1987-02-30" }, "birth_date"],
      [{ birthDate: "2020-01-01" }, "birth_date"],
      [{ birthTime: "25:00" }, "birth_time_needed"],
      [{ precision: "approximate" }, "margin"],
      [{ name: "" }, "name"],
      [
        {
          town: { ...TOWN, zone: "America/New_York" },
          birthDate: "1987-04-05",
          birthTime: "02:30",
        },
        "clock_never",
      ],
      [
        {
          town: { ...TOWN, zone: "America/New_York" },
          birthDate: "1987-10-25",
          birthTime: "01:30",
        },
        "clock_twice",
      ],
      // The PDF could not show it.
      [{ name: "தமிழ்" }, "letters_unknown"],
    ];
    for (const [change, code] of wrong)
      expect(await refused(w.correct(order.$id, change))).toBe(code);
    expect(w.rows("birth_profiles")).toHaveLength(1);

    const lost = createSimulatedSender({
      fault: (path) => (path === "planets" ? { kind: "lost" } : undefined),
    });
    await w.run(lost);
    // First somebody has to say what became of the money.
    expect(await refused(w.correct(order.$id, { birthTime: "05:10" }))).toBe("call_open");
    await releaseHeldCalculation(
      { store: scopedStore(w.store, "calculation_review"), clock: w.clock },
      { jobId, actorId: "owner-1", reason: "checked", requestId: "cli_t" },
    );
    await w.correct(order.$id, { birthTime: "05:10" });
    expect(await w.run(createSimulatedSender())).toMatchObject({ succeeded: 1 });
    // Its report exists, and is not delivered yet. After the delivery nothing can be corrected.
    await w.store.commit([
      { kind: "update", table: "orders", rowId: order.$id, data: { status: "completed" } },
    ]);
    expect(await refused(w.correct(order.$id, { birthTime: "06:10" }))).toBe("too_late");

    const late = await w.order();
    w.clock.advanceSeconds(211 * 86_400);
    expect(await refused(w.correct(late.order.$id, { birthTime: "05:10" }))).toBe("too_late");
  });
});

describe("at the same moment (W)", () => {
  /** Runs `other` after everything was read and right before the correction is saved. */
  const racing = (store: RowStore, other: () => Promise<unknown>): RowStore => {
    let first = true;
    return {
      get: store.get.bind(store),
      list: store.list.bind(store),
      commit: async (ops) => {
        if (first) {
          first = false;
          await other();
        }
        return store.commit(ops);
      },
    };
  };

  it("a worker that took the order wins against a correction", async () => {
    const w = world();
    const { order } = await w.order();
    const sender = createSimulatedSender();
    const store = racing(w.store, () => w.run(sender));
    expect(await refused(w.correct(order.$id, { birthTime: "05:10" }, store))).toBe("stale");
    expect(w.rows("birth_profiles")).toHaveLength(1);
    expect(w.rows("birth_profiles")[0]!.erasedAt ?? null).toBeNull();
    expect(w.orderRow(order.$id).currentReportId).toBe(w.rows("reports")[0]!.$id);
  });

  it("two corrections: one is saved", async () => {
    const w = world();
    const { order } = await w.order();
    const both = await Promise.all([
      refused(w.correct(order.$id, { birthTime: "05:10" })),
      refused(w.correct(order.$id, { birthTime: "06:10" })),
    ]);
    expect(both.sort()).toEqual(["accepted", "stale"]);
    expect(w.rows("birth_profiles")).toHaveLength(2);
  });

  it("after a lost answer, somebody else's correction is not reported as one's own", async () => {
    const w = world();
    const { order } = await w.order();
    const by = (actorId: string, birthTime: string, store: RowStore = w.store) =>
      refused(
        correctBirthDetails(
          { store: scopedStore(store, "birth_correction"), keys: w.keys, clock: w.clock },
          {
            orderId: order.$id,
            actorId,
            reason: "customer_corrected",
            requestId: "cli_t",
            change: { birthTime },
          },
        ),
      );
    const lost: RowStore = {
      get: w.store.get.bind(w.store),
      list: w.store.list.bind(w.store),
      commit: async () => {
        expect(await by("owner-2", "11:11")).toBe("accepted");
        throw new StoreError("unknown_outcome", "lost");
      },
    };
    expect(await by("owner-1", "22:22", lost)).toBe("unknown_outcome");
    const kept: RowStore = {
      ...lost,
      commit: async (ops) => {
        await w.store.commit(ops);
        throw new StoreError("unknown_outcome", "lost");
      },
    };
    expect(await by("owner-1", "22:22", kept)).toBe("accepted");
  });

  it("a cancellation wins, and nothing about the person comes back", async () => {
    const g = await checkoutFixture();
    const shopper = new Shopper(g);
    const ref = await shopper.order();
    const [order] = g.rows("orders");
    const correct = (store: RowStore) =>
      refused(
        correctBirthDetails(
          { store: scopedStore(store, "birth_correction"), keys: g.keys, clock: g.clock },
          {
            orderId: order!.$id,
            actorId: "owner-1",
            reason: "customer_corrected",
            requestId: "cli_t",
            change: { birthTime: "05:10" },
          },
        ),
      );
    const cancel = () => shopper.call("POST orders/[ref]/cancel", ref, { body: { confirm: true } });
    expect(await correct(racing(g.store, cancel))).toBe("stale");
    expect(g.rows("birth_profiles")).toHaveLength(1);
    expect(g.rows("birth_profiles")[0]).toMatchObject({ subjectSealed: null, isActive: false });
    expect(await correct(g.store)).toBe("too_late");
  });

  it("the clean-up on the last day wins against a correction", async () => {
    const w = world();
    const { order } = await w.order();
    // One second before the details are due, and the clean-up runs one second later.
    w.clock.advanceSeconds(180 * 86_400 - 1);
    const cleanUp = async () => {
      w.clock.advanceSeconds(31 * 86_400);
      await runRetention(
        { store: scopedStore(w.store, "retention"), clock: w.clock },
        { apply: true, requestId: "cli_t" },
      );
    };
    const outcome = await refused(
      w.correct(order.$id, { birthTime: "05:10" }, racing(w.store, cleanUp)),
    );
    expect(["stale", "too_late"]).toContain(outcome);
    expect(w.rows("birth_profiles")).toHaveLength(1);
    expect(w.rows("birth_profiles")[0]).toMatchObject({ subjectSealed: null, isActive: false });
  });

  it("after a correction, cancelling and the clean-up still empty everything", async () => {
    for (const how of ["cancel", "clean-up"] as const) {
      const g = await checkoutFixture();
      const shopper = new Shopper(g);
      const ref = await shopper.order();
      const orderId = g.rows("orders")[0]!.$id;
      await correctBirthDetails(
        { store: scopedStore(g.store, "birth_correction"), keys: g.keys, clock: g.clock },
        {
          orderId,
          actorId: "owner-1",
          reason: "customer_corrected",
          requestId: "cli_t",
          change: { birthTime: "05:10" },
        },
      );
      if (how === "cancel") {
        const answer = await shopper.call("POST orders/[ref]/cancel", ref, {
          body: { confirm: true },
        });
        expect(answer.status).toBe(200);
      } else {
        for (const days of [31, 181]) {
          g.clock.advanceSeconds(days * 86_400);
          await runRetention(
            { store: scopedStore(g.store, "retention"), clock: g.clock },
            { apply: true, requestId: "cli_t" },
          );
        }
      }
      expect(g.rows("birth_profiles")).toHaveLength(2);
      for (const row of g.rows("birth_profiles")) {
        expect(row, how).toMatchObject({
          subjectSealed: null,
          placeSealed: null,
          inputHash: null,
          isActive: false,
        });
      }
    }
  });
});
