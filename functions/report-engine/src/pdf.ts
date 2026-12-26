/**
 * From a saved report to its encrypted PDF. The report is checked once more before, and the PDF is
 * compared with it afterwards. No answer is read and nothing is calculated here, so it can never
 * cost anything. See docs/phase-12/implementation-plan.md sections 7 to 9.
 */
import {
  addSecondsIso,
  classifyFailure,
  computeBackoffSeconds,
  isAppError,
  jitterUnitFrom,
  type Clock,
  type IdSource,
} from "@arthaveda/core";
import {
  createJobsRepository,
  createOrdersRepository,
  definitionsFor,
  deliveryJobOp,
  openPdf,
  pdfFileId,
  readBirthForReport,
  recheckReport,
  reportRowId,
  revisionOf,
  savePdf,
  scopedStore,
  type FileStore,
  type JobRecord,
  type PersonalKeys,
  type RowStore,
  type SavedPdf,
} from "@arthaveda/database";
import type { PdfMaker } from "@arthaveda/pdf";

/** The most that making and reading back may take, with a little for saving it. */
export const PDF_SECONDS = 150;

export interface PdfDeps {
  readonly maker: PdfMaker;
  readonly files: FileStore;
}
interface Context {
  readonly store: RowStore;
  readonly clock: Clock;
  readonly idSource: IdSource;
  readonly keys?: PersonalKeys;
  readonly pdf?: PdfDeps;
  /** Whether this run is long enough for one more PDF. */
  readonly hasTime: boolean;
}
export interface PdfOutcome {
  readonly status: "succeeded" | "held" | "retried" | "failed" | "lost";
  readonly code: string;
  readonly durationMs: number;
  /** When it is worth looking again. */
  readonly wakeAt?: string;
}

/** Codes only, because an error could hold words of the report. */
const codeOf = (error: unknown) =>
  isAppError(error) ? (error.detailCode ?? error.code) : "transient_error";

export async function runPdfJob(
  ctx: Context,
  job: JobRecord,
  leaseOwner: string,
): Promise<PdfOutcome> {
  const { store, clock, keys, pdf } = ctx;
  const start = clock.nowMs();
  const jobs = createJobsRepository({ store: scopedStore(store, "report_engine"), clock });
  const end = (status: PdfOutcome["status"], code: string, wakeAt?: string): PdfOutcome => ({
    status,
    code,
    durationMs: clock.nowMs() - start,
    ...(wakeAt ? { wakeAt } : {}),
  });
  /** A person looks. When the order went another way meanwhile, only this job ends. */
  const hold = async (errorCode: string) => {
    const after = await jobs.retry({
      job,
      leaseOwner,
      errorCode,
      failureClass: "validation",
      nextActionAt: clock.nowIso(),
    });
    return end(after.status === "review_hold" ? "held" : "failed", after.lastErrorCode ?? "failed");
  };
  let savedFor: string | null = null;
  try {
    if (!ctx.hasTime) {
      const nextActionAt = clock.nowIso();
      await jobs.yieldForBudget({
        job,
        leaseOwner,
        stage: job.stage,
        checkpointJson: "{}",
        nextActionAt,
      });
      return end("retried", "budget_low", nextActionAt);
    }
    if (!keys || !pdf) return await hold(keys ? "engine_without_pdf" : "engine_without_keys");
    const reader = scopedStore(store, "report_check");
    const order = await createOrdersRepository({ store: reader }).getById(job.orderId);
    const row = await reader.get("reports", reportRowId(job.orderId, revisionOf(job)));
    if (!order || !row) return await hold("report_missing");
    if (row.status !== "approved" && row.status !== "rendered") {
      return await hold("report_not_approved");
    }
    const { report, blocked } = await recheckReport({ store, keys }, order, row);
    if (blocked.length > 0) return await hold(blocked[0]!);
    // Never another template than the one the order was placed with.
    if (!report.versions.pdf) return await hold("pdf_template_missing");
    const { pdf: template } = await definitionsFor(
      scopedStore(store, "definition_reader"),
      report.versions,
    );
    const files = { files: pdf.files, keys };
    // A PDF that is still good is never replaced, so nobody can lose it that way.
    const isGood = await openPdf(files, row).then(
      () => true,
      (error: unknown) => {
        if (codeOf(error) === "pdf_lost") return false;
        throw error;
      },
    );
    let saved: SavedPdf & { readonly pages: number };
    if (isGood) {
      saved = {
        fileId: String(row.pdfFileId),
        checksum: String(row.pdfChecksum),
        sizeBytes: Number(row.sizeBytes),
        pages: Number(row.pageCount),
      };
    } else {
      const subject = await readBirthForReport({ store, keys }, order);
      const made = await pdf.maker.make(report, subject, template!.definition);
      savedFor = row.$id;
      saved = { ...(await savePdf(files, row.$id, made.bytes)), pages: made.pages };
    }
    const writer = createJobsRepository({ store: scopedStore(store, "pdf_writer"), clock });
    const done = await writer.finishPdf({
      job,
      leaseOwner,
      pdf: saved,
      deliveryJob: deliveryJobOp(order.$id, revisionOf(job), clock.nowIso()),
    });
    return done.status === "succeeded"
      ? end("succeeded", "ok")
      : end("failed", done.lastErrorCode ?? "failed");
  } catch (error) {
    if (isAppError(error) && error.code === "lease_lost") return end("lost", "lease_lost");
    const failureClass = classifyFailure(error);
    if (failureClass !== "transient") {
      return await hold(codeOf(error)).catch(() => end("lost", "retry_failed"));
    }
    const delay = computeBackoffSeconds(job.attempt, jitterUnitFrom(ctx.idSource));
    const nextActionAt = addSecondsIso(clock.nowIso(), delay);
    try {
      const after = await jobs.retry({
        job,
        leaseOwner,
        errorCode: codeOf(error),
        failureClass,
        nextActionAt,
      });
      if (after.status === "retry_wait") return end("retried", codeOf(error), nextActionAt);
      return end(after.status === "review_hold" ? "held" : "failed", codeOf(error));
    } catch {
      return end("lost", "retry_failed");
    }
  } finally {
    if (savedFor && pdf) await dropIfOver(store, pdf.files, savedFor).catch(() => undefined);
  }
}

/** The order was cancelled or its time ended while the PDF was made. The clean-up is the net. */
async function dropIfOver(store: RowStore, files: FileStore, reportId: string): Promise<void> {
  const row = await scopedStore(store, "report_check").get("reports", reportId);
  if (row?.status === "expired") await files.remove(pdfFileId(reportId));
}
