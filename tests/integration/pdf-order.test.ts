/** From an approved report to its saved PDF, and everything that can go wrong on the way. */
import { createRequire } from "node:module";
import { Client, Storage } from "node-appwrite";
import { describe, expect, it } from "vitest";
import { AppError, StoreError } from "@arthaveda/core";
import { createSimulatedSender } from "@arthaveda/astrology";
import {
  MemoryFileStore,
  correctBirthDetails,
  decideReport,
  openPdf,
  pdfFileId,
  remakePdf,
  reportOfFile,
  reportRowId,
  runRetention,
  savePdf,
  scopedStore,
  type FileFault,
  type RowData,
  type RowOperation,
  type RowStore,
} from "@arthaveda/database";
import { createAppwriteFileStore, type StorageLike } from "@arthaveda/database/appwrite";
import { SOURCE_PLACE, createPdfMaker, readPdf, squeeze } from "@arthaveda/pdf";
import { CLEAR_BIRTH, reportWorld, type ReportWorld } from "./report-fixture.ts";
import { quickPdf } from "./pdf-fixture.ts";

const OWNER = "owner-1";
const DAY = 86_400;
const code = (detailCode: string) => expect.objectContaining({ detailCode });

async function ordered(languageCode = "en") {
  const w = await reportWorld();
  const { order } = await w.order(CLEAR_BIRTH, { languageCode });
  return { w, id: order.$id };
}
async function made() {
  const all = await ordered();
  expect(await all.w.run()).toMatchObject({ succeeded: 1 });
  return all;
}
async function finished() {
  const all = await made();
  expect(await all.w.deliver()).toMatchObject({ succeeded: 1 });
  return all;
}
const fileOf = (id: string, revision = 1) => pdfFileId(reportRowId(id, revision));
const open = async (w: ReportWorld, id: string, revision = 1) =>
  openPdf({ files: w.files, keys: w.keys }, await w.reportRow(id, revision));
const pdfJobs = (w: ReportWorld) =>
  w.rows("jobs").filter((job) => String(job.jobKey).includes(":pdf"));
const again = (w: ReportWorld, orderId: string) =>
  remakePdf(
    { store: w.store, clock: w.clock },
    { orderId, actorId: OWNER, requestId: `req-${w.clock.nowMs()}` },
  );
const decide = (w: ReportWorld, orderId: string, decision: "approved" | "rejected") =>
  decideReport(
    { store: w.store, keys: w.keys, clock: w.clock },
    { orderId, revision: 1, decision, actorId: OWNER, requestId: "req-decide" },
  );
const correct = (w: ReportWorld, orderId: string) =>
  correctBirthDetails(
    { store: scopedStore(w.store, "birth_correction"), keys: w.keys, clock: w.clock },
    {
      orderId,
      actorId: OWNER,
      reason: "customer_corrected",
      requestId: "req-correct",
      change: { birthTime: "15:20" },
    },
  );
const cleanUp = (w: ReportWorld, apply = true) =>
  runRetention(
    { store: scopedStore(w.store, "retention"), clock: w.clock, files: w.files },
    { apply, requestId: "req-retention" },
  );
const savesPdf = (operations: readonly RowOperation[]) =>
  operations.some((op) => op.kind === "update" && op.data.status === "rendered");
const throughCommit = (
  w: ReportWorld,
  commit: (operations: readonly RowOperation[]) => Promise<void>,
): RowStore => ({ get: w.store.get.bind(w.store), list: w.store.list.bind(w.store), commit });

describe("the PDF of an order", () => {
  it.each(["en", "hi"])(
    "is the real report, encrypted, and nothing of it leaks (%s)",
    async (l) => {
      const { w, id } = await ordered(l);
      const maker = createPdfMaker(SOURCE_PLACE);
      expect(await w.run(undefined, { pdf: { maker, files: w.files } })).toMatchObject({
        claimed: 1,
        succeeded: 1,
      });
      const row = await w.reportRow(id);
      expect(row).toMatchObject({ status: "rendered", pdfFileId: fileOf(id) });
      expect(row.pageCount).toBeGreaterThan(6);
      const pdf = await open(w, id);
      expect(pdf.length).toBe(row.sizeBytes);
      const text = squeeze((await readPdf(pdf)).join(""));
      const report = await w.saved(id);
      for (const { text: said } of [report.title, report.opening]) {
        expect(text).toContain(squeeze(said));
      }
      // The name and the birth stand in the PDF and nowhere else.
      expect(text).toContain("10:47");
      const [file] = [...w.files.files.values()];
      expect(w.files.files.size).toBe(1);
      const outside = JSON.stringify([
        file!.content,
        { ...row, contentSealed: "" },
        w.rows("jobs"),
        w.rows("orders"),
        w.logs,
      ]);
      for (const word of ["%PDF", "JVBERi", "10:47", "1987", report.title.text, "Madeup"]) {
        expect(outside).not.toContain(word);
      }
      expect(JSON.parse(file!.content)).toEqual({ schema: 1, sealed: expect.any(String) });
      // And nothing of the inside stands in the PDF.
      for (const word of ["ord_", "rpt_", "19.07", "72.88", "astrologyapi"]) {
        expect(text).not.toContain(word);
        expect(pdf.includes(word)).toBe(false);
      }
    },
  );

  it("is made before the delivery and never twice", async () => {
    const { w, id } = await made();
    expect((await w.orderNow(id)).status).toBe("delivery_pending");
    expect(await w.run()).toMatchObject({ claimed: 0 });
    expect(await w.deliver()).toMatchObject({ succeeded: 1 });
    expect(await w.run()).toMatchObject({ claimed: 0 });
    expect(w.maker.calls).toBe(1);
    expect(w.files.calls).toMatchObject({ create: 1, remove: 0 });
  });
});

describe("saving a PDF", () => {
  const pdf = Buffer.from("%PDF-made-up");
  const place = async (faults: (FileFault | null)[]) => {
    const { keys } = await reportWorld();
    const files = new MemoryFileStore();
    files.faults.create.push(...faults);
    return { files, keys };
  };
  const id = reportRowId("ord_x", 1);

  it.each<[string, (FileFault | null)[], number]>([
    ["the answer is lost", ["answer_lost"], 1],
    ["nothing arrives and nobody knows", ["lost"], 2],
    ["half of it arrives", ["half"], 2],
    ["it goes wrong twice in different ways", ["half", "lost"], 3],
  ])("ends with the right file when %s", async (_, faults, creates) => {
    const deps = await place(faults);
    const saved = await savePdf(deps, id, pdf);
    expect(deps.files.calls.create).toBe(creates);
    const row = {
      $id: id,
      pdfFileId: saved.fileId,
      pdfChecksum: saved.checksum,
      sizeBytes: saved.sizeBytes,
    };
    expect((await openPdf(deps, row)).equals(pdf)).toBe(true);
  });

  it("uses a file that is already there, and replaces one that is not this PDF", async () => {
    const deps = await place([]);
    await savePdf(deps, id, pdf);
    const before = deps.files.files.get(pdfFileId(id));
    await savePdf(deps, id, pdf);
    expect(deps.files.files.get(pdfFileId(id))).toBe(before);
    const other = Buffer.from("%PDF-another-one");
    const saved = await savePdf(deps, id, other);
    const row = { $id: id, ...{ pdfFileId: saved.fileId, pdfChecksum: saved.checksum } };
    expect((await openPdf(deps, { ...row, sizeBytes: other.length })).equals(other)).toBe(true);
    // The numbers of the first PDF do not open the second.
    await expect(openPdf(deps, { ...row, sizeBytes: pdf.length })).rejects.toEqual(
      code("pdf_lost"),
    );
  });

  it("gives up after three broken uploads, and leaves nothing behind", async () => {
    const deps = await place(["half", "half", "half"]);
    await expect(savePdf(deps, id, pdf)).rejects.toEqual(code("pdf_not_saved"));
    expect(deps.files.files.size).toBe(0);
  });

  it("knows its own files only", () => {
    expect(reportOfFile(pdfFileId(id))).toBe(id);
    for (const other of ["pdf_x", "rpt_x", "", `pdf_${"g".repeat(32)}`]) {
      expect(reportOfFile(other)).toBeNull();
    }
  });
});

describe("when something breaks", () => {
  it("goes on where it stopped: the file is there and the row was not written", async () => {
    const { w, id } = await ordered();
    let isBroken = false;
    const store = throughCommit(w, async (operations) => {
      if (savesPdf(operations) && !isBroken) {
        isBroken = true;
        throw new StoreError("unavailable", "Made-up fault");
      }
      return w.store.commit(operations);
    });
    const sender = createSimulatedSender();
    await w.run(sender, { store });
    expect(isBroken).toBe(true);
    expect(w.files.files.size).toBe(1);
    expect(await w.reportRow(id)).toMatchObject({ status: "approved" });
    expect((await w.orderNow(id)).status).toBe("report_ready");
    const asked = sender.requests.length;
    w.clock.advanceSeconds(3_000);
    expect(await w.run(sender)).toMatchObject({ succeeded: 1 });
    expect(sender.requests).toHaveLength(asked);
    expect(w.files.calls.remove).toBe(0);
    expect(w.files.files.size).toBe(1);
    expect((await w.orderNow(id)).status).toBe("delivery_pending");
  });

  it("still ends with one PDF when the answer to the last write is lost", async () => {
    const { w, id } = await ordered();
    let isLost = false;
    const store = throughCommit(w, async (operations) => {
      await w.store.commit(operations);
      if (!savesPdf(operations) || isLost) return;
      isLost = true;
      throw new StoreError("unknown_outcome", "Made-up silence");
    });
    await w.run(undefined, { store });
    w.clock.advanceSeconds(3_000);
    await w.run();
    expect(isLost).toBe(true);
    expect(w.rows("jobs").filter((job) => job.kind === "synthetic_delivery")).toHaveLength(1);
    expect((await w.orderNow(id)).status).toBe("delivery_pending");
    await open(w, id);
  });

  it("two workers at once: the slow one changes nothing", async () => {
    const { w, id } = await ordered();
    let isTaken = false;
    const maker = quickPdf();
    const slow = {
      async make(...input: Parameters<typeof maker.make>) {
        const pdf = await maker.make(...input);
        if (!isTaken) {
          isTaken = true;
          // The first worker sleeps until its time is over, and a second one does everything.
          w.clock.advanceSeconds(1_081);
          expect(await w.run()).toMatchObject({ claimed: 1, succeeded: 1 });
        }
        return pdf;
      },
    };
    await w.run(undefined, { pdf: { maker: slow, files: w.files } });
    expect(isTaken).toBe(true);
    expect(w.files.files.size).toBe(1);
    expect(w.rows("jobs").filter((job) => job.kind === "synthetic_delivery")).toHaveLength(1);
    expect((await w.orderNow(id)).status).toBe("delivery_pending");
    await open(w, id);
    expect(await w.deliver()).toMatchObject({ succeeded: 1 });
  });

  it("waits for the owner after three tries, and an approval makes it once more", async () => {
    const { w, id } = await ordered();
    const broken = {
      make: async () => {
        throw new AppError("unavailable", "Made-up fault", "pdf_too_slow");
      },
    };
    const pdf = { maker: broken, files: w.files };
    for (let n = 0; n < 4; n += 1) {
      await w.run(undefined, { pdf });
      w.clock.advanceSeconds(3_000);
    }
    expect(await w.orderNow(id)).toMatchObject({
      status: "review_hold",
      failureCode: "pdf_too_slow",
    });
    expect(pdfJobs(w)).toMatchObject([{ status: "review_hold" }]);
    expect(await w.deliver()).toMatchObject({ claimed: 0 });
    await decide(w, id, "approved");
    const sender = createSimulatedSender();
    expect(await w.run(sender)).toMatchObject({ succeeded: 1 });
    expect(sender.requests).toEqual([]);
    expect(pdfJobs(w)).toHaveLength(1);
    expect(await w.deliver()).toMatchObject({ succeeded: 1 });
  });

  it.each(["pdf_letter_missing", "pdf_text_differs", "pdf_too_large", "pdf_font_changed"])(
    "stops at once and asks the owner: %s",
    async (problem) => {
      const { w, id } = await ordered();
      const maker = {
        make: async () => {
          throw new AppError("invalid", "Made-up fault", problem);
        },
      };
      expect(await w.run(undefined, { pdf: { maker, files: w.files } })).toMatchObject({ held: 1 });
      expect(await w.orderNow(id)).toMatchObject({ status: "review_hold", failureCode: problem });
      expect(w.files.files.size).toBe(0);
    },
  );

  it("waits without the program, and never delivers a report without its PDF", async () => {
    const { w, id } = await ordered();
    expect(await w.run(undefined, { pdf: undefined as never })).toMatchObject({ held: 1 });
    expect(await w.orderNow(id)).toMatchObject({ failureCode: "engine_without_pdf" });
    expect(await w.deliver()).toMatchObject({ claimed: 0 });

    const { w: v, id: other } = await made();
    v.files.files.clear();
    expect(await v.deliver()).toMatchObject({ held: 1 });
    expect(await v.orderNow(other)).toMatchObject({
      status: "review_hold",
      failureCode: "pdf_lost",
    });
    await decide(v, other, "approved");
    await v.run();
    expect(await v.deliver()).toMatchObject({ succeeded: 1 });
  });

  it.each(["unavailable", "not_found", "invalid"] as const)(
    "a file store that fails for long (%s) stops the delivery, but never ends the order",
    async (fault) => {
      const { w, id } = await made();
      const files = Object.assign(Object.create(w.files) as typeof w.files, {
        read: async () => {
          throw new StoreError(fault, "Made-up fault");
        },
      });
      for (let n = 0; n < 7; n += 1) {
        await w.deliver({ files });
        w.clock.advanceSeconds(4_000);
      }
      expect(await w.orderNow(id)).toMatchObject({
        status: "review_hold",
        failureCode: "delivery_stopped",
      });
      await decide(w, id, "approved");
      expect(await w.run()).toMatchObject({ succeeded: 1 });
      expect(await w.deliver()).toMatchObject({ succeeded: 1 });
      expect(await w.orderNow(id)).toMatchObject({ status: "completed" });
    },
  );

  it("a delivery that stopped without a word also waits for a person", async () => {
    const { w, id } = await made();
    const job = w.rows("jobs").find(({ queue }) => queue === "delivery")!;
    await w.store.commit([
      { kind: "update", table: "jobs", rowId: job.$id, data: { attempt: job.maxAttempts! } },
    ]);
    await w.deliver();
    expect(await w.orderNow(id)).toMatchObject({
      status: "review_hold",
      failureCode: "delivery_stopped",
    });
  });

  it("leaves no file when the order ends while its PDF is made", async () => {
    const { w, id } = await ordered();
    const real = quickPdf();
    const make = async (...given: Parameters<typeof real.make>) => {
      const bytes = await real.make(...given);
      await w.store.commit([
        { kind: "update", table: "orders", rowId: id, data: { status: "cancelled" } },
        {
          kind: "update",
          table: "reports",
          rowId: reportRowId(id, 1),
          data: { status: "expired" },
        },
      ]);
      return bytes;
    };
    await w.run(undefined, { pdf: { maker: { make }, files: w.files } });
    expect(w.files.files.size).toBe(0);
  });

  it("never opens the file of another order", async () => {
    const { w, id } = await made();
    const { order } = await w.order({ ...CLEAR_BIRTH, birthTime: "11:47" });
    await w.run();
    const theirs = w.files.files.get(fileOf(order.$id))!;
    w.files.files.set(fileOf(id), theirs);
    await expect(open(w, id)).rejects.toEqual(code("pdf_lost"));
    // Nor under the name of the other file.
    const row = await w.reportRow(id);
    await expect(
      openPdf({ files: w.files, keys: w.keys }, { ...row, pdfFileId: fileOf(order.$id) }),
    ).rejects.toEqual(code("pdf_lost"));
  });
});

describe("a report that changes meanwhile", () => {
  /** Something happens while the pages are being made. */
  const during = async (event: (w: ReportWorld, id: string) => Promise<unknown>) => {
    const { w, id } = await ordered();
    const maker = quickPdf();
    let isDone = false;
    const slow = {
      async make(...input: Parameters<typeof maker.make>) {
        if (!isDone) await event(w, id);
        isDone = true;
        return maker.make(...input);
      },
    };
    await w.run(undefined, { pdf: { maker: slow, files: w.files } });
    return { w, id };
  };

  it("kept back by the owner: the PDF is finished, but nothing goes out", async () => {
    const { w, id } = await during((w, id) => decide(w, id, "rejected"));
    expect(await w.orderNow(id)).toMatchObject({
      status: "review_hold",
      failureCode: "report_rejected",
    });
    expect(await w.reportRow(id)).toMatchObject({ status: "failed" });
    expect((await w.reportRow(id)).pdfFileId ?? null).toBeNull();
    expect(await w.deliver()).toMatchObject({ claimed: 0 });
  });

  it("birth details corrected: refused while it is made, or made anew for the new report", async () => {
    const answers: string[] = [];
    const { w, id } = await during((w, id) =>
      correct(w, id).then(
        () => answers.push("accepted"),
        (error: AppError) => answers.push(error.detailCode ?? error.code),
      ),
    );
    if (answers[0] !== "accepted") {
      expect(answers).toEqual(["in_progress"]);
      expect((await w.orderNow(id)).status).toBe("delivery_pending");
      await correct(w, id);
    }
    expect(await w.deliver()).toMatchObject({ claimed: 0 });
    await w.run();
    const old = await w.reportRow(id, 1);
    const now = await w.orderNow(id);
    expect(old.status).toBe("superseded");
    expect(now.currentReportId).toBe(reportRowId(id, 2));
    if (now.status === "review_hold") await decide2(w, id);
    await w.run();
    expect(await w.deliver()).toMatchObject({ succeeded: 1 });
    expect((await open(w, id, 2)).equals(Buffer.from(""))).toBe(false);
    expect(w.files.files.has(fileOf(id, 2))).toBe(true);
  });
  const decide2 = (w: ReportWorld, orderId: string) =>
    decideReport(
      { store: w.store, keys: w.keys, clock: w.clock },
      { orderId, revision: 2, decision: "approved", actorId: OWNER, requestId: "req-2" },
    );
});

describe("a PDF that is lost later", () => {
  it("is made again from the saved report, without a call, and the order stays finished", async () => {
    const { w, id } = await finished();
    const before = await open(w, id);
    w.files.files.clear();
    await expect(open(w, id)).rejects.toEqual(code("pdf_lost"));
    await again(w, id);
    await expect(again(w, id)).rejects.toEqual(code("in_progress"));
    const sender = createSimulatedSender();
    expect(await w.run(sender)).toMatchObject({ succeeded: 1 });
    expect(sender.requests).toEqual([]);
    expect((await open(w, id)).equals(before)).toBe(true);
    expect((await w.orderNow(id)).status).toBe("completed");
    expect(await w.deliver()).toMatchObject({ claimed: 0 });
    expect(
      w.rows("audit_logs").filter((row) => row.actionCode === "report.pdf_remade"),
    ).toHaveLength(1);
  });

  it("a repair that fails leaves the finished order alone", async () => {
    const { w, id } = await finished();
    w.files.files.clear();
    await again(w, id);
    const maker = {
      make: async () => {
        throw new AppError("invalid", "Made-up fault", "pdf_text_differs");
      },
    };
    await w.run(undefined, { pdf: { maker, files: w.files } });
    const order = await w.orderNow(id);
    expect(order).toMatchObject({ status: "completed" });
    expect(order.failureCode ?? null).toBeNull();
    // The owner may try again. Meanwhile nobody can release it as a calculation.
    const job = pdfJobs(w).find(({ status }) => status === "review_hold")!;
    const orderRow = await w.store.get("orders", id);
    await expect(w.release(job.$id)).rejects.toMatchObject({ code: "invalid_transition" });
    expect(await w.store.get("orders", id)).toEqual(orderRow);
    w.clock.advanceSeconds(60);
    await again(w, id);
    expect(await w.run()).toMatchObject({ succeeded: 1 });
    await open(w, id);
  });

  it("a file that is still good is kept, whatever a new PDF would look like", async () => {
    const { w, id } = await finished();
    const before = [...w.files.files.entries()];
    await again(w, id);
    const make = async () => {
      throw new Error("It must not be made");
    };
    expect(await w.run(undefined, { pdf: { maker: { make }, files: w.files } })).toMatchObject({
      succeeded: 1,
    });
    expect([...w.files.files.entries()]).toEqual(before);
    await open(w, id);
  });

  it("is only for finished orders whose time is not over", async () => {
    const { w, id } = await made();
    await expect(again(w, id)).rejects.toEqual(code("too_late"));
    await w.deliver();
    w.clock.advanceSeconds(181 * DAY);
    await expect(again(w, id)).rejects.toEqual(code("too_late"));
  });
});

describe("the end of a PDF", () => {
  it("comes with its report: first the file, then the row, also after a stop halfway", async () => {
    const { w, id } = await finished();
    w.clock.advanceSeconds(181 * DAY);
    expect(await cleanUp(w, false)).toMatchObject({ reports: 1 });
    expect(w.files.files.size).toBe(1);
    w.files.faults.remove.push(true);
    expect(await cleanUp(w)).toMatchObject({ reports: 0 });
    // The file could not be deleted, so the row still names it.
    expect(await w.reportRow(id)).toMatchObject({ status: "rendered", pdfFileId: fileOf(id) });
    expect(await cleanUp(w)).toMatchObject({ reports: 1 });
    expect(w.files.files.size).toBe(0);
    expect(await w.reportRow(id)).toMatchObject({ status: "expired", pdfFileId: null });
    expect(await cleanUp(w)).toMatchObject({ reports: 0, files: 0, strays: 0 });
  });

  it("stopped between the file and the row, the next run finishes it", async () => {
    const { w, id } = await finished();
    w.clock.advanceSeconds(181 * DAY);
    let isBroken = false;
    const store = throughCommit(w, async (operations) => {
      const empties = operations.some(
        (op) => op.kind === "update" && (op.data as RowData).status === "expired",
      );
      if (empties && !isBroken) {
        isBroken = true;
        throw new StoreError("unavailable", "Made-up fault");
      }
      return w.store.commit(operations);
    });
    await runRetention(
      { store: scopedStore(store, "retention"), clock: w.clock, files: w.files },
      { apply: true, requestId: "req-retention" },
    ).catch(() => undefined);
    expect(isBroken).toBe(true);
    expect(w.files.files.size).toBe(0);
    await cleanUp(w);
    expect(await w.reportRow(id)).toMatchObject({ status: "expired", pdfFileId: null });
  });

  it("goes on with everything else when the list of files cannot be read", async () => {
    const { w, id } = await finished();
    w.clock.advanceSeconds(181 * DAY);
    const files = Object.assign(Object.create(w.files) as typeof w.files, {
      list: async () => {
        throw new StoreError("unavailable", "Made-up fault");
      },
    });
    const counts = await runRetention(
      { store: scopedStore(w.store, "retention"), clock: w.clock, files },
      { apply: true, requestId: "req-retention" },
    );
    expect(counts).toMatchObject({ reports: 1, waiting: 1 });
    expect(await w.reportRow(id)).toMatchObject({ status: "expired" });
    expect(w.rows("audit_logs").some((row) => row.actionCode === "retention.run")).toBe(true);
  });

  it("deletes a file that came too late, and only reports one that belongs to nobody", async () => {
    const { w, id } = await finished();
    w.clock.advanceSeconds(181 * DAY);
    await cleanUp(w);
    // An upload of a stopped worker arrives after its report has ended.
    await w.files.create(fileOf(id), "late");
    const nobody = pdfFileId(reportRowId("ord_nobody", 1));
    await w.files.create(nobody, "?");
    await w.files.create("something-else", "?");
    expect(await cleanUp(w)).toMatchObject({ files: 1, strays: 0 });
    w.clock.advanceSeconds(2 * DAY);
    expect(await cleanUp(w)).toMatchObject({ files: 0, strays: 2 });
    expect([...w.files.files.keys()].sort()).toEqual([nobody, "something-else"].sort());
  });
});

describe("the store of Appwrite", () => {
  const fail = (type: string, status: number) =>
    Object.assign(new Error(type), { type, code: status });
  const missing = () => fail("storage_file_not_found", 404);
  function stub(over: Partial<StorageLike> = {}) {
    const calls: unknown[][] = [];
    const storage: StorageLike = {
      async createFile(params) {
        calls.push(["create", params.bucketId, params.fileId, params.permissions]);
      },
      client: {
        config: { endpoint: "http://localhost/v1", project: "p" },
        call: async () => "content",
      },
      async getFile() {
        throw missing();
      },
      async deleteFile(params) {
        calls.push(["delete", params.fileId]);
      },
      listFiles: async () => ({ files: [{ $id: "a", $createdAt: "2026-01-01" }] }),
      ...over,
    };
    return { files: createAppwriteFileStore(storage), storage, calls };
  }

  it("saves privately, reads, lists, and trusts a deletion only when the file is gone", async () => {
    const { files, calls } = stub();
    await files.create("pdf_1", "content");
    expect(calls).toEqual([["create", "private-files", "pdf_1", []]]);
    expect(await files.read("pdf_1")).toBe("content");
    expect(await files.list({ limit: 5 })).toEqual([{ id: "a", createdAt: "2026-01-01" }]);
    await files.remove("pdf_1");
    await expect(stub({ getFile: async () => ({}) }).files.remove("pdf_1")).rejects.toMatchObject({
      code: "unavailable",
    });
  });

  it("reads through the real SDK: exact words, broken files, and faults that stay faults", async () => {
    // The tests have no network, so the SDK gets the pretend connection of its own library.
    const { MockAgent } = createRequire(import.meta.resolve("node-appwrite"))("undici") as {
      MockAgent: new () => {
        disableNetConnect(): void;
        get(origin: string): {
          intercept(on: { path: string; method: string; headers: object }): {
            reply(status: number, body: string, options: object): void;
          };
        };
      };
    };
    const agent = new MockAgent();
    agent.disableNetConnect();
    const client = new Client().setEndpoint("http://appwrite.test/v1").setProject("project");
    const prepare = client.prepareRequest.bind(client);
    client.prepareRequest = (...given) => {
      const { uri, options } = prepare(...given);
      return { uri, options: { ...options, dispatcher: agent as never } };
    };
    const files = createAppwriteFileStore(new Storage(client) as unknown as StorageLike);
    const read = (status: number, type: string, body: string) => {
      agent
        .get("http://appwrite.test")
        .intercept({
          path: "/v1/storage/buckets/private-files/files/pdf_1/download",
          method: "GET",
          headers: { "x-appwrite-project": "project" },
        })
        .reply(status, body, { headers: { "content-type": type } });
      return files.read("pdf_1");
    };
    const whole = JSON.stringify({ schema: 1, sealed: "v1.abc" });
    const odd = [whole, whole.slice(0, 12), "", '{"__proto__":1}', '{"n":12345678901234567890}'];
    for (const type of ["application/json", "text/plain"]) {
      for (const body of odd) expect(await read(200, type, body)).toBe(body);
    }
    const error = (type: string) => JSON.stringify({ message: "x", type });
    expect(await read(404, "application/json", error("storage_file_not_found"))).toBeNull();
    for (const [status, type, body, code] of [
      [404, "application/json", error("storage_bucket_not_found"), "invalid"],
      [404, "text/html", "<html>Not here</html>", "unavailable"],
      [200, "text/html", "<!doctype html><p>Back soon</p>", "unavailable"],
      [503, "application/json", '{"message":', "unavailable"],
      [503, "application/json", "", "unavailable"],
      [500, "text/plain", "{}", "unavailable"],
    ] as const) {
      await expect(read(status, type, body)).rejects.toMatchObject({ code });
    }
  });

  it("tells taken, missing, unknown and wrongly set up apart", async () => {
    const throwing = (error: Error) => async () => {
      throw error;
    };
    const failing = (error: Error) => ({ ...stub().storage.client, call: throwing(error) });
    const taken = stub({ createFile: throwing(fail("storage_file_already_exists", 409)) });
    await expect(taken.files.create("x", "y")).rejects.toMatchObject({ code: "conflict" });
    const lost = stub({ createFile: throwing(new Error("socket")) });
    await expect(lost.files.create("x", "y")).rejects.toMatchObject({ code: "unknown_outcome" });
    const gone = stub({ client: failing(missing()), deleteFile: throwing(missing()) });
    expect(await gone.files.read("x")).toBeNull();
    await gone.files.remove("x");
    const noBucket = throwing(fail("storage_bucket_not_found", 404));
    const wrong = stub({
      createFile: noBucket,
      client: failing(fail("storage_bucket_not_found", 404)),
      deleteFile: noBucket,
    });
    for (const work of [
      wrong.files.create("x", "y"),
      wrong.files.read("x"),
      wrong.files.remove("x"),
    ]) {
      await expect(work).rejects.toMatchObject({ code: "invalid" });
    }
  });
});
