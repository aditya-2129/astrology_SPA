/**
 * The finished report, for whoever already opened the order: with its own secret, or through their
 * account. The report itself holds no name and no birth detail, so the head of the page gets them
 * from their own row.
 */
import {
  DownloadFile,
  PDF_DOWNLOAD_LIMIT,
  chartDrawing,
  isAppError,
  personalEndDate,
  reportView,
} from "@arthaveda/core";
import {
  attemptCounter,
  openPdf,
  pdfRowForCustomer,
  readBirthForReport,
  reportForCustomer,
  takeAttempts,
  type OrderRecord,
} from "@arthaveda/database";
import type { CustomerReport } from "../contract.ts";
import { CheckoutError } from "../errors.ts";
import { checkoutStore, limitTag, logCode, type CheckoutRuntime } from "../runtime.ts";
import { requireOrderAccess } from "./access.ts";

/** Whether an order has a report to read. Older made-up orders finished without one. */
export const hasReport = (
  order: Pick<OrderRecord, "status" | "currentReportId" | "placedAt" | "closedAt">,
  nowIso: string,
) =>
  order.status === "completed" &&
  order.currentReportId !== undefined &&
  order.closedAt !== undefined &&
  Date.parse(nowIso) < Date.parse(personalEndDate(order.closedAt, order.placedAt));

/** Whether the current report has a readable, verified PDF file available. */
export async function hasVerifiedPdf(
  runtime: CheckoutRuntime,
  order: OrderRecord,
): Promise<boolean> {
  if (!runtime.files) return false;
  const { keys, clock } = runtime;
  const row = await pdfRowForCustomer({ store: runtime.store, keys, clock }, order);
  if (!row) return false;
  try {
    await openPdf({ files: runtime.files, keys }, row);
    return true;
  } catch (error) {
    if (isAppError(error) && error.detailCode === "pdf_lost") return false;
    throw error;
  }
}

/** The caller has to prove first that the order may be opened. Null: nothing to read, or not yet. */
export async function customerReport(
  runtime: CheckoutRuntime,
  order: OrderRecord,
): Promise<CustomerReport | null> {
  const deps = { store: runtime.store, keys: runtime.keys, clock: runtime.clock };
  const report = await reportForCustomer(deps, order);
  if (!report) return null;
  const pdf = runtime.files ? await pdfRowForCustomer(deps, order) : null;
  let verifiedPdf: CustomerReport["pdf"] = null;
  if (pdf && runtime.files) {
    try {
      // Keep web reading available when PDF verification fails.
      await openPdf({ files: runtime.files, keys: runtime.keys }, pdf);
      verifiedPdf = { pages: Number(pdf.pageCount), sizeBytes: Number(pdf.sizeBytes) };
    } catch (error) {
      if (!isAppError(error) || error.detailCode !== "pdf_lost") throw error;
    }
  }
  return {
    orderNumber: order.orderNumber,
    subject: await readBirthForReport(deps, order),
    report: reportView(report),
    chart: chartDrawing(report),
    pdf: verifiedPdf,
  };
}

/** "ArthaVeda-Dhan-Yog-AV-2026-0001.pdf". Never the name or the birth of the person. */
export function pdfFileName(slug: unknown, orderNumber: string): string {
  const words = String(slug ?? "report")
    .replace(/^syn-/, "")
    .split("-")
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1));
  return `ArthaVeda-${[...words, orderNumber].join("-").replace(/[^A-Za-z0-9-]/g, "")}.pdf`;
}

/**
 * The PDF of an order that the caller has proven to be allowed to open. Everything is decided
 * again here, and the file is checked before a byte of it leaves the server.
 */
export async function customerPdf(
  runtime: CheckoutRuntime,
  order: OrderRecord,
  requestId: string,
): Promise<DownloadFile> {
  const { keys, files, clock } = runtime;
  const row = await pdfRowForCustomer({ store: runtime.store, keys, clock }, order);
  if (!row || !files) {
    throw new CheckoutError(hasReport(order, clock.nowIso()) ? "no_pdf" : "no_report");
  }
  const store = checkoutStore(runtime);
  const taken = await takeAttempts(
    store,
    [
      attemptCounter({
        prefix: "pdf",
        metric: "pdf_downloads",
        name: "orderHour",
        subject: limitTag(runtime, `order:${order.$id}`),
        limit: PDF_DOWNLOAD_LIMIT,
        nowMs: clock.nowMs(),
      }),
    ],
    () => clock.nowMs(),
  );
  if (!taken.ok) {
    // Without a full counter it only met other presses at the same moment.
    const code = taken.full === null ? "unavailable" : "busy";
    throw new CheckoutError(code, { retryAfter: taken.retryAfter });
  }
  try {
    const bytes = await openPdf({ files, keys }, row);
    const product = await store.get("products", order.productId);
    return new DownloadFile(pdfFileName(product?.slug, order.orderNumber), bytes);
  } catch (error) {
    if (!isAppError(error) || error.detailCode !== "pdf_lost") throw error;
    // The owner can have it made again from the saved report.
    logCode(runtime, "pdf_lost", requestId);
    throw new CheckoutError("no_pdf");
  }
}

export async function downloadReport(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
  requestId: string,
): Promise<DownloadFile> {
  const viewer = await requireOrderAccess(runtime, headers, ref);
  return customerPdf(runtime, viewer.order, requestId);
}

export async function readReport(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
): Promise<CustomerReport> {
  const viewer = await requireOrderAccess(runtime, headers, ref);
  const report = await customerReport(runtime, viewer.order);
  if (!report) throw new CheckoutError("no_report");
  return report;
}
