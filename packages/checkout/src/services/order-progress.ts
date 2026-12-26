/**
 * Dedicated read-only progress projection for authorised order viewers (Phase 15 section 6).
 * Reads jobs by `orderId` through its own narrow read-only identity so `guest_checkout` never
 * gains job read access. Never returns job keys, raw errors, providers, profile IDs or internal
 * review reasons.
 */
import {
  isPdfJob,
  reportRowId,
  rowToJob,
  scopedStore,
  type JobRecord,
  type OrderRecord,
  type RowStore,
} from "@arthaveda/database";
import { personalEndDate } from "@arthaveda/core";
import type { CheckoutRuntime } from "../runtime.ts";
import {
  MAX_RETRY_BACKOFF_SECONDS,
  type OrderAction,
  type OrderProgress,
  type OrderViewerAccess,
  type ProgressDetail,
} from "../transfer-contract.ts";
import { hasReport, hasVerifiedPdf } from "./read-report.ts";

export const ORDER_PROGRESS_IDENTITY = "order_progress" as const;

/** Scoped store that may only list jobs by exact `orderId` and write nothing. */
export const progressStore = (runtime: CheckoutRuntime): RowStore =>
  scopedStore(runtime.store, ORDER_PROGRESS_IDENTITY);

const MAX_ORDER_JOBS = 100;
const PDF_JOB_KEY = /:pdf(?:\.([1-9]\d?))?:([1-9]\d*)$/;

interface ParsedJob {
  readonly job: JobRecord;
  readonly revision: number;
  readonly pdfSequence: number;
  readonly isPdf: boolean;
}

function parseJob(job: JobRecord): ParsedJob | null {
  if (isPdfJob(job)) {
    const match = PDF_JOB_KEY.exec(job.jobKey);
    if (!match) return null;
    const pdfSequence = match[1] ? Number(match[1]) : 1;
    const revision = Number(match[2]);
    if (!Number.isSafeInteger(revision) || revision < 1) return null;
    return { job, revision, pdfSequence, isPdf: true };
  }
  const revision = Number(job.jobKey.split(":").at(-1));
  if (!Number.isSafeInteger(revision) || revision < 1) return null;
  return { job, revision, pdfSequence: 0, isPdf: false };
}

function clampRetrySeconds(nextActionAt: string, nowMs: number): number | null {
  const remaining = Math.ceil((Date.parse(nextActionAt) - nowMs) / 1000);
  if (!Number.isFinite(remaining) || remaining <= 0) return null;
  return Math.min(MAX_RETRY_BACKOFF_SECONDS, remaining);
}

function currentRevisionFor(order: OrderRecord, parsed: readonly ParsedJob[]): number | null {
  if (parsed.length === 0) return null;
  if (order.currentReportId !== undefined) {
    const matched = parsed.find(
      (item) => reportRowId(order.$id, item.revision) === order.currentReportId,
    );
    if (matched) return matched.revision;
  }
  const active = parsed.filter((item) => item.job.status !== "cancelled");
  const pool = active.length > 0 ? active : parsed;
  return Math.max(...pool.map((item) => item.revision));
}

function latestOf(
  items: readonly ParsedJob[],
  pick: (a: ParsedJob, b: ParsedJob) => number,
): ParsedJob | null {
  if (items.length === 0) return null;
  return [...items].sort(pick).at(-1) ?? null;
}

export interface ProjectProgressInput {
  readonly order: OrderRecord;
  readonly jobs: readonly JobRecord[];
  readonly access: OrderViewerAccess;
  readonly expiresAt: string;
  readonly nowIso: string;
  readonly pdfAvailable: boolean;
}

/**
 * Pure projection from an order and its jobs to the customer-safe `OrderProgress`.
 * Safe for unit testing and guarantees zero leakage of internal job fields.
 */
export function projectOrderProgress(input: ProjectProgressInput): OrderProgress {
  const { order, access, expiresAt, nowIso } = input;
  const nowMs = Date.parse(nowIso);
  const ownedJobs = input.jobs
    .filter((job) => job.orderId === order.$id)
    .map(parseJob)
    .filter((item): item is ParsedJob => item !== null);
  const revision = currentRevisionFor(order, ownedJobs);
  const currentJobs =
    revision === null ? [] : ownedJobs.filter((item) => item.revision === revision);

  const reportJob =
    latestOf(
      currentJobs.filter((item) => item.job.queue === "report" && !item.isPdf),
      (a, b) => a.job.rev - b.job.rev,
    )?.job ?? null;
  const pdfJob =
    latestOf(
      currentJobs.filter((item) => item.isPdf),
      (a, b) => a.pdfSequence - b.pdfSequence || a.job.rev - b.job.rev,
    )?.job ?? null;
  const deliveryJob =
    latestOf(
      currentJobs.filter((item) => item.job.queue === "delivery"),
      (a, b) => a.job.rev - b.job.rev,
    )?.job ?? null;

  const isExpired =
    order.status === "completed" &&
    order.closedAt !== undefined &&
    nowMs >= Date.parse(personalEndDate(order.closedAt, order.placedAt));
  const readable = hasReport(order, nowIso);
  const pdfAvailable = order.status === "completed" && readable && input.pdfAvailable;

  let stage: ProgressDetail;
  let retryAfterSeconds: number | null = null;
  let jobStillQueued = false;

  if (order.status === "cancelled") {
    stage = "cancelled";
  } else if (order.status === "failed") {
    stage = "failed";
  } else if (order.status === "review_hold") {
    stage = "review_hold";
  } else if (order.status === "completed") {
    stage = isExpired ? "expired" : "completed";
  } else if (order.status === "submitted" || order.status === "validated") {
    stage = "queued";
  } else if (order.status === "queued") {
    if (reportJob?.status === "retry_wait") {
      stage = "retry_scheduled";
      retryAfterSeconds = clampRetrySeconds(reportJob.nextActionAt, nowMs);
    } else if (reportJob?.status === "review_hold") {
      stage = "review_hold";
    } else if (reportJob?.status === "leased") {
      stage = "processing";
    } else {
      stage = "queued";
      jobStillQueued = reportJob?.status === "queued";
    }
  } else if (order.status === "processing") {
    if (reportJob?.status === "retry_wait") {
      stage = "retry_scheduled";
      retryAfterSeconds = clampRetrySeconds(reportJob.nextActionAt, nowMs);
    } else if (reportJob?.status === "review_hold") {
      stage = "review_hold";
    } else {
      stage = "processing";
    }
  } else if (order.status === "report_ready") {
    if (pdfJob?.status === "retry_wait") {
      stage = "retry_scheduled";
      retryAfterSeconds = clampRetrySeconds(pdfJob.nextActionAt, nowMs);
    } else if (pdfJob?.status === "review_hold") {
      stage = "review_hold";
    } else {
      stage = "rendering";
    }
  } else {
    // delivery_pending
    if (deliveryJob?.status === "retry_wait") {
      stage = "retry_scheduled";
      retryAfterSeconds = clampRetrySeconds(deliveryJob.nextActionAt, nowMs);
    } else if (deliveryJob?.status === "review_hold") {
      stage = "review_hold";
    } else {
      stage = "rendering";
    }
  }

  const canRefreshAutomatically =
    stage === "queued" ||
    stage === "processing" ||
    stage === "rendering" ||
    stage === "retry_scheduled";

  const allowedActions: OrderAction[] = [];
  if (access === "owner") {
    allowedActions.push("forget");
    if (order.status === "queued" && jobStillQueued) allowedActions.push("cancel");
    if (stage !== "cancelled" && stage !== "expired") allowedActions.push("transfer");
  } else {
    allowedActions.push("clear_device");
  }
  if (stage === "completed" && readable) {
    allowedActions.push("read_report");
    if (pdfAvailable) allowedActions.push("download_pdf");
  }

  return {
    stage,
    retryAfterSeconds,
    pdfAvailable,
    canRefreshAutomatically,
    access,
    allowedActions,
    expiresAt,
  };
}

/**
 * Fetches jobs for an already-authorised order through the dedicated read-only `order_progress`
 * store and returns the customer-safe progress projection.
 */
export async function readOrderProgress(
  runtime: CheckoutRuntime,
  input: {
    readonly order: OrderRecord;
    readonly access: OrderViewerAccess;
    readonly expiresAt: string;
    /** Optional store override for focused tests. Defaults to scoped `order_progress`. */
    readonly jobStore?: RowStore;
  },
): Promise<OrderProgress> {
  const store = input.jobStore ?? progressStore(runtime);
  const nowIso = runtime.clock.nowIso();
  const jobs: JobRecord[] = [];
  let cursorAfter: string | undefined;
  for (;;) {
    const rows = await store.list("jobs", {
      filters: [{ field: "orderId", op: "eq", value: input.order.$id }],
      limit: MAX_ORDER_JOBS,
      ...(cursorAfter ? { cursorAfter } : {}),
    });
    jobs.push(...rows.map(rowToJob));
    if (rows.length < MAX_ORDER_JOBS) break;
    const next = rows.at(-1)!.$id;
    if (next === cursorAfter || jobs.length >= 2000) throw new Error("Invalid order job history");
    cursorAfter = next;
  }
  const pdfAvailable =
    input.order.status === "completed" && hasReport(input.order, nowIso)
      ? await hasVerifiedPdf(runtime, input.order)
      : false;
  return projectOrderProgress({
    order: input.order,
    jobs,
    access: input.access,
    expiresAt: input.expiresAt,
    nowIso,
    pdfAvailable,
  });
}
