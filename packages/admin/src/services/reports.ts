/**
 * Saved reports for the owner: the list, one report with what the checks say about it now, and the
 * decisions. No name, number or birth detail is read here, and every opening is written down first.
 * See docs/phase-11/implementation-plan.md sections 8 and 12.
 */
import { notifyReports } from "@arthaveda/database";
import {
  DownloadFile,
  HOLD_REASONS,
  RETENTION_DAYS,
  daysAfter,
  isAppError,
  isAuditCode,
  parseOwnerNote,
  reportView,
  statementsOf,
  type OrderStatus,
} from "@arthaveda/core";
import {
  MAX_QUERY_LIMIT,
  closesOn,
  decideReport,
  isPdfBeingMade,
  newVersionOf,
  openPdf,
  openReport,
  readQuality,
  recheckReport,
  remakePdf,
  remakeReport,
  reportRowId,
  isReportOver,
  reportRowsOf,
  rowToOrder,
  scopedStore,
  versionsToday,
  type OrderRecord,
  type PersonalKeys,
  type Row,
} from "@arthaveda/database";
import type {
  ReportDetail,
  ReportEntry,
  ReportList,
  ReportReason,
  ReportVersion,
} from "../contract.ts";
import { AdminError } from "../errors.ts";
import type { AdminActor, AdminRequest } from "../guard.ts";
import { fields, integer, text } from "../input.ts";
import { auditOf, type AdminRuntime } from "../runtime.ts";
import { memberNames } from "./configuration.ts";

const reviewStore = (runtime: AdminRuntime) => scopedStore(runtime.store, "report_review");

function keysOf(runtime: AdminRuntime): PersonalKeys {
  if (!runtime.keys) throw new AdminError("reports_closed");
  return runtime.keys;
}

const UNKNOWN = {
  meaning: "The order waits for a reason this page does not know.",
  next: "Have a developer look at it.",
};
function reasonOf(code: string): ReportReason {
  const known = Object.hasOwn(HOLD_REASONS, code) ? HOLD_REASONS[code]! : UNKNOWN;
  return { code: isAuditCode(code) ? code : "unknown", meaning: known.meaning, next: known.next };
}

/** Any other order has no report to look at. */
const STATES: Partial<Record<OrderStatus, ReportEntry["state"]>> = {
  queued: "preparing",
  processing: "preparing",
  review_hold: "waiting",
  report_ready: "approved",
  delivery_pending: "approved",
  completed: "delivered",
};

function entryOf(row: Row): ReportEntry {
  const order = rowToOrder(row);
  const isWaiting = order.status === "review_hold";
  return {
    orderId: order.$id,
    orderNumber: order.orderNumber,
    language: order.languageCode,
    isMadeUp: order.isSynthetic,
    state: STATES[order.status]!,
    reason: isWaiting ? reasonOf(order.failureCode ?? "") : null,
    hasReport: order.currentReportId !== undefined,
    since: String(row.$updatedAt ?? order.placedAt),
    closesOn: closesOn(order),
  };
}

/** Waiting orders first, and among them those that are closed soonest. */
export async function listReports(request: AdminRequest): Promise<ReportList> {
  const store = reviewStore(request.runtime);
  const inStatus = (status: OrderStatus, direction: "asc" | "desc", limit: number) =>
    store.list("orders", {
      filters: [{ field: "status", op: "eq", value: status }],
      orderBy: { field: "placedAt", direction },
      limit,
    });
  const [held, ready, approved, delivered] = await Promise.all([
    inStatus("review_hold", "asc", MAX_QUERY_LIMIT),
    inStatus("report_ready", "desc", 25),
    inStatus("delivery_pending", "desc", 25),
    inStatus("completed", "desc", 25),
  ]);
  return {
    waiting: held.map(entryOf),
    others: [...ready, ...approved, ...delivered].map(entryOf).filter(({ hasReport }) => hasReport),
    isCut: held.length === MAX_QUERY_LIMIT,
  };
}

async function orderOf(runtime: AdminRuntime, id: string) {
  const row = await reviewStore(runtime).get("orders", id);
  const order = row && rowToOrder(row);
  if (!order || !STATES[order.status]) throw new AdminError("not_found");
  return { row, order };
}

function versionOf(row: Row, order: OrderRecord): ReportVersion {
  const isPresent = row.$id === order.currentReportId;
  const state = ((): ReportVersion["state"] => {
    if (!isPresent) return "replaced";
    if (row.status === "failed") return "kept_back";
    if (order.status === "completed") return "delivered";
    return STATES[order.status] === "approved" ? "approved" : "waiting";
  })();
  return { revision: Number(row.revision), state, isPresent };
}

async function contentsOf(runtime: AdminRuntime, order: OrderRecord, row: Row) {
  const keys = keysOf(runtime);
  const isPresent = row.$id === order.currentReportId;
  try {
    // An older version is only for reading, so it is not judged by the rules of today.
    if (!isPresent) return { report: openReport(keys, row), blocked: [] };
    return await recheckReport({ store: runtime.store, keys }, order, row);
  } catch (error) {
    if (!isAppError(error) || error.detailCode !== "report_damaged") throw error;
    return { report: null, blocked: ["report_damaged"] };
  }
}

const hasPdf = (row: Row) => row.status !== "expired" && typeof row.pdfFileId === "string";

export async function openSavedReport(
  request: AdminRequest,
  query: URLSearchParams,
  actor: AdminActor,
  id: string,
): Promise<ReportDetail> {
  const { runtime, requestId } = request;
  if ([...query.keys()].some((key) => key !== "version")) throw new AdminError("invalid_request");
  const asked = query.get("version");
  if (asked !== null && !/^[1-9]\d?$/.test(asked)) throw new AdminError("invalid_request");
  const store = reviewStore(runtime);
  const { row: orderRow, order } = await orderOf(runtime, id);
  const [{ reports, reviews }, newest, nameOf] = await Promise.all([
    reportRowsOf(store, order.$id),
    newVersionOf({ store: runtime.store, clock: runtime.clock }, order),
    memberNames(runtime),
  ]);
  const nowIso = runtime.clock.nowIso();
  const kept = reports.filter((row) => !isReportOver(order, row, nowIso));
  const rows = kept.sort((a, b) => Number(b.revision) - Number(a.revision));
  const wanted =
    asked === null
      ? (rows.find((row) => row.$id === order.currentReportId) ?? rows[0])
      : rows.find((row) => row.$id === reportRowId(order.$id, Number(asked)));
  if (asked !== null && !wanted) throw new AdminError("not_found");

  let shown: ReportDetail["shown"] = null;
  if (wanted) {
    keysOf(runtime);
    const version = versionOf(wanted, order);
    // Written down first. If that fails, nothing is opened.
    await auditOf(runtime).append({
      actorType: "admin",
      actorId: actor.userId,
      actionCode: "report.opened",
      resourceType: "order",
      resourceId: order.$id,
      outcome: "success",
      detail: { revision: version.revision },
      requestId,
    });
    const { report, blocked } = await contentsOf(runtime, order, wanted);
    shown = {
      ...version,
      view: report && reportView(report, { withOrigin: true }),
      blocked: blocked.map(reasonOf),
      review: version.isPresent ? (readQuality(wanted)?.review ?? []).map(reasonOf) : [],
      createdAt: report?.createdAt ?? null,
      statements: report ? statementsOf(report).length : 0,
      costMicros: Number(wanted.costMicros ?? 0),
      calls: report?.costs.calls.reduce((sum, { calls }) => sum + calls, 0) ?? 0,
      textsRelease: report?.versions.content.release ?? null,
      chaptersVersion: report?.versions.report.version ?? null,
      pdf: hasPdf(wanted)
        ? { pages: Number(wanted.pageCount), sizeBytes: Number(wanted.sizeBytes) }
        : null,
      isPdfBeingMade:
        version.isPresent && (await isPdfBeingMade(store, order.$id, version.revision)),
    };
  }

  const mayDecide = actor.capabilities.has("reviews.decide");
  const isOver = nowIso >= daysAfter(order.placedAt, DAYS_UNTIL_THE_END);
  const isDecidable =
    mayDecide && !isOver && shown?.isPresent === true && shown.state !== "kept_back";
  const revisionOf = new Map(rows.map((row) => [row.$id, Number(row.revision)]));
  return {
    order: entryOf(orderRow),
    versions: rows.map((row) => versionOf(row, order)),
    shown,
    // A note ends with its report.
    decisions: reviews
      .filter((review) => revisionOf.has(String(review.reportId)))
      .map((review) => ({
        revision: revisionOf.get(String(review.reportId))!,
        decision: review.decision === "approved" ? ("approved" as const) : ("rejected" as const),
        by: nameOf(String(review.reviewerId)),
        at: String(review.decidedAt),
        note: typeof review.notes === "string" ? review.notes : null,
      }))
      .sort((a, b) => b.at.localeCompare(a.at)),
    may: {
      approve: isDecidable && shown?.state === "waiting" && shown.blocked.length === 0,
      reject: isDecidable && (shown?.state === "waiting" || shown?.state === "approved"),
      remakeAfter: mayDecide && newest?.isPossible ? newest.after : null,
      remakePdf:
        isDecidable && shown?.state === "delivered" && shown.pdf !== null && !shown.isPdfBeingMade,
    },
  };
}
/** The latest day anything of an order is kept. */
const DAYS_UNTIL_THE_END = RETENTION_DAYS.unfinishedOrder + RETENTION_DAYS.personalDetails;

/** What the note may hold is decided in one place. Here it only gets the name of its field. */
function noteOf(value: unknown): string {
  const note = value === undefined ? "" : text(value, /^[\s\S]{0,500}$/).trim();
  try {
    return note && parseOwnerNote(note);
  } catch {
    throw new AdminError("invalid_request", { fields: ["note"] });
  }
}

export async function decide(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
): Promise<{ readonly decision: "approved" | "rejected" }> {
  const { runtime, requestId } = request;
  const input = fields(body, ["version", "decision"], ["note"]);
  const decision = text(input.decision, /^(approved|rejected)$/) as "approved" | "rejected";
  const note = noteOf(input.note);
  const { status } = await decideReport(
    { store: runtime.store, keys: keysOf(runtime), clock: runtime.clock },
    {
      orderId: id,
      revision: integer(input.version),
      decision,
      ...(note ? { note } : {}),
      actorId: actor.userId,
      requestId,
    },
  );
  if (status === "approved") await notifyReports(runtime);
  return { decision: status };
}

/** The same file the customer gets. Every opening is written down first. */
export async function downloadPdf(
  request: AdminRequest,
  query: URLSearchParams,
  actor: AdminActor,
  id: string,
): Promise<DownloadFile> {
  const { runtime, requestId } = request;
  const { order } = await orderOf(runtime, id);
  const revision = query.get("version") ?? "";
  if (!/^[1-9]\d?$/.test(revision) || [...query.keys()].length !== 1) {
    throw new AdminError("invalid_request");
  }
  const keys = keysOf(runtime);
  if (!runtime.files) throw new AdminError("reports_closed");
  const row = await reviewStore(runtime).get("reports", reportRowId(order.$id, Number(revision)));
  const isOpen = row && hasPdf(row) && !isReportOver(order, row, runtime.clock.nowIso());
  if (!isOpen) throw new AdminError("not_found");
  await auditOf(runtime).append({
    actorType: "admin",
    actorId: actor.userId,
    actionCode: "report.pdf_opened",
    resourceType: "order",
    resourceId: order.$id,
    outcome: "success",
    detail: { revision: Number(revision) },
    requestId,
  });
  const bytes = await openPdf({ files: runtime.files, keys }, row);
  return new DownloadFile(`ArthaVeda-Report-${order.orderNumber}-V${revision}.pdf`, bytes);
}

/** From the saved report, so the words are the same and it costs nothing. */
export async function remakeSavedPdf(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
): Promise<Record<string, never>> {
  const { runtime, requestId } = request;
  fields(body, []);
  await remakePdf(
    { store: runtime.store, clock: runtime.clock },
    { orderId: id, actorId: actor.userId, requestId },
  );
  await notifyReports(runtime);
  return {};
}

/** Made from the saved answers with the texts of today, so it costs nothing. */
export async function remake(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
): Promise<{ readonly version: number }> {
  const { runtime, requestId } = request;
  const input = fields(body, ["after"]);
  const after = integer(input.after);
  const { order } = await orderOf(runtime, id);
  const versions = await versionsToday(runtime.store, order).catch((error: unknown) => {
    throw isAppError(error) ? new AdminError("nothing_published") : error;
  });
  const { revision } = await remakeReport(
    { store: runtime.store, clock: runtime.clock },
    { orderId: id, after, versions, actorId: actor.userId, requestId },
  );
  await notifyReports(runtime);
  return { version: revision };
}
