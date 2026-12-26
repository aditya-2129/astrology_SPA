/**
 * Saved reports: sealing, opening, checking again, deciding, and making a new version. A report
 * is one encrypted field, saved in one transaction with its order and job, so an order can never
 * point to half a report. See docs/phase-11/implementation-plan.md sections 6 to 8 and 12.
 */
import {
  AppError,
  MAX_REPORT_CHARACTERS,
  RETENTION_DAYS,
  daysAfter,
  canTransitionOrder,
  canonicalJson,
  checkReport,
  defaultClock,
  isAppError,
  isStoreError,
  keyedDigest,
  latestEndDate,
  personalEndDate,
  parseOwnerNote,
  readSavedReport,
  rowIdFrom,
  textsNeededBy,
  type Clock,
  type DefinitionPin,
  type ReportProblem,
  type ReviewReason,
  type SavedReport,
} from "@arthaveda/core";
import { scopedStore } from "../access.ts";
import {
  MAX_QUERY_LIMIT,
  type Row,
  type RowData,
  type RowOperation,
  type RowStore,
} from "../store/port.ts";
import { auditRowId, createAuditRepository } from "./audit.ts";
import type { PersonalKeys } from "./birth-details.ts";
import {
  contentForNewOrder,
  loadContentRelease,
  readWithdrawnContent,
  type ContentPin,
} from "./content.ts";
import { definitionPinsOf, definitionsFor, newestReport } from "./definitions.ts";
import { reportRowId, revisionOf, rowToJob, type JobKind, type JobRecord } from "./jobs.ts";
import { rowToOrder, type OrderRecord } from "./orders.ts";
import { lostRace, unchanged, update } from "./row-ops.ts";

const REPORT = "synthetic_report" satisfies JobKind;
const DELIVERY = "synthetic_delivery" satisfies JobKind;
/** Corrections and new versions of one order. More would be a mistake. */
const MAX_REVISIONS = 50;

const jobKey = (orderId: string, kind: JobKind, revision: number) =>
  `${orderId}:${kind}:${revision}`;
export const reportJobId = (orderId: string, revision: number) =>
  rowIdFrom("job_", jobKey(orderId, REPORT, revision));
export const deliveryJobId = (orderId: string, revision: number) =>
  rowIdFrom("job_", jobKey(orderId, DELIVERY, revision));

/** The newest report job of an order. Its ID follows from its number, so nothing is searched. */
export async function latestReportJob(store: RowStore, orderId: string): Promise<Row | null> {
  let latest: Row | null = null;
  for (let revision = 1; revision <= MAX_REVISIONS; revision += 1) {
    const row = await store.get("jobs", reportJobId(orderId, revision));
    if (!row) return latest;
    latest = row;
  }
  return latest;
}

function newJobOp(input: {
  readonly orderId: string;
  readonly kind: "synthetic_report" | "synthetic_delivery";
  readonly revision: number;
  readonly nowIso: string;
  readonly checkpointJson?: string;
}): Extract<RowOperation, { kind: "create" }> {
  const { orderId, kind, revision, nowIso, checkpointJson } = input;
  const key = jobKey(orderId, kind, revision);
  return {
    kind: "create",
    table: "jobs",
    rowId: rowIdFrom("job_", key),
    data: {
      jobKey: key,
      orderId,
      queue: kind === REPORT ? "report" : "delivery",
      kind,
      status: "queued",
      stage: kind === REPORT ? "start" : "authorise",
      ...(checkpointJson ? { checkpointJson } : {}),
      attempt: 0,
      maxAttempts: 5,
      nextActionAt: nowIso,
      isSynthetic: true,
      rev: 0,
    },
  };
}
export const deliveryJobOp = (orderId: string, revision: number, nowIso: string) =>
  newJobOp({ orderId, kind: DELIVERY, revision, nowIso });

/** How often the PDF of one report may be ordered anew. More would be a mistake. */
const MAX_PDF_JOBS = 20;
const pdfJobKey = (orderId: string, revision: number, count: number) =>
  `${orderId}:pdf${count === 1 ? "" : `.${count}`}:${revision}`;
export const pdfJobId = (orderId: string, revision: number, count = 1) =>
  rowIdFrom("job_", pdfJobKey(orderId, revision, count));

/** It is a report job for the engine, but with one stage of its own and never a calculation. */
export function pdfJobOp(
  orderId: string,
  revision: number,
  nowIso: string,
  count = 1,
): Extract<RowOperation, { kind: "create" }> {
  const job = newJobOp({ orderId, kind: REPORT, revision, nowIso });
  const jobKey = pdfJobKey(orderId, revision, count);
  return {
    ...job,
    rowId: rowIdFrom("job_", jobKey),
    data: { ...job.data, jobKey, stage: "render", maxAttempts: 3 },
  };
}

/** The newest PDF job of a report, and which one it is. */
async function latestPdfJob(store: RowStore, orderId: string, revision: number) {
  let latest: Row | null = null;
  for (let count = 1; count <= MAX_PDF_JOBS; count += 1) {
    const row = await store.get("jobs", pdfJobId(orderId, revision, count));
    if (!row) return { row: latest, count: count - 1 };
    latest = row;
  }
  return { row: latest, count: MAX_PDF_JOBS };
}

export async function isPdfBeingMade(store: RowStore, orderId: string, revision: number) {
  const { row } = await latestPdfJob(store, orderId, revision);
  return ["queued", "retry_wait", "leased"].includes(String(row?.status));
}

/** Lets the PDF be made: a job that waits goes on, and one that ended gets a successor. */
async function startPdfOps(
  store: RowStore,
  orderId: string,
  revision: number,
  nowIso: string,
): Promise<RowOperation[]> {
  const { row, count } = await latestPdfJob(store, orderId, revision);
  if (row?.status === "review_hold") {
    return [
      unchanged("jobs", row),
      update("jobs", row.$id, { status: "queued", attempt: 0, nextActionAt: nowIso }),
    ];
  }
  // It is being made at this moment, or will be.
  if (row && ["queued", "retry_wait", "leased"].includes(String(row.status))) return [];
  if (count >= MAX_PDF_JOBS) {
    throw new AppError("invalid_transition", "Too many PDFs of one report", "too_many_rows");
  }
  return [pdfJobOp(orderId, revision, nowIso, count + 1)];
}

/** One that is worked on finds out by itself at its end that nobody wants it any more. */
async function stopPdfOps(
  store: RowStore,
  orderId: string,
  revision: number,
  nowIso: string,
): Promise<RowOperation[]> {
  const { row } = await latestPdfJob(store, orderId, revision);
  if (!row || !["queued", "retry_wait", "review_hold"].includes(String(row.status))) return [];
  return [
    unchanged("jobs", row),
    update("jobs", row.$id, { status: "cancelled", finishedAt: nowIso }),
  ];
}

const PLACE = { table: "reports", column: "contentSealed" } as const;
const DIGEST = "report";

export interface ReportQuality {
  readonly schema: 1;
  readonly blocked: readonly ReportProblem[];
  readonly review: readonly ReviewReason[];
  readonly statements: number;
  readonly characters: number;
}
export function readQuality(row: Row): ReportQuality | null {
  if (typeof row.qualityJson !== "string") return null;
  try {
    const quality = JSON.parse(row.qualityJson) as Partial<ReportQuality> | null;
    const isWhole = Array.isArray(quality?.blocked) && Array.isArray(quality.review);
    return isWhole ? (quality as ReportQuality) : null;
  } catch {
    return null;
  }
}

/** Sealed, and read back once to prove that it can be opened again as it was. */
export function sealReport(
  keys: PersonalKeys,
  report: SavedReport,
): { readonly rowId: string; readonly contentSealed: string; readonly contentChecksum: string } {
  const rowId = reportRowId(report.orderId, report.revision);
  const text = canonicalJson(report);
  if (text.length > MAX_REPORT_CHARACTERS) {
    throw new AppError("invalid", "The report is too large", "report_too_large");
  }
  const contentSealed = keys.cipher.seal({ ...PLACE, rowId }, text);
  const again = keys.cipher.open({ ...PLACE, rowId }, contentSealed);
  if (canonicalJson(readSavedReport(again)) !== text) {
    throw new AppError("invalid", "The report changed while it was sealed", "report_damaged");
  }
  // With a key, so that nobody can try out charts against it.
  return { rowId, contentSealed, contentChecksum: keyedDigest(keys.lookupKey, DIGEST, text) };
}

/** Refuses a report that was changed, exchanged or emptied. */
export function openReport(keys: PersonalKeys, row: Row): SavedReport {
  const damaged = () => new AppError("invalid", "The report cannot be read", "report_damaged");
  if (typeof row.contentSealed !== "string") throw damaged();
  let text: string;
  try {
    text = keys.cipher.open({ ...PLACE, rowId: row.$id }, row.contentSealed);
  } catch {
    throw damaged();
  }
  if (keyedDigest(keys.lookupKey, DIGEST, text) !== row.contentChecksum) throw damaged();
  const report = readSavedReport(text);
  const isOwn =
    report.orderId === row.orderId &&
    report.revision === row.revision &&
    report.language === row.languageCode &&
    row.$id === reportRowId(report.orderId, report.revision);
  if (!isOwn) throw damaged();
  return report;
}

/**
 * All checks once more on what is saved: with its own versions, and with what was withdrawn until
 * now. An empty list means that it may go out.
 */
export async function recheckReport(
  deps: { readonly store: RowStore; readonly keys: PersonalKeys },
  order: OrderRecord,
  row: Row,
): Promise<{ readonly report: SavedReport; readonly blocked: readonly ReportProblem[] }> {
  const report = openReport(deps.keys, row);
  // Some checks need the calculation or the birth details, so only the engine could make them.
  const quality = readQuality(row);
  if (!quality) throw new AppError("invalid", "The report cannot be judged", "report_damaged");
  const { content: pin } = report.versions;
  const reader = scopedStore(deps.store, "content_reader");
  const blocked: ReportProblem[] = [...quality.blocked];
  const isCurrent =
    order.birthProfileId !== undefined &&
    order.birthProfileId === row.birthProfileId &&
    order.$id === row.orderId;
  if (!isCurrent) blocked.push("birth_replaced");
  try {
    const [definitions, content, withdrawn] = await Promise.all([
      definitionsFor(scopedStore(deps.store, "definition_reader"), report.versions),
      loadContentRelease(reader, pin),
      readWithdrawnContent(reader, pin.set),
    ]);
    const definition = definitions.report.definition;
    if (definition.contentSet !== pin.set) blocked.push("versions_changed");
    const mode = order.isSynthetic ? "simulated" : "live";
    blocked.push(...checkReport(report, { definition, content, withdrawn, mode }).blocked);
  } catch (error) {
    if (!isAppError(error) || (error.code !== "invalid" && error.code !== "not_found")) throw error;
    blocked.push("versions_changed");
  }
  return { report, blocked: [...new Set(blocked)] };
}

/** Whatever a report says, and every digest and code made from it. */
export const emptyReportOps = (
  reports: readonly Row[],
  reviews: readonly Row[],
): RowOperation[] => [
  ...reports.map((row) =>
    update("reports", row.$id, {
      status: "expired",
      contentSealed: null,
      contentChecksum: null,
      qualityJson: null,
      pdfFileId: null,
      pdfChecksum: null,
      pageCount: null,
      sizeBytes: null,
      birthProfileId: null,
      retainUntil: null,
    }),
  ),
  ...reviews
    .filter((r) => typeof r.notes === "string")
    .map((r) => update("report_reviews", r.$id, { notes: null })),
];
/** Every saved version of an order that is not emptied yet, with the notes about them. */
export async function reportRowsOf(
  store: RowStore,
  orderId: string,
): Promise<{ readonly reports: readonly Row[]; readonly reviews: readonly Row[] }> {
  const all = await store.list("reports", {
    filters: [{ field: "orderId", op: "eq", value: orderId }],
    limit: MAX_QUERY_LIMIT,
  });
  const reports = all.filter((row) => row.status !== "expired");
  const reviews = await Promise.all(
    reports.map((row) =>
      store.list("report_reviews", {
        filters: [{ field: "reportId", op: "eq", value: row.$id }],
        limit: MAX_QUERY_LIMIT,
      }),
    ),
  );
  return { reports, reviews: reviews.flat() };
}

/**
 * What a new version takes away: the present report stays readable for the owner, but is no longer
 * the one that counts, and nothing of it can be delivered.
 */
export async function replaceReportOps(
  store: RowStore,
  order: OrderRecord,
  revision: number,
  nowIso: string,
): Promise<RowOperation[]> {
  const ops: RowOperation[] = [];
  const report = order.currentReportId ? await store.get("reports", order.currentReportId) : null;
  if (report && report.status !== "expired") {
    ops.push(unchanged("reports", report), update("reports", report.$id, { status: "superseded" }));
  }
  ops.push(...(await stopPdfOps(store, order.$id, revision, nowIso)));
  const row = await store.get("jobs", deliveryJobId(order.$id, revision));
  if (row) {
    const job = rowToJob(row);
    if (job.status === "leased") {
      throw new AppError("invalid_transition", "The order is being delivered", "in_progress");
    }
    if (job.status === "succeeded") {
      throw new AppError("invalid_transition", "The report was delivered", "too_late");
    }
    if (job.status !== "failed" && job.status !== "cancelled") {
      ops.push(
        unchanged("jobs", row),
        update("jobs", row.$id, { status: "cancelled", finishedAt: nowIso }),
      );
    }
  }
  return ops;
}

export const nextReportJobOp = (
  orderId: string,
  revision: number,
  nowIso: string,
  checkpointJson?: string,
): RowOperation => {
  if (revision > MAX_REVISIONS) {
    throw new AppError("invalid_transition", "Too many versions of one order", "too_many_rows");
  }
  return newJobOp({
    orderId,
    kind: REPORT,
    revision,
    nowIso,
    ...(checkpointJson ? { checkpointJson } : {}),
  });
};

interface Decider {
  readonly actorId: string;
  readonly requestId: string;
}
type ReportDeps = {
  readonly store: RowStore;
  readonly keys: PersonalKeys;
  readonly clock?: Clock;
};

const stale = () => new AppError("stale", "The report changed. Look at it again");

/**
 * A person approves the report that waits, or keeps it back. The approval checks everything again,
 * and is refused for any report that is not the present one.
 */
export async function decideReport(
  deps: ReportDeps,
  input: Decider & {
    readonly orderId: string;
    readonly revision: number;
    readonly decision: "approved" | "rejected";
    readonly note?: string;
  },
): Promise<{ readonly status: "approved" | "rejected" }> {
  const clock = deps.clock ?? defaultClock;
  const store = scopedStore(deps.store, "report_review");
  const note = input.note?.trim() ? parseOwnerNote(input.note) : undefined;
  const nowIso = clock.nowIso();
  const orderRow = await store.get("orders", input.orderId);
  if (!orderRow) throw new AppError("not_found", "Order missing");
  const order = rowToOrder(orderRow);
  const rowId = reportRowId(order.$id, input.revision);
  const row = await store.get("reports", rowId);
  if (!row) throw new AppError("not_found", "Report missing");
  if (order.currentReportId !== rowId || row.status === "superseded") throw stale();
  const isApproval = input.decision === "approved";
  const isWaiting = order.status === "review_hold";
  const isOnItsWay = order.status === "report_ready" || order.status === "delivery_pending";
  if (!isWaiting && (isApproval || !isOnItsWay)) throw stale();
  if (Date.parse(nowIso) >= Date.parse(latestEndDate(order.placedAt))) {
    throw new AppError("invalid_transition", "The time of this order has ended", "too_late");
  }
  if (isApproval) {
    // With a PDF already when only the delivery stopped to ask.
    if (!["review_hold", "approved", "rendered"].includes(String(row.status))) throw stale();
    const { blocked } = await recheckReport({ store: deps.store, keys: deps.keys }, order, row);
    if (blocked.length > 0) {
      throw new AppError("invalid", "This report cannot be approved", blocked[0]!);
    }
  }

  const deliveryRow = await store.get("jobs", deliveryJobId(order.$id, input.revision));
  const delivery = deliveryRow ? rowToJob(deliveryRow) : null;
  if (delivery && ["leased", "succeeded"].includes(delivery.status)) throw stale();
  // A delivery that stopped to ask goes on once the PDF is there, or ends here.
  const isOpen = delivery && delivery.status !== "cancelled" && delivery.status !== "failed";
  if (isApproval && delivery && !isOpen) throw stale();
  const nextOps = isApproval
    ? await startPdfOps(store, order.$id, input.revision, nowIso)
    : await stopPdfOps(store, order.$id, input.revision, nowIso);
  if (!isApproval && deliveryRow && isOpen) {
    nextOps.push(
      unchanged("jobs", deliveryRow),
      update("jobs", deliveryRow.$id, { status: "cancelled", finishedAt: nowIso }),
    );
  }

  const earlier = await store.list("report_reviews", {
    filters: [{ field: "reportId", op: "eq", value: rowId }],
    limit: MAX_QUERY_LIMIT,
  });
  const sequenceNo = earlier.length + 1;
  const reviewId = rowIdFrom("rrv_", `${rowId}:${sequenceNo}`);
  const quality = readQuality(row);
  const reasonCode =
    quality?.blocked[0] ?? quality?.review[0] ?? order.failureCode ?? "asked_by_owner";
  const actionCode = isApproval ? "report.approved" : "report.rejected";
  const orderStatus = isApproval ? "report_ready" : "review_hold";
  try {
    await store.commit([
      unchanged("orders", orderRow),
      update("orders", order.$id, {
        status: orderStatus,
        failureCode: isApproval ? null : "report_rejected",
      }),
      unchanged("reports", row),
      update("reports", rowId, { status: isApproval ? "approved" : "failed" }),
      ...nextOps,
      {
        kind: "create",
        table: "report_reviews",
        rowId: reviewId,
        data: {
          reportId: rowId,
          sequenceNo,
          reviewReason: reasonCode === "all_reports" ? "sample" : "validation",
          decision: input.decision,
          reviewerId: input.actorId,
          reasonCode,
          ...(note ? { notes: note } : {}),
          decidedAt: nowIso,
        },
      },
      createAuditRepository({ store, clock }).appendOp(
        {
          actorType: "admin",
          actorId: input.actorId,
          actionCode,
          resourceType: "order",
          resourceId: order.$id,
          outcome: "success",
          requestId: input.requestId,
          detail: { revision: input.revision, reason: reasonCode },
        },
        auditRowId(input.actorId, actionCode, reviewId),
      ),
    ]);
  } catch (error) {
    if (lostRace(error)) throw stale();
    if (!isStoreError(error) || error.code !== "unknown_outcome") throw error;
    const saved = await store.get("report_reviews", reviewId);
    if (saved?.decision !== input.decision || saved.reviewerId !== input.actorId) {
      throw new AppError("unknown_outcome", "The decision could not be confirmed");
    }
  }
  return { status: input.decision };
}

/** The versions a new report is made with instead of those of the order. */
export interface NewVersions {
  readonly content: ContentPin;
  readonly report: DefinitionPin;
}

/** Why an order cannot get a new version now. Null: it can. */
function remakeProblem(order: OrderRecord, job: JobRecord, nowIso: string) {
  if (Date.parse(nowIso) >= Date.parse(latestEndDate(order.placedAt))) return "too_late";
  const isOpen = ["review_hold", "report_ready", "delivery_pending"].includes(order.status);
  if (!isOpen || !canTransitionOrder(order.status, "queued")) return "too_late";
  if (job.status !== "review_hold" && job.status !== "succeeded") return "in_progress";
  if (job.pendingOperation !== undefined) return "call_open";
  if (revisionOf(job) >= MAX_REVISIONS) return "too_late";
  return readCompleted(job.checkpointJson).completed.includes("calculate")
    ? null
    : "answer_missing";
}

/** The newest version of an order, and whether another one can be made from what is saved. */
export async function newVersionOf(
  deps: Pick<ReportDeps, "store" | "clock">,
  order: OrderRecord,
): Promise<{ readonly after: number; readonly isPossible: boolean } | null> {
  const row = await latestReportJob(scopedStore(deps.store, "report_review"), order.$id);
  if (!row) return null;
  const job = rowToJob(row);
  const problem = remakeProblem(order, job, (deps.clock ?? defaultClock).nowIso());
  return { after: revisionOf(job), isPossible: problem === null };
}

/** The texts and chapters published now for the same report in the same language. */
export async function versionsToday(store: RowStore, order: OrderRecord): Promise<NewVersions> {
  const reader = scopedStore(store, "content_reader");
  const pins = definitionPinsOf(order);
  if (!pins) throw new AppError("invalid", "The order names no report", "definition_missing");
  const { key } = (await definitionsFor(reader, pins)).report;
  const report = await newestReport(reader, key, "published");
  if (!report) throw new AppError("invalid", "No report is published", "definition_missing");
  const { contentSet, languages } = report.definition;
  if (!languages.some((language) => language === order.languageCode)) {
    throw new AppError("invalid", "The report has no such language", "language_missing");
  }
  const needed = textsNeededBy(report.definition);
  const content = await contentForNewOrder(reader, contentSet, order.languageCode, needed);
  return { content, report: report.pin };
}

/**
 * A new version with today's texts and chapters, from the answers that are already paid. The job
 * starts behind the calculation, so it can never buy anything: a missing answer holds it.
 */
export async function remakeReport(
  deps: Pick<ReportDeps, "store" | "clock">,
  input: Decider & {
    readonly orderId: string;
    /** The version the person looked at. Another one by now refuses the request. */
    readonly after: number;
    readonly versions: NewVersions;
  },
): Promise<{ readonly revision: number }> {
  const clock = deps.clock ?? defaultClock;
  const store = scopedStore(deps.store, "report_review");
  const nowIso = clock.nowIso();
  const orderRow = await store.get("orders", input.orderId);
  if (!orderRow) throw new AppError("not_found", "Order missing");
  const order = rowToOrder(orderRow);
  const jobRow = await latestReportJob(store, order.$id);
  if (!jobRow) throw new AppError("not_found", "Job missing");
  const job = rowToJob(jobRow);
  if (revisionOf(job) !== input.after) throw stale();
  const problem = remakeProblem(order, job, nowIso);
  if (problem) throw new AppError("invalid_transition", "No new version is possible", problem);
  const isHeld = job.status === "review_hold";
  const before = readCompleted(job.checkpointJson);
  const revision = input.after + 1;
  const checkpointJson = canonicalJson({
    completed: ["prepare", "calculate"],
    synthetic: true,
    ...(before.calculation ? { calculation: before.calculation } : {}),
    versions: input.versions,
  });
  const jobId = reportJobId(order.$id, revision);
  try {
    await store.commit([
      unchanged("orders", orderRow),
      update("orders", order.$id, { status: "queued", currentReportId: null, failureCode: null }),
      ...(isHeld
        ? [
            unchanged("jobs", jobRow),
            update("jobs", job.$id, { status: "cancelled", finishedAt: nowIso }),
          ]
        : []),
      ...(await replaceReportOps(store, order, input.after, nowIso)),
      nextReportJobOp(order.$id, revision, nowIso, checkpointJson),
      createAuditRepository({ store, clock }).appendOp(
        {
          actorType: "admin",
          actorId: input.actorId,
          actionCode: "report.remade",
          resourceType: "order",
          resourceId: order.$id,
          outcome: "success",
          requestId: input.requestId,
          detail: { revision, releaseNumber: input.versions.content.release },
        },
        auditRowId(input.actorId, "report.remade", jobId),
      ),
    ]);
  } catch (error) {
    if (lostRace(error)) throw stale();
    if (!isStoreError(error) || error.code !== "unknown_outcome") throw error;
    const saved = await store.get("jobs", jobId);
    if (saved?.checkpointJson !== checkpointJson) {
      throw new AppError("unknown_outcome", "The new version could not be confirmed");
    }
  }
  return { revision };
}

/**
 * The PDF of a finished order once more, because its file is lost. It is made from the saved
 * report, so the words are the same, and neither the order nor its delivery changes.
 */
export async function remakePdf(
  deps: Pick<ReportDeps, "store" | "clock">,
  input: Decider & { readonly orderId: string },
): Promise<void> {
  const clock = deps.clock ?? defaultClock;
  const store = scopedStore(deps.store, "report_review");
  const nowIso = clock.nowIso();
  const orderRow = await store.get("orders", input.orderId);
  if (!orderRow) throw new AppError("not_found", "Order missing");
  const order = rowToOrder(orderRow);
  const row = order.currentReportId ? await store.get("reports", order.currentReportId) : null;
  const isPossible =
    order.status === "completed" && row?.status === "rendered" && !isReportOver(order, row, nowIso);
  if (!isPossible) {
    throw new AppError("invalid_transition", "This order has no PDF to make again", "too_late");
  }
  const revision = Number(row.revision);
  const ops = await startPdfOps(store, order.$id, revision, nowIso);
  if (ops.length === 0) {
    throw new AppError("invalid_transition", "The PDF is being made", "in_progress");
  }
  const job = ops.at(-1)! as Extract<RowOperation, { kind: "create" | "update" }>;
  const audit = createAuditRepository({ store, clock }).appendOp(
    {
      actorType: "admin",
      actorId: input.actorId,
      actionCode: "report.pdf_remade",
      resourceType: "order",
      resourceId: order.$id,
      outcome: "success",
      requestId: input.requestId,
      detail: { revision },
    },
    auditRowId(input.actorId, "report.pdf_remade", input.requestId),
  );
  try {
    await store.commit([unchanged("orders", orderRow), unchanged("reports", row), ...ops, audit]);
  } catch (error) {
    if (lostRace(error)) throw stale();
    if (!isStoreError(error) || error.code !== "unknown_outcome") throw error;
    const saved = await store.get("jobs", job.rowId);
    if (saved?.status !== "queued" && saved?.status !== "leased") {
      throw new AppError("unknown_outcome", "The new PDF could not be confirmed");
    }
  }
}

export function readCompleted(checkpointJson: string | undefined) {
  try {
    const { completed, calculation, versions } = JSON.parse(checkpointJson ?? "{}") as {
      completed?: unknown;
      calculation?: unknown;
      versions?: unknown;
    };
    return {
      completed: Array.isArray(completed) ? (completed as unknown[]) : [],
      calculation,
      versions,
    };
  } catch {
    return { completed: [], calculation: undefined, versions: undefined };
  }
}

/** The day an order that waits is closed by the clean-up. */
export const closesOn = (order: Pick<OrderRecord, "placedAt">) =>
  daysAfter(order.placedAt, RETENTION_DAYS.unfinishedOrder);

/** From this moment nobody reads it any more, also when the clean-up did not run yet. */
export function isReportOver(
  order: Pick<OrderRecord, "placedAt" | "closedAt" | "status">,
  row: Row,
  nowIso: string,
): boolean {
  if (typeof row.retainUntil !== "string") return true;
  // Without the day it was closed, nobody can say how long it may still be read.
  if (order.status === "completed" && !order.closedAt) return true;
  const ends = [row.retainUntil];
  if (order.closedAt) ends.push(personalEndDate(order.closedAt, order.placedAt));
  return ends.some((end) => Date.parse(nowIso) >= Date.parse(end));
}

/**
 * The report a customer may read: approved, the present one, made from the present birth details,
 * of a finished order. Anything else is as if there were none.
 */
export async function reportForCustomer(
  deps: ReportDeps,
  order: OrderRecord,
): Promise<SavedReport | null> {
  if (order.status !== "completed" || !order.currentReportId || !order.birthProfileId) return null;
  const row = await scopedStore(deps.store, "report_reader").get("reports", order.currentReportId);
  const mayRead =
    row !== null &&
    row.orderId === order.$id &&
    row.birthProfileId === order.birthProfileId &&
    !isReportOver(order, row, (deps.clock ?? defaultClock).nowIso()) &&
    (row.status === "approved" || row.status === "rendered") &&
    typeof row.contentSealed === "string";
  return mayRead ? openReport(deps.keys, row) : null;
}

/** The row that names the PDF, for whoever may read the report. Older reports have none. */
export async function pdfRowForCustomer(deps: ReportDeps, order: OrderRecord): Promise<Row | null> {
  if ((await reportForCustomer(deps, order)) === null) return null;
  const row = await scopedStore(deps.store, "report_reader").get("reports", order.currentReportId!);
  return row?.status === "rendered" && typeof row.pdfFileId === "string" ? row : null;
}

/** For the engine: the row of a finished report. */
export function reportRowData(
  sealed: ReturnType<typeof sealReport>,
  about: {
    readonly report: SavedReport;
    readonly quality: ReportQuality;
    readonly birthProfileId: string;
    readonly placedAt: string;
    readonly costMicros: number;
  },
): RowData {
  const { report, quality } = about;
  return {
    orderId: report.orderId,
    revision: report.revision,
    status: quality.blocked.length + quality.review.length > 0 ? "review_hold" : "approved",
    languageCode: report.language,
    contentSealed: sealed.contentSealed,
    contentChecksum: sealed.contentChecksum,
    definitionId: report.versions.report.id,
    birthProfileId: about.birthProfileId,
    qualityJson: canonicalJson(quality),
    costMicros: about.costMicros,
    retainUntil: latestEndDate(about.placedAt),
    rev: 0,
  };
}
