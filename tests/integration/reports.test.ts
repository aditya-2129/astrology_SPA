/** The life of a saved report, from the worker to its deletion. Made-up births only. No network. */
import { describe, expect, it } from "vitest";
import { StoreError, addSecondsIso, isAppError } from "@arthaveda/core";
import { createSimulatedSender } from "@arthaveda/astrology";
import {
  correctBirthDetails,
  decideReport,
  newVersionOf,
  openReport,
  readQuality,
  recheckReport,
  remakeReport,
  reportJobId,
  reportForCustomer,
  reportRowId,
  runRetention,
  scopedStore,
  type RowData,
  type RowOperation,
  type RowStore,
  type TableId,
} from "@arthaveda/database";
import { BIRTH } from "./astrology-fixture.ts";
import { OWNER, approveAll, contentOf, publishNow } from "./content-store-fixture.ts";
import { CLEAR_BIRTH, reportWorld, type ReportWorld } from "./report-fixture.ts";

const DAY = 86_400;
const refused = (work: Promise<unknown>) =>
  work.then(
    () => "accepted",
    (error: unknown) => {
      if (!isAppError(error)) throw error;
      return error.detailCode ?? error.code;
    },
  );
const decide = (
  w: ReportWorld,
  orderId: string,
  decision: "approved" | "rejected",
  more: { revision?: number; note?: string; store?: RowStore } = {},
) =>
  decideReport(
    { store: more.store ?? w.store, keys: w.keys, clock: w.clock },
    {
      orderId,
      revision: more.revision ?? 1,
      decision,
      ...(more.note ? { note: more.note } : {}),
      actorId: OWNER,
      requestId: "req-decide",
    },
  );
const remake = (w: ReportWorld, orderId: string, after = 1, content = w.pin) =>
  remakeReport(
    { store: w.store, clock: w.clock },
    {
      orderId,
      after,
      versions: { content, report: w.definitions.pins.report },
      actorId: OWNER,
      requestId: "req-remake",
    },
  );
const correct = (w: ReportWorld, orderId: string, birthTime: string) =>
  correctBirthDetails(
    { store: scopedStore(w.store, "birth_correction"), keys: w.keys, clock: w.clock },
    {
      orderId,
      actorId: OWNER,
      reason: "customer_corrected",
      requestId: "req-correct",
      change: { birthTime },
    },
  );
const change = (w: ReportWorld, table: TableId, rowId: string, data: RowData) =>
  w.store.commit([{ kind: "update", table, rowId, data }]);
const auditOf = (w: ReportWorld, action: string) =>
  w.rows("audit_logs").filter((row) => row.actionCode === action);
const withCommit = (
  w: ReportWorld,
  commit: (operations: readonly RowOperation[]) => Promise<void>,
): RowStore => ({ get: w.store.get.bind(w.store), list: w.store.list.bind(w.store), commit });
const savesReport = (operations: readonly RowOperation[]) =>
  operations.some((op) => op.kind === "create" && op.table === "reports");

/** An order with a report that waits for its delivery, or for a person. */
async function made(birth = CLEAR_BIRTH, languageCode = "en") {
  const w = await reportWorld();
  const { order, jobId } = await w.order(birth, { languageCode });
  expect(await w.run()).toMatchObject({ succeeded: 1 });
  return { w, id: order.$id, jobId };
}
async function delivered(birth = CLEAR_BIRTH) {
  const all = await made(birth);
  expect(await all.w.deliver()).toMatchObject({ succeeded: 1 });
  return all;
}

describe("a finished report", () => {
  it.each(["en", "hi"])("is saved once, encrypted, with its versions and costs (%s)", async (l) => {
    const { w, id, jobId } = await made(CLEAR_BIRTH, l);
    const row = await w.reportRow(id);
    const report = await w.saved(id);
    expect(row).toMatchObject({
      status: "rendered",
      languageCode: l,
      revision: 1,
      birthProfileId: (await w.orderNow(id)).birthProfileId,
      retainUntil: addSecondsIso((await w.orderNow(id)).placedAt, 210 * DAY),
    });
    expect(report).toMatchObject({
      schemaVersion: 1,
      mode: "simulated",
      language: l,
      versions: { ...w.definitions.pins, content: w.pin },
    });
    const usage = w.rows("provider_usage");
    expect(report.costs.totalMicros).toBe(usage.length * 100_000);
    expect(report.costs.calls.reduce((sum, call) => sum + call.calls, 0)).toBe(usage.length);
    expect(row.costMicros).toBe(report.costs.totalMicros);
    expect(await w.orderNow(id)).toMatchObject({
      status: "delivery_pending",
      currentReportId: row.$id,
    });
    expect((await w.job(jobId)).status).toBe("succeeded");
    // Nothing of its words is outside the encryption.
    const outside = JSON.stringify([
      { ...row, contentSealed: "" },
      w.rows("jobs"),
      w.rows("orders"),
      w.rows("provider_usage"),
      w.logs,
    ]);
    for (const { text } of [report.title, report.opening]) expect(outside).not.toContain(text);
    for (const word of ["1987", "10:47", "latitude", "Madeup"]) {
      expect(outside).not.toContain(word);
      expect(JSON.stringify(report)).not.toContain(word === "1987" ? "1987-11-23" : word);
    }
  });

  it("goes out only with the last check, and only then the customer can read it", async () => {
    const { w, id } = await made();
    const read = async () =>
      reportForCustomer({ store: w.store, keys: w.keys }, await w.orderNow(id));
    expect(await read()).toBeNull();
    expect(await w.deliver({ keys: undefined as never })).toMatchObject({ held: 1, succeeded: 0 });
    expect(await w.orderNow(id)).toMatchObject({
      status: "review_hold",
      failureCode: "engine_without_keys",
    });
    // The owner approves it, which checks again and lets the same delivery go on.
    await decide(w, id, "approved");
    // Its PDF is made and compared once more before, and nothing is calculated.
    expect(await w.deliver()).toMatchObject({ claimed: 0 });
    const sender = createSimulatedSender();
    expect(await w.run(sender)).toMatchObject({ claimed: 1, succeeded: 1 });
    expect(sender.requests).toEqual([]);
    expect(await w.deliver()).toMatchObject({ succeeded: 1 });
    expect(await read()).toEqual(await w.saved(id));
    // The report, twice its PDF, and one delivery.
    expect(w.rows("jobs")).toHaveLength(4);
  });
});

describe("a save that goes wrong", () => {
  it.each(["before", "unknown, not saved", "unknown, saved"])("%s: all or nothing", async (how) => {
    const w = await reportWorld();
    const { order, jobId } = await w.order(CLEAR_BIRTH);
    let failures = 0;
    const store = withCommit(w, async (operations) => {
      if (!savesReport(operations) || failures > 1) return w.store.commit(operations);
      failures += 1;
      if (how === "before") throw new StoreError("unavailable", "madeup");
      if (how === "unknown, saved") await w.store.commit(operations);
      throw new StoreError("unknown_outcome", "madeup");
    });
    const sender = createSimulatedSender();
    await w.run(sender, { store });
    const now = await w.orderNow(order.$id);
    const isSaved = w.rows("reports").length === 1;
    // Never a report without its order, or an order that points to nothing.
    expect(now.currentReportId !== undefined).toBe(isSaved);
    expect((await w.job(jobId)).status === "succeeded").toBe(isSaved);
    expect(w.rows("jobs").filter((job) => job.kind === "synthetic_delivery").length === 1).toBe(
      isSaved,
    );
    const asked = sender.requests.length;
    for (let n = 0; n < 3; n += 1) {
      w.clock.advanceSeconds(1_081);
      await w.run(sender);
    }
    expect(w.rows("reports")).toHaveLength(1);
    expect((await w.orderNow(order.$id)).status).toBe("delivery_pending");
    expect(sender.requests).toHaveLength(asked);
  });

  it.each(["lost on the way", "saved, but the answer is lost"])(
    "still ends with one report when one write at any step is %s",
    async (how) => {
      for (let at = 1; ; at += 1) {
        const w = await reportWorld();
        const { order } = await w.order(CLEAR_BIRTH);
        let writes = 0;
        const store = withCommit(w, async (operations) => {
          writes += 1;
          if (writes !== at) return w.store.commit(operations);
          if (how !== "lost on the way") await w.store.commit(operations);
          throw new StoreError("unknown_outcome", "The connection broke");
        });
        const sender = createSimulatedSender();
        expect(await w.run(sender, { store }), `write ${at}`).toMatchObject({ succeeded: 1 });
        if (writes < at) {
          expect(at).toBeGreaterThan(20);
          return;
        }
        expect(w.rows("reports")).toHaveLength(1);
        expect((await w.orderNow(order.$id)).status).toBe("delivery_pending");
        expect(new Set(sender.requests).size).toBe(sender.requests.length);
        const counted = w.rows("usage_counters").map((row) => Number(row.consumed));
        const used = w.rows("provider_usage").filter((row) => row.status !== "released");
        const total = used.reduce((sum, row) => sum + Number(row.estimatedMicros), 0);
        expect(counted).toEqual([total, total]);
      }
    },
    30_000,
  );

  it("two workers at once save one report, and a slow one saves nothing", async () => {
    const w = await reportWorld();
    const { order } = await w.order(CLEAR_BIRTH);
    const second = createSimulatedSender();
    let isTaken = false;
    // The first worker stands still just before saving, until its time is over.
    const store = withCommit(w, async (operations) => {
      if (savesReport(operations) && !isTaken) {
        isTaken = true;
        w.clock.advanceSeconds(1_081);
        expect(await w.run(second)).toMatchObject({ claimed: 1, succeeded: 1 });
      }
      return w.store.commit(operations);
    });
    await w.run(createSimulatedSender(), { store }).catch(() => undefined);
    expect(isTaken).toBe(true);
    expect(second.requests).toEqual([]);
    expect(w.rows("reports")).toHaveLength(1);
    expect((await w.orderNow(order.$id)).status).toBe("delivery_pending");
  });

  it("is not made while a call is open that nobody has settled", async () => {
    const w = await reportWorld();
    const { jobId } = await w.order(CLEAR_BIRTH);
    // One row of the ledger is still open when the calculation ends, as after a lost answer.
    const store = withCommit(w, async (operations) => {
      await w.store.commit(operations);
      const isCalculated = operations.some(
        (op) => op.kind === "update" && String(op.data.checkpointJson).includes('"calculate"]'),
      );
      if (!isCalculated) return;
      await change(w, "provider_usage", w.rows("provider_usage")[0]!.$id, { status: "reserved" });
    });
    expect(await w.run(createSimulatedSender(), { store })).toMatchObject({ held: 1 });
    expect((await w.job(jobId)).lastErrorCode).toBe("uncertain_operation");
    expect(w.rows("reports")).toEqual([]);
  });
});

describe("a report that was changed, exchanged or emptied", () => {
  it("is never opened or delivered", async () => {
    const { w, id } = await made();
    const { order: other } = await w.order({ ...CLEAR_BIRTH, birthTime: "11:47" });
    await w.run();
    const [mine, theirs] = [await w.reportRow(id), await w.reportRow(other.$id)];
    const wrong: RowData[] = [
      { contentChecksum: "0".repeat(64) },
      { contentSealed: theirs.contentSealed!, contentChecksum: theirs.contentChecksum! },
      { contentSealed: `${String(mine.contentSealed).slice(0, -4)}AAAA` },
      { contentSealed: null },
      { languageCode: "hi" },
      { revision: 9 },
    ];
    for (const data of wrong) {
      expect(() => openReport(w.keys, { ...mine, ...data } as typeof mine)).toThrow(/cannot be/);
    }
    expect(() => openReport(w.keys, mine)).not.toThrow();
    await change(w, "reports", mine.$id, { contentChecksum: "0".repeat(64) });
    expect(await w.deliver()).toMatchObject({ held: 1, succeeded: 1 });
    expect(await w.orderNow(id)).toMatchObject({
      status: "review_hold",
      failureCode: "report_damaged",
    });
    expect(await refused(decide(w, id, "approved"))).toBe("report_damaged");
  });

  it("waits when a text or a definition was withdrawn, changed or is gone", async () => {
    const { w, id } = await made();
    const report = await w.saved(id);
    const check = async () => {
      const order = await w.orderNow(id);
      return (await recheckReport({ store: w.store, keys: w.keys }, order, await w.reportRow(id)))
        .blocked;
    };
    expect(await check()).toEqual([]);
    const definition = await w.store.get("report_definitions", report.versions.report.id);
    await change(w, "report_definitions", definition!.$id, {
      definitionJson: String(definition!.definitionJson).replace(
        '"mostOnBorder":3',
        '"mostOnBorder":4',
      ),
    });
    expect(await check()).toEqual(["versions_changed"]);
    await change(w, "report_definitions", definition!.$id, {
      definitionJson: String(definition!.definitionJson),
    });
    const [statement] = report.chapters.flatMap((chapter) => chapter.statements);
    await w.withdraw(statement!.rule.key);
    expect(await check()).toEqual(["text_withdrawn"]);
    expect(await w.deliver()).toMatchObject({ held: 1 });
    expect((await w.orderNow(id)).failureCode).toBe("text_withdrawn");
    expect(await refused(decide(w, id, "approved"))).toBe("text_withdrawn");
    // Today's texts without that rule: a new version, and not one new call.
    await approveAll(w.owner);
    const next = await publishNow(contentOf(w.store).owner);
    const pin = { set: w.pin.set, release: next.releaseNumber, checksum: next.releaseChecksum };
    const sender = createSimulatedSender();
    expect(await remake(w, id, 1, pin)).toEqual({ revision: 2 });
    expect(await w.run(sender)).toMatchObject({ succeeded: 1 });
    expect(sender.requests).toEqual([]);
    const again = await w.saved(id, 2);
    expect(again.versions.content).toEqual(pin);
    expect(
      again.chapters.flatMap((chapter) => chapter.statements.map((s) => s.rule.key)),
    ).not.toContain(statement!.rule.key);
    expect(again.costs).toEqual(report.costs);
    expect(await w.reportRow(id, 2)).toMatchObject({ costMicros: 0 });
    expect(await w.reportRow(id, 1)).toMatchObject({ status: "superseded" });
  });
});

describe("the decision of a person", () => {
  it("lets a waiting report go out, once, with a record of it", async () => {
    const { w, id } = await made(BIRTH);
    expect(await w.orderNow(id)).toMatchObject({
      status: "review_hold",
      failureCode: "many_on_border",
    });
    expect(await w.deliver()).toMatchObject({ claimed: 0 });
    const both = await Promise.all([
      refused(decide(w, id, "approved", { note: "Reads well enough" })),
      refused(decide(w, id, "rejected")),
    ]);
    expect(both.filter((answer) => answer === "accepted")).toHaveLength(1);
    const [review] = w.rows("report_reviews");
    expect(w.rows("report_reviews")).toHaveLength(1);
    expect(review).toMatchObject({ reviewerId: OWNER, reasonCode: "many_on_border" });
    if (both[0] !== "accepted") return;
    expect(review).toMatchObject({ decision: "approved", notes: "Reads well enough" });
    const [audit] = auditOf(w, "report.approved");
    expect(JSON.parse(String(audit!.detailJson))).toEqual({
      reason: "many_on_border",
      revision: 1,
    });
    expect((await w.orderNow(id)).status).toBe("report_ready");
    expect(await w.run()).toMatchObject({ succeeded: 1 });
    expect(await w.deliver()).toMatchObject({ succeeded: 1 });
    expect(await refused(decide(w, id, "rejected"))).toBe("stale");
  });

  it("keeps a report back, also one that waits for its delivery", async () => {
    const { w, id } = await made();
    await decide(w, id, "rejected");
    expect(await w.orderNow(id)).toMatchObject({
      status: "review_hold",
      failureCode: "report_rejected",
    });
    expect(await w.deliver()).toMatchObject({ claimed: 0 });
    expect(await refused(decide(w, id, "approved"))).toBe("stale");
    // A new version may still go out, but never without a second look.
    await remake(w, id);
    expect(await w.run()).toMatchObject({ succeeded: 1 });
    expect(await w.orderNow(id)).toMatchObject({
      status: "review_hold",
      failureCode: "new_version",
    });
    expect(await w.deliver()).toMatchObject({ claimed: 0 });
    await decide(w, id, "approved", { revision: 2 });
    await w.run();
    expect(await w.deliver()).toMatchObject({ succeeded: 1 });
    expect((await w.orderNow(id)).currentReportId).toBe(reportRowId(id, 2));
  });

  it.each(["evidence_wrong", "private_detail"])(
    "can never let out what only the engine could find (%s)",
    async (code) => {
      const { w, id } = await made(BIRTH);
      const row = await w.reportRow(id);
      const quality = { ...readQuality(row)!, blocked: [code] };
      await change(w, "reports", row.$id, { qualityJson: JSON.stringify(quality) });
      expect(await refused(decide(w, id, "approved"))).toBe(code);
      const deps = { store: w.store, keys: w.keys };
      expect((await recheckReport(deps, await w.orderNow(id), row)).blocked).toEqual([]);
      // Nor without a judgement that can be read.
      for (const qualityJson of [null, "{}", "not json"]) {
        await change(w, "reports", row.$id, { qualityJson });
        expect(await refused(decide(w, id, "approved"))).toBe("report_damaged");
      }

      const { w: v, id: clear } = await made();
      const ready = await v.reportRow(clear);
      const changed = { ...readQuality(ready)!, blocked: [code] };
      await change(v, "reports", ready.$id, { qualityJson: JSON.stringify(changed) });
      expect(await v.deliver()).toMatchObject({ held: 1, succeeded: 0 });
      expect(await v.orderNow(clear)).toMatchObject({ status: "review_hold", failureCode: code });
    },
  );

  it("is refused for another version, a note with details, and any report that must be blocked", async () => {
    const { w, id } = await made(BIRTH);
    expect(await refused(decide(w, id, "approved", { revision: 2 }))).toBe("not_found");
    for (const note of ["born 1987-11-23", "see https://example.com", "call 9876543210"]) {
      expect(await refused(decide(w, id, "rejected", { note })), note).not.toBe("accepted");
    }
    const report = await w.saved(id);
    const [first] = report.chapters.flatMap((c) => c.statements);
    await w.withdraw(first!.rule.key);
    expect(await refused(decide(w, id, "approved"))).toBe("text_withdrawn");
    expect(w.rows("report_reviews")).toEqual([]);
    expect((await w.orderNow(id)).status).toBe("review_hold");
  });
});

describe("a new version", () => {
  it("is refused when anything is still open, and has only one successor", async () => {
    const { w, id } = await made();
    const both = await Promise.all([refused(remake(w, id)), refused(remake(w, id))]);
    expect(both.sort()).toEqual(["accepted", "stale"]);
    expect(await refused(remake(w, id))).toBe("stale");
    expect(await refused(remake(w, id, 2))).not.toBe("accepted");
    await w.run();
    await decide(w, id, "approved", { revision: 2 });
    await w.run();
    expect(await w.deliver()).toMatchObject({ succeeded: 1 });
    expect(await refused(remake(w, id, 2))).toBe("too_late");
  });

  it("ends at the highest number, and the page about the order still opens", async () => {
    const { w, id } = await made();
    const [first] = w.rows("jobs").filter((job) => job.$id === reportJobId(id, 1));
    const data = Object.fromEntries(
      Object.entries(first!).filter(([name]) => !name.startsWith("$")),
    );
    for (let revision = 2; revision <= 50; revision += 1) {
      const jobKey = String(first!.jobKey).replace(/\d+$/, String(revision));
      const row = { ...data, jobKey } as RowData;
      const rowId = reportJobId(id, revision);
      await w.store.commit([{ kind: "create", table: "jobs", rowId, data: row }]);
    }
    const deps = { store: w.store, clock: w.clock };
    expect(await newVersionOf(deps, await w.orderNow(id))).toEqual({
      after: 50,
      isPossible: false,
    });
    expect(await refused(remake(w, id, 50))).toBe("too_late");
  });

  it("never buys: without a finished calculation or a saved answer a person decides", async () => {
    const w = await reportWorld();
    const { order, jobId } = await w.order({ ...CLEAR_BIRTH, birthTime: null });
    await w.run();
    expect((await w.job(jobId)).lastErrorCode).toBe("birth_time_needed");
    expect(await refused(remake(w, order.$id))).toBe("answer_missing");

    const { w: v, id } = await made();
    const [answer] = v.rows("calculation_cache");
    await change(v, "calculation_cache", answer!.$id, { status: "invalid", resultSealed: null });
    await remake(v, id);
    const sender = createSimulatedSender();
    expect(await v.run(sender)).toMatchObject({ held: 1 });
    // Throwing the answers away would mean new calls and other texts.
    const next = v.rows("jobs").find((job) => job.status === "review_hold")!;
    await expect(v.release(next.$id, true)).rejects.toThrow(/only made from saved answers/);
    expect(sender.requests).toEqual([]);
    expect((await v.orderNow(id)).failureCode).toBe("answer_missing");
  });
});

describe("a correction after the report was made", () => {
  it("makes a new report from new answers, and the old one can never go out", async () => {
    const { w, id, jobId } = await made();
    const before = await w.saved(id);
    await correct(w, id, "15:20");
    expect(await w.reportRow(id, 1)).toMatchObject({ status: "superseded" });
    expect(await w.orderNow(id)).toMatchObject({ status: "queued" });
    expect((await w.orderNow(id)).currentReportId).toBeUndefined();
    expect(await w.deliver()).toMatchObject({ claimed: 0 });
    expect(await refused(decide(w, id, "approved"))).toBe("stale");
    const sender = createSimulatedSender();
    const counts = await w.run(sender);
    expect(counts.succeeded).toBe(1);
    expect(sender.requests.length).toBeGreaterThanOrEqual(8);
    const after = await w.saved(id, 2);
    expect(after.chapters).not.toEqual(before.chapters);
    // Both runs were paid for this one order.
    expect(after.costs.totalMicros).toBeGreaterThan(before.costs.totalMicros);
    expect((await w.job(jobId)).status).toBe("succeeded");
  });

  it("is too late while the report is being delivered, or after it", async () => {
    const { w, id } = await delivered();
    expect(await refused(correct(w, id, "15:20"))).toBe("too_late");
    const next = await made();
    const [job] = next.w.rows("jobs").filter((row) => row.kind === "synthetic_delivery");
    await change(next.w, "jobs", job!.$id, { status: "leased" });
    expect(await refused(correct(next.w, next.id, "15:20"))).toBe("in_progress");
    expect(await refused(remake(next.w, next.id))).toBe("in_progress");
  });
});

describe("the end of a report", () => {
  const cleanUp = (w: ReportWorld, apply = true) =>
    runRetention(
      { store: scopedStore(w.store, "retention"), clock: w.clock, files: w.files },
      { apply, requestId: "req-retention" },
    );
  const expectEmpty = (w: ReportWorld) => {
    for (const row of w.rows("reports")) {
      expect(row).toMatchObject({
        status: "expired",
        contentSealed: null,
        contentChecksum: null,
        qualityJson: null,
        birthProfileId: null,
        pdfFileId: null,
        pdfChecksum: null,
        pageCount: null,
        sizeBytes: null,
      });
    }
    expect(w.files.files.size).toBe(0);
    for (const review of w.rows("report_reviews")) expect(review.notes ?? null).toBeNull();
  };

  it("comes 180 days after the order was closed, for every version and the notes", async () => {
    const { w, id } = await made(BIRTH);
    await decide(w, id, "rejected", { note: "Too many borders" });
    await remake(w, id);
    await w.run();
    await decide(w, id, "approved", { revision: 2 });
    await w.run();
    await w.deliver();
    expect(w.rows("reports")).toHaveLength(2);
    w.clock.advanceSeconds(179 * DAY);
    expect(await cleanUp(w)).toMatchObject({ reports: 0 });
    w.clock.advanceSeconds(2 * DAY);
    expect(await cleanUp(w, false)).toMatchObject({ reports: 2 });
    expect(w.rows("reports").every((row) => row.contentSealed)).toBe(true);
    expect(await cleanUp(w)).toMatchObject({ reports: 2 });
    expectEmpty(w);
    const order = await w.orderNow(id);
    expect(order.currentReportId).toBeUndefined();
    expect(await reportForCustomer({ store: w.store, keys: w.keys }, order)).toBeNull();
    expect(await cleanUp(w)).toMatchObject({ reports: 0 });
  });

  it("comes for the reader on the day itself, also when no clean-up ran", async () => {
    const { w, id } = await delivered();
    const read = async () =>
      reportForCustomer({ store: w.store, keys: w.keys, clock: w.clock }, await w.orderNow(id));
    w.clock.advanceSeconds(180 * DAY - 60);
    expect(await read()).not.toBeNull();
    w.clock.advanceSeconds(120);
    expect((await w.reportRow(id)).contentSealed).toBeTruthy();
    expect(await read()).toBeNull();

    // An order that lost the day it was closed gives nothing away, and never more time.
    const { w: v, id: other } = await delivered();
    await change(v, "orders", other, { closedAt: null });
    const deps = { store: v.store, keys: v.keys, clock: v.clock };
    expect(await reportForCustomer(deps, await v.orderNow(other))).toBeNull();
  });

  it("comes by its own date when nothing else empties it", async () => {
    const { w } = await made();
    w.clock.advanceSeconds(211 * DAY);
    await cleanUp(w);
    expectEmpty(w);
  });
});
