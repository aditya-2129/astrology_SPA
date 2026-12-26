/**
 * The parts of pdf-hosted.ts, kept apart so tests can run them. Not product code.
 *
 * Made-up orders become PDFs in the real private store, with simulated answers, throwaway keys and
 * dates in 2090. Results hold codes and counts only.
 */
import { latestEndDate } from "@arthaveda/core";
import { createSimulatedSender } from "@arthaveda/astrology";
import {
  correctBirthDetails,
  decideReport,
  createOrdersRepository,
  openPdf,
  pdfFileId,
  remakePdf,
  reportRowId,
  runRetention,
  scopedStore,
  type ContentImport,
  type FileStore,
  type MadeUpBirth,
  type RowData,
} from "@arthaveda/database";
import { handleDeliveryRequest } from "@arthaveda/delivery-engine";
import { readPdf } from "@arthaveda/pdf";
import {
  BIRTH,
  LEASE,
  askedTwice,
  checksOn,
  type CalculationCheckInput,
  type World,
} from "./astrology-hosted-checks.ts";
import { expect, reasonOf } from "./checkout-hosted-checks.ts";
import { confirmed, publishForChecks } from "./report-hosted-shared.ts";

const ACTOR = "hosted-check";
/** Its report goes out by itself. */
const CLEAR: MadeUpBirth = { ...BIRTH, birthTime: "10:47" };

/** How a stranger without a key gets on with one file: "refused", "hidden" or "open". */
export type FileProbe = (fileId: string) => Promise<string>;

export async function runPdfChecks(
  input: CalculationCheckInput & {
    readonly content: readonly ContentImport[];
    readonly stranger: FileProbe;
  },
) {
  const { shared, extras } = await publishForChecks(input, input.content);
  const { tag, check, runAll, measured } = checksOn({
    ...input,
    isShared: shared.isMine,
    extras,
  });
  const requestId = `cli_${tag}`;

  const on = (w: World) => {
    const row = async (id: string, revision = 1) =>
      (await w.store.get("reports", reportRowId(id, revision)))!;
    const statusOf = async (id: string) => {
      const order = await createOrdersRepository({ store: w.store, clock: w.clock }).getById(id);
      return `${order?.status}:${order?.failureCode ?? ""}`;
    };
    return {
      row,
      async isAt(id: string, status: string) {
        const now = await statusOf(id);
        expect(now === status, `order:${now}`);
      },
      open: async (id: string, revision = 1) =>
        openPdf({ files: w.files, keys: w.keys }, await row(id, revision)),
      async deliver() {
        const response = await handleDeliveryRequest(
          { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 1 }) },
          { store: w.store, clock: w.clock, keys: w.keys, files: w.files },
        );
        return response.body.counts;
      },
      /** As the engine would: after a dropped connection it goes on where it stopped. */
      async made(sender = createSimulatedSender()) {
        for (let n = 0; n < 4; n += 1) {
          if ((await w.run(sender)).succeeded === 1) return true;
          w.clock.advanceSeconds(LEASE + 1);
        }
        return false;
      },
      async delivered() {
        for (let n = 0; n < 4; n += 1) {
          if ((await this.deliver()).succeeded === 1) return true;
          w.clock.advanceSeconds(LEASE + 1);
        }
        return false;
      },
      change: (rowId: string, data: RowData) =>
        confirmed(() => w.store.commit([{ kind: "update", table: "reports", rowId, data }])),
      /** A finished order with its PDF. */
      async finished() {
        const { order } = await w.order(CLEAR);
        expect(await this.made(), "not_done");
        expect(await this.delivered(), "not_delivered");
        return order;
      },
      /** The same run, with something wrong in the store for files. */
      runWith: (files: FileStore) =>
        w.runOn(w.store, createSimulatedSender(), {}, files).catch(() => undefined),
      async later() {
        for (let n = 0; n < 3; n += 1) {
          w.clock.advanceSeconds(LEASE + 1);
          await w.run(createSimulatedSender());
        }
      },
    };
  };

  return runAll([
    () =>
      check("P1", "Saved, encrypted, read back whole, closed to strangers", async (w) => {
        const r = on(w);
        const { order } = await w.order(CLEAR, { languageCode: "hi" });
        const startedMs = Date.now();
        expect(await r.made(), "not_done");
        measured.secondsPerOrder = Math.round((Date.now() - startedMs) / 1000);
        await r.isAt(order.$id, "delivery_pending:");
        const row = await r.row(order.$id);
        const pdf = await r.open(order.$id);
        measured.pdfBytes = pdf.length;
        expect((await readPdf(pdf)).length === row.pageCount, "pages");
        const saved = (await w.files.read(pdfFileId(row.$id)))!;
        measured.storedBytes = saved.length;
        expect(!saved.includes("%PDF") && !saved.includes("JVBERi"), "readable");
        const answer = await input.stranger(pdfFileId(row.$id));
        expect(answer === "refused" || answer === "hidden", `stranger:${answer}`);
        expect(await r.delivered(), "not_delivered");
      }),
    () =>
      check("P2", "A broken upload is found and replaced", async (w) => {
        const r = on(w);
        const { order } = await w.order(CLEAR);
        let isBroken = false;
        await r.runWith({
          ...w.files,
          async create(id, content) {
            if (isBroken) return w.files.create(id, content);
            isBroken = true;
            // Half of it arrives, and the answer says it is there already.
            await w.files.create(id, content.slice(0, content.length / 2));
            return w.files.create(id, content);
          },
        });
        await r.later();
        expect(isBroken && w.files.ids.size === 1, "files");
        await r.isAt(order.$id, "delivery_pending:");
        await r.open(order.$id);
      }),
    () =>
      check("P3", "Two workers at the same moment leave one PDF", async (w) => {
        const r = on(w);
        const { order } = await w.order(CLEAR);
        const sender = createSimulatedSender();
        await Promise.all([w.run(sender), w.run(sender)]);
        await r.later();
        expect(!askedTwice(sender) && w.files.ids.size === 1, "twice");
        await r.isAt(order.$id, "delivery_pending:");
        await r.open(order.$id);
      }),
    () =>
      check("P4", "A wrong checksum or another order's file never goes out", async (w) => {
        const r = on(w);
        const one = await w.order(CLEAR);
        const two = await w.order({ ...CLEAR, birthTime: "11:47" });
        expect((await r.made()) && (await r.made()), "not_done");
        const [first, second] = [await r.row(one.order.$id), await r.row(two.order.$id)];
        const theirs = (await w.files.read(pdfFileId(second.$id)))!;
        await w.files.remove(pdfFileId(first.$id));
        await w.files.create(pdfFileId(first.$id), theirs);
        await r.change(second.$id, { pdfChecksum: "0".repeat(64) });
        for (const { order } of [one, two]) {
          const code = await r.open(order.$id).then(() => "open", reasonOf);
          expect(code !== "open", "opened");
          expect((await r.deliver()).held === 1, "not_held");
        }
        for (const { order } of [one, two]) await r.isAt(order.$id, "review_hold:pdf_lost");
      }),
    () =>
      check("P5", "A correction gets a new PDF, and the old one never goes out", async (w) => {
        const r = on(w);
        const { order } = await w.order(CLEAR);
        expect(await r.made(), "not_done");
        await r.open(order.$id);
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
        expect((await r.deliver()).claimed === 0, "old_went_out");
        expect(await r.made(), "not_made");
        // A second version waits for a person. Its PDF comes after the approval.
        await confirmed(() =>
          decideReport(
            { store: w.store, keys: w.keys, clock: w.clock },
            { orderId: order.$id, revision: 2, decision: "approved", actorId: ACTOR, requestId },
          ),
        );
        expect(await r.made(), "no_second_pdf");
        const [old, second] = [await r.open(order.$id), await r.open(order.$id, 2)];
        expect(!old.equals(second), "same_pdf");
        expect(await r.delivered(), "not_delivered");
      }),
    () =>
      check("P6", "Made again after the file was lost, without any call", async (w) => {
        const r = on(w);
        const order = await r.finished();
        const before = await r.open(order.$id);
        await w.files.remove(pdfFileId(reportRowId(order.$id, 1)));
        expect((await r.open(order.$id).then(() => "open", reasonOf)) !== "open", "still_there");
        await confirmed(() =>
          remakePdf(
            { store: w.store, clock: w.clock },
            { orderId: order.$id, actorId: ACTOR, requestId },
          ),
        );
        const sender = createSimulatedSender();
        expect(await r.made(sender), "not_made");
        expect(sender.requests.length === 0, "asked");
        expect((await r.open(order.$id)).equals(before), "other_pdf");
        await r.isAt(order.$id, "completed:");
      }),
    () =>
      check(
        "P7",
        "The clean-up deletes the file first, then the row, and can be repeated",
        async (w) => {
          const r = on(w);
          const order = await r.finished();
          const id = pdfFileId(reportRowId(order.$id, 1));
          const lastDate = Date.parse(latestEndDate(order.placedAt));
          w.clock.advanceSeconds(Math.ceil((lastDate - w.clock.nowMs()) / 1000) + 1);
          const clean = () =>
            confirmed(() =>
              runRetention(
                { store: scopedStore(w.store, "retention"), clock: w.clock, files: w.files },
                { apply: true, requestId },
              ),
            );
          await clean();
          expect((await w.files.read(id)) === null, "file_left");
          const row = await r.row(order.$id);
          expect((row.pdfFileId ?? null) === null && row.status === "expired", "row_left");
          expect((await clean()).reports === 0, "again");
        },
      ),
  ]);
}
