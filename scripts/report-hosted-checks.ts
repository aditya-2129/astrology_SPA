/**
 * The parts of report-hosted.ts, kept apart so tests can run them. Not product code.
 *
 * Made-up orders become saved reports, with simulated answers, throwaway keys and dates in 2090.
 * They wait, are decided, made again, corrected, delivered and emptied. Results hold codes only.
 */
import {
  canonicalJson,
  createLogger,
  digest,
  isAppError,
  latestEndDate,
  type SavedReport,
} from "@arthaveda/core";
import { createSimulatedSender } from "@arthaveda/astrology";
import {
  correctBirthDetails,
  createOrdersRepository,
  decideReport,
  openReport,
  remakeReport,
  reportForCustomer,
  reportRowId,
  runRetention,
  scopedStore,
  sealReport,
  type ContentImport,
  type MadeUpBirth,
  type RowData,
  type RowOperation,
  type RowStore,
} from "@arthaveda/database";
import { handleDeliveryRequest } from "@arthaveda/delivery-engine";
import {
  BIRTH,
  LEASE,
  askedTwice,
  checksOn,
  type CalculationCheckInput,
  type World,
} from "./astrology-hosted-checks.ts";
import { expect, outcomeOf } from "./checkout-hosted-checks.ts";
import { confirmed, publishForChecks } from "./report-hosted-shared.ts";

/** The tables of the migrations 0012 and 0013. */
export const REPORT_TABLES = [
  "form_definitions",
  "report_definitions",
  "pdf_templates",
  "reports",
  "report_reviews",
] as const;
/** Everything the plan may create. Anything else in it stops the run. */
export const isReportTable = (resourceKey: string) =>
  /^(table|column|index):(form_definitions|report_definitions|pdf_templates|reports|report_reviews)(\.|$)/.test(
    resourceKey,
  );
const ACTOR = "hosted-check";
/** Its report goes out by itself. */
const CLEAR: MadeUpBirth = { ...BIRTH, birthTime: "10:47" };
/** Too much is near a border, so a person decides. */
const UNSURE: MadeUpBirth = { ...BIRTH, birthDate: "1987-11-23", birthTime: "04:47" };
/** Close to the largest report that may be saved at all. */
const LARGEST = 990_000;

const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => "accepted",
    (error: unknown) => {
      if (!isAppError(error)) throw error;
      return error.detailCode ?? error.code;
    },
  );
const savesReport = (operations: readonly RowOperation[]) =>
  operations.some((op) => op.kind === "create" && op.table === "reports");

export async function runReportChecks(
  input: CalculationCheckInput & { readonly content: readonly ContentImport[] },
) {
  const { shared, extras } = await publishForChecks(input, input.content);
  const { tag, check, runAll, measured } = checksOn({
    ...input,
    isShared: shared.isMine,
    extras,
  });
  const requestId = `cli_${tag}`;

  /** One world with the few things a report can go through. */
  const on = (w: World) => {
    const row = async (id: string, revision = 1) =>
      (await w.store.get("reports", reportRowId(id, revision)))!;
    const order = async (id: string) =>
      (await createOrdersRepository({ store: w.store, clock: w.clock }).getById(id))!;
    return {
      row,
      order,
      deps: { store: w.store, keys: w.keys, clock: w.clock },
      async isAt(id: string, status: string, code?: string) {
        const now = await order(id);
        const is = `${now.status}:${now.failureCode ?? ""}`;
        expect(now.status === status && (!code || now.failureCode === code), `order:${is}`);
      },
      async deliver() {
        const response = await handleDeliveryRequest(
          { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 3 }) },
          {
            store: w.store,
            clock: w.clock,
            keys: w.keys,
            files: w.files,
            logger: createLogger((line) => void w.logs.push(line)),
          },
        );
        expect(response.status === 200, `deliver:${response.body.code}`);
        return response.body.counts;
      },
      decide: (orderId: string, decision: "approved" | "rejected", revision = 1) =>
        confirmed(() =>
          decideReport(
            { store: w.store, keys: w.keys, clock: w.clock },
            { orderId, revision, decision, actorId: ACTOR, requestId },
          ),
        ),
      remake: (orderId: string, after = 1) =>
        confirmed(() =>
          remakeReport(
            { store: w.store, clock: w.clock },
            {
              orderId,
              after,
              versions: { content: extras.content, report: extras.definitions.report },
              actorId: ACTOR,
              requestId,
            },
          ),
        ),
      change: (rowId: string, data: RowData) =>
        confirmed(() => w.store.commit([{ kind: "update", table: "reports", rowId, data }])),
      async read(id: string): Promise<SavedReport | null> {
        return reportForCustomer({ store: w.store, keys: w.keys, clock: w.clock }, await order(id));
      },
    };
  };

  return runAll([
    () =>
      check("R1", "Order to customer: saved once, encrypted, closed to strangers", async (w) => {
        const r = on(w);
        const { order, jobId } = await w.order(CLEAR, { languageCode: "hi" });
        const before = { ...w.use };
        const startedMs = Date.now();
        const sender = createSimulatedSender();
        const counts = await w.run(sender);
        const job = await w.jobs.getById(jobId);
        expect(
          counts.succeeded === 1,
          `not_done:${job?.status}:${job?.stage}:${job?.lastErrorCode}`,
        );
        measured.secondsPerReport = Math.round((Date.now() - startedMs) / 1000);
        measured.readsPerReport = w.use.reads - before.reads;
        measured.writesPerReport = w.use.writes - before.writes;
        expect(!askedTwice(sender), "asked_twice");
        await r.isAt(order.$id, "delivery_pending");
        expect((await r.read(order.$id)) === null, "read_too_early");
        expect((await r.deliver()).succeeded === 1, "not_delivered");
        const report = await r.read(order.$id);
        expect(report?.language === "hi" && report.revision === 1, "not_readable");
        measured.sealedCharacters = String((await r.row(order.$id)).contentSealed).length;
        const text = JSON.stringify([
          await w.rowsOf("reports"),
          await w.rowsOf("orders"),
          await w.rowsOf("jobs"),
          await w.rowsOf("audit_logs"),
          w.logs,
        ]);
        const words = [report.title.text, report.opening.text, "19.07", "72.88", "10:47"];
        for (const [n, word] of words.entries()) expect(!text.includes(word), `readable:${n}`);
        for (const table of REPORT_TABLES) {
          const [mine] = [...(await w.rowsOf(table)), ...shared.idsOf(table)];
          const id = typeof mine === "string" ? mine : (mine?.$id ?? "none");
          const read = await outcomeOf(() => input.outsider.getRow(table, id));
          expect(read === "refused" || read === "hidden", `read:${table}:${read}`);
          const list = await outcomeOf(() => input.outsider.listRows(table));
          expect(list === "refused", `list:${table}:${list}`);
        }
      }),
    () =>
      check("R2", "The largest report fits and comes back unchanged", async (w) => {
        const r = on(w);
        const { order } = await w.order(CLEAR);
        expect((await w.run(createSimulatedSender())).succeeded === 1, "not_done");
        const row = await r.row(order.$id);
        const report = openReport(w.keys, row);
        const room = LARGEST - canonicalJson(report).length;
        // Different characters, so that nothing on the way can make it smaller.
        let filler = "";
        for (let n = 0; filler.length < room; n += 1) filler += digest(`${tag}-${n}`);
        const large: SavedReport = {
          ...report,
          opening: { ...report.opening, text: report.opening.text + filler.slice(0, room) },
        };
        const { rowId, contentSealed, contentChecksum } = sealReport(w.keys, large);
        measured.largestSealedCharacters = contentSealed.length;
        await r.change(rowId, { contentSealed, contentChecksum });
        const again = openReport(w.keys, await r.row(order.$id));
        expect(canonicalJson(again) === canonicalJson(large), "changed");
      }),
    () =>
      check("R3", "A failed or lost save: a report with its order, or neither", async (w) => {
        const r = on(w);
        const { order } = await w.order(CLEAR);
        const sender = createSimulatedSender();
        const real = w.store.commit.bind(w.store);
        let failures = 0;
        const broken: RowStore = {
          ...w.store,
          async commit(operations) {
            if (!savesReport(operations) || failures > 0) return real(operations);
            failures += 1;
            // One broken operation at the end: the project itself must take back all others.
            const wrong = { kind: "update", table: "reports", rowId: `gone_${tag}`, data: {} };
            return real([...operations, wrong as RowOperation]);
          },
        };
        await w.runOn(broken, sender).catch(() => undefined);
        expect(failures === 1, "never_tried");
        const asked = sender.requests.length;
        const isSaved = (await w.rowsOf("reports")).length === 1;
        const now = await r.order(order.$id);
        expect(Boolean(now.currentReportId) === isSaved, "half_saved");
        for (let n = 0; n < 3; n += 1) {
          w.clock.advanceSeconds(LEASE + 1);
          await w.run(sender);
        }
        expect((await w.rowsOf("reports")).length === 1, "not_saved_later");
        await r.isAt(order.$id, "delivery_pending");
        expect(sender.requests.length === asked, "asked_again");
      }),
    () =>
      check("R4", "Two workers at the same moment save one report", async (w) => {
        const r = on(w);
        const { order } = await w.order(CLEAR);
        const sender = createSimulatedSender();
        await Promise.all([w.run(sender), w.run(sender)]);
        for (let n = 0; n < 3; n += 1) {
          w.clock.advanceSeconds(LEASE + 1);
          await w.run(sender);
        }
        expect((await w.rowsOf("reports")).length === 1, "reports");
        expect(!askedTwice(sender), "asked_twice");
        await r.isAt(order.$id, "delivery_pending");
      }),
    () =>
      check("R5", "A changed or exchanged report never goes out", async (w) => {
        const r = on(w);
        const one = await w.order(CLEAR);
        const two = await w.order({ ...CLEAR, birthTime: "11:47" });
        await w.run(createSimulatedSender());
        await w.run(createSimulatedSender());
        const theirs = await r.row(two.order.$id);
        await r.change(reportRowId(one.order.$id, 1), {
          contentSealed: theirs.contentSealed!,
          contentChecksum: theirs.contentChecksum!,
        });
        await r.change(theirs.$id, { contentChecksum: "0".repeat(64) });
        expect((await r.deliver()).held === 2, "not_held");
        for (const { order } of [one, two]) {
          await r.isAt(order.$id, "review_hold", "report_damaged");
          expect((await r.read(order.$id)) === null, "readable");
          expect((await codeOf(r.decide(order.$id, "approved"))) !== "accepted", "approved");
        }
      }),
    () =>
      check("R6", "A waiting report: two decisions at once, one counts", async (w) => {
        const r = on(w);
        const { order } = await w.order(UNSURE);
        expect((await w.run(createSimulatedSender())).succeeded === 1, "not_done");
        await r.isAt(order.$id, "review_hold", "many_on_border");
        expect((await r.deliver()).claimed === 0, "went_out");
        const both = await Promise.all([
          codeOf(r.decide(order.$id, "approved")),
          codeOf(r.decide(order.$id, "approved")),
        ]);
        expect(both.filter((c) => c === "accepted").length === 1, `both:${both.join()}`);
        expect((await w.rowsOf("report_reviews")).length === 1, "reviews");
        expect((await w.run(createSimulatedSender())).succeeded === 1, "pdf_not_made");
        expect((await r.deliver()).succeeded === 1, "not_delivered");
        expect((await r.read(order.$id)) !== null, "not_readable");
      }),
    () =>
      check("R7", "Kept back and made again: a new version without any call", async (w) => {
        const r = on(w);
        const { order } = await w.order(CLEAR);
        const sender = createSimulatedSender();
        expect((await w.run(sender)).succeeded === 1, "not_done");
        const asked = sender.requests.length;
        await r.decide(order.$id, "rejected");
        await r.isAt(order.$id, "review_hold", "report_rejected");
        const both = await Promise.all([codeOf(r.remake(order.$id)), codeOf(r.remake(order.$id))]);
        expect(both.filter((c) => c === "accepted").length === 1, `both:${both.join()}`);
        expect((await w.run(sender)).succeeded === 1, "not_made");
        expect(sender.requests.length === asked, "asked_again");
        const [first, second] = [await r.row(order.$id, 1), await r.row(order.$id, 2)];
        const [a, b] = [openReport(w.keys, first), openReport(w.keys, second)];
        expect(canonicalJson(a.versions) === canonicalJson(b.versions), "versions");
        await r.isAt(order.$id, "review_hold", "new_version");
        expect((await r.deliver()).claimed === 0, "went_out_unread");
        await r.decide(order.$id, "approved", 2);
        expect((await w.run(sender)).succeeded === 1, "pdf_not_made");
        expect(sender.requests.length === asked, "asked_for_pdf");
        expect((await r.deliver()).succeeded === 1, "not_delivered");
        expect((await r.read(order.$id))?.revision === 2, "revision");
      }),
    () =>
      check("R8", "A correction replaces the report, and the end empties all", async (w) => {
        const r = on(w);
        const { order } = await w.order(CLEAR);
        expect((await w.run(createSimulatedSender())).succeeded === 1, "not_done");
        await confirmed(() =>
          correctBirthDetails(
            { store: scopedStore(w.store, "birth_correction"), keys: w.keys, clock: w.clock },
            {
              orderId: order.$id,
              actorId: ACTOR,
              reason: "hosted_check",
              requestId,
              change: { birthTime: "15:20" },
            },
          ),
        );
        expect((await r.row(order.$id)).status === "superseded", "old_still_valid");
        expect((await r.deliver()).claimed === 0, "old_went_out");
        expect((await codeOf(r.decide(order.$id, "approved"))) !== "accepted", "old_approved");
        expect((await w.run(createSimulatedSender())).succeeded === 1, "not_made");
        const lastDate = Date.parse(latestEndDate(order.placedAt));
        w.clock.advanceSeconds(Math.ceil((lastDate - w.clock.nowMs()) / 1000) + 1);
        await confirmed(() =>
          runRetention(
            { store: scopedStore(w.store, "retention"), clock: w.clock, files: w.files },
            { apply: true, requestId },
          ),
        );
        const reports = await w.rowsOf("reports");
        expect(reports.length === 2, `reports:${reports.length}`);
        const isEmpty = (v: unknown) => (v ?? null) === null;
        expect(
          reports.every((row) => isEmpty(row.contentSealed) && isEmpty(row.contentChecksum)),
          "not_emptied",
        );
        expect((await r.read(order.$id)) === null, "readable");
      }),
  ]);
}
