/**
 * Deleting guest details: by the guest before work starts, and by date. Rows are emptied, not
 * removed, so an order's references stay valid. See docs/phase-05/implementation-plan.md section 11.
 */
import {
  AppError,
  RETENTION_DAYS,
  StoreError,
  TERMINAL_JOB_STATUSES,
  canonicalJson,
  digest,
  canTransitionOrder,
  daysAfter,
  defaultClock,
  isStoreError,
  latestEndDate,
  personalEndDate,
  rowIdFrom,
  type Clock,
  type OrderStatus,
} from "@arthaveda/core";
import type { FileStore } from "../store/files.ts";
import {
  MAX_QUERY_LIMIT,
  type Row,
  type RowOperation,
  type RowQuery,
  type RowStore,
  type TableId,
} from "../store/port.ts";
import { emptiedBirth } from "./birth-details.ts";
import { auditRowId, createAuditRepository } from "./audit.ts";
import { rowToJob, type JobRecord } from "./jobs.ts";
import { pdfFileId, reportOfFile } from "./pdf-files.ts";
import { rowToOrder, type OrderRecord } from "./orders.ts";
import { emptyReportOps, latestReportJob, reportRowsOf } from "./reports.ts";
import { accountOrderId, removeLinkOps } from "./accounts.ts";
import {
  emptyAnswerOps,
  pendingUsageRow,
  savedAnswerRows,
  unknownResultOps,
} from "./provider-calls.ts";
import { lostRace, unchanged, update } from "./row-ops.ts";

const CLOSED: readonly OrderStatus[] = ["completed", "failed", "cancelled"];
const OPEN: readonly OrderStatus[] = [
  "submitted",
  "validated",
  "queued",
  "processing",
  "review_hold",
  "report_ready",
  "delivery_pending",
];

export interface RetentionDeps {
  readonly store: RowStore;
  readonly clock?: Clock;
  /** Where the PDFs are. Without it no report with a PDF can be emptied. */
  readonly files?: FileStore;
  /** Told a code when something is left for the clean-up. */
  readonly onProblem?: (code: string) => void;
}

/** Every value that is about a person, and every digest made from one. */
function emptyOps(customer: Row, profileIds: readonly string[], nowIso: string): RowOperation[] {
  return [
    unchanged("customers", customer),
    update("customers", customer.$id, {
      status: "anonymised",
      displayNameSealed: null,
      phoneSealed: null,
      phoneLookup: null,
      emailSealed: null,
      preferredLanguage: null,
      retainUntil: null,
    }),
    ...profileIds.map((id) => update("birth_profiles", id, emptiedBirth(nowIso))),
  ];
}

/** The order keeps its settings, without the digest of what the guest sent. */
function withoutRequest(order: OrderRecord) {
  // A damaged snapshot must not stop the deletion, and must not look intact afterwards.
  let snapshot: Record<string, unknown> = {};
  let intact = digest(order.snapshotJson) === order.snapshotChecksum;
  try {
    snapshot = { ...(JSON.parse(order.snapshotJson) as Record<string, unknown>) };
  } catch {
    intact = false;
  }
  delete snapshot.request;
  const snapshotJson = canonicalJson(snapshot);
  return {
    snapshotJson,
    snapshotChecksum: digest(intact ? snapshotJson : `damaged:${order.$id}`),
    requestHash: digest(`erased:${order.$id}`),
  };
}

const cancelOrderOps = (order: OrderRecord, nowIso: string): RowOperation[] => [
  unchanged("orders", order),
  update("orders", order.$id, { status: "cancelled", closedAt: nowIso }),
];

const revokeOp = (tokenId: string, revokedCode: string, nowIso: string) =>
  update("access_tokens", tokenId, { revokedAt: nowIso, revokedCode });

/** A guard, and not a limit to reach: a file ends together with its report. */
const MAX_FILES = 100_000;
export const GUEST_CANCELLED = "guest_cancelled";

/**
 * Cancels an order nobody has started on and deletes the details, in one transaction. A worker
 * claiming the job at the same moment changes the same two `rev` columns, so exactly one wins.
 */
export async function cancelGuestOrder(
  deps: RetentionDeps,
  input: {
    readonly orderId: string;
    readonly tokenId: string;
    readonly noticeVersion: string;
    readonly noticeLanguage: string;
    readonly requestId: string;
  },
): Promise<"cancelled" | "too_late"> {
  const { store } = deps;
  const clock = deps.clock ?? defaultClock;
  const audit = createAuditRepository({ store, clock });

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const orderRow = await store.get("orders", input.orderId);
    if (!orderRow) throw new AppError("not_found", "Order missing");
    const order = rowToOrder(orderRow);
    const customer = order.customerId ? await store.get("customers", order.customerId) : null;
    if (!customer || !order.birthProfileId) throw new AppError("not_found", "Customer missing");
    // An earlier attempt whose answer was lost.
    if (order.status === "cancelled" && customer.status === "anonymised") return "cancelled";
    const jobRow = await latestReportJob(store, order.$id);
    if (order.status !== "queued" || jobRow?.status !== "queued") return "too_late";
    // A held calculation that was released waits as "queued" again and can have saved answers.
    const answers = await savedAnswerRows(store, order.$id);
    // An earlier version, when the present one is only waiting to be made.
    const { reports, reviews } = await reportRowsOf(store, order.$id);
    const nowIso = clock.nowIso();
    const entry = {
      actorType: "customer",
      actorId: "guest",
      outcome: "success",
      requestId: input.requestId,
    } as const;
    try {
      await store.commit([
        ...cancelOrderOps(order, nowIso),
        update("orders", order.$id, withoutRequest(order)),
        unchanged("jobs", jobRow),
        update("jobs", jobRow.$id, { status: "cancelled", finishedAt: nowIso }),
        ...emptyOps(customer, [order.birthProfileId], nowIso),
        ...emptyAnswerOps(answers),
        ...emptyReportOps(reports, reviews),
        update("orders", order.$id, { currentReportId: null }),
        revokeOp(input.tokenId, GUEST_CANCELLED, nowIso),
        {
          kind: "create",
          table: "consents",
          rowId: rowIdFrom("con_", `${order.$id}:data_processing:withdrawn`),
          data: {
            subjectType: "order",
            subjectId: order.$id,
            purpose: "data_processing",
            decision: "withdrawn",
            noticeVersion: input.noticeVersion,
            languageCode: input.noticeLanguage,
            source: "web",
            decidedAt: nowIso,
          },
        },
        audit.appendOp(
          {
            ...entry,
            actionCode: "order.cancelled_by_guest",
            resourceType: "order",
            resourceId: order.$id,
          },
          auditRowId("guest", "order.cancelled_by_guest", order.$id),
        ),
        audit.appendOp(
          {
            ...entry,
            actionCode: "customer.erased",
            resourceType: "customer",
            resourceId: customer.$id,
            detail: { reason: GUEST_CANCELLED },
          },
          auditRowId("guest", "customer.erased", customer.$id),
        ),
      ]);
      // The report is empty now, so the clean-up finds whatever is left here.
      for (const report of reports) {
        await deps.files
          ?.remove(pdfFileId(report.$id))
          .catch(() => deps.onProblem?.("pdf_left_behind"));
      }
      return "cancelled";
    } catch (error) {
      // Read again: either a worker won, or this attempt was saved after all.
      if (!lostRace(error) && !(isStoreError(error) && error.code === "unknown_outcome")) {
        throw error;
      }
    }
  }
  throw new AppError("unknown_outcome", "Cancelling could not be confirmed");
}

export interface RetentionCounts {
  /** Unfinished orders closed. */
  readonly closed: number;
  /** Customers whose contact and birth details were deleted. */
  readonly erased: number;
  /** Old order records separated from their emptied rows. */
  readonly unlinked: number;
  /** Saved calculation answers emptied. */
  readonly answers: number;
  /** Saved reports emptied. */
  readonly reports: number;
  /** Files without a report that says anything, deleted. */
  readonly files: number;
  /** Files that belong to no report at all. They are only counted: a person looks at them. */
  readonly strays: number;
  /** Due, but left for the next run: work is active or someone changed the row. */
  readonly waiting: number;
}

/** Rows read for one step of a run. The rest is found by the next run. */
const MAX_ROWS = 2_000;

/**
 * One clean-up run. Without `apply` it does the same reading and saves nothing. Each order or
 * customer is its own transaction, so a run can stop anywhere and be repeated.
 */
export async function runRetention(
  deps: RetentionDeps,
  options: { readonly apply: boolean; readonly requestId: string; readonly limit?: number },
): Promise<RetentionCounts> {
  const { store } = deps;
  const clock = deps.clock ?? defaultClock;
  const audit = createAuditRepository({ store, clock });
  const nowIso = clock.nowIso();
  const limit = options.limit ?? 100;
  const counts = {
    ...{ closed: 0, erased: 0, unlinked: 0, answers: 0, reports: 0 },
    ...{ files: 0, strays: 0, waiting: 0 },
  };
  /** Answers and reports, so that a preview does not count one twice. */
  const emptied = new Set<string>();
  const isPast = (iso: string) => Date.parse(iso) <= Date.parse(nowIso);
  const ago = (days: number) => daysAfter(nowIso, -days);

  /** All pages are read before anything changes, so changes cannot move the place in the list. */
  async function all(table: TableId, query: RowQuery): Promise<Row[]> {
    const rows: Row[] = [];
    while (rows.length < MAX_ROWS) {
      const last = rows.at(-1);
      const page = await store.list(table, {
        ...query,
        limit: MAX_QUERY_LIMIT,
        ...(last ? { cursorAfter: last.$id } : {}),
      });
      rows.push(...page);
      if (page.length < MAX_QUERY_LIMIT) break;
    }
    return rows;
  }

  const profilesOf = (customerId: string) =>
    all("birth_profiles", { filters: [{ field: "customerId", op: "eq", value: customerId }] });

  async function save(kind: "closed" | "erased" | "unlinked", ops: readonly RowOperation[]) {
    if (options.apply) {
      try {
        await store.commit(ops);
      } catch (error) {
        if (!lostRace(error)) throw error;
        counts.waiting += 1;
        return;
      }
    }
    counts[kind] += 1;
  }

  /** Always before the customer, so an interrupted run finds what is left by the customer. */
  async function emptyAnswers(rows: readonly Row[]): Promise<boolean> {
    for (let at = 0; at < rows.length; at += 50) {
      const some = rows.slice(at, at + 50);
      if (options.apply) {
        try {
          await store.commit(emptyAnswerOps(some));
        } catch (error) {
          if (!lostRace(error)) throw error;
          // The next run finds them again. The other customers do not wait for this one.
          counts.waiting += 1;
          return false;
        }
      }
      for (const row of some) emptied.add(row.$id);
      counts.answers += some.length;
    }
    return true;
  }

  /**
   * The same for reports, a few at a time because each is a large row. First the file, and only
   * when it is certainly gone the row: otherwise nobody would find the file again.
   */
  async function emptyReports(rows: readonly Row[], reviews: readonly Row[]): Promise<boolean> {
    for (const row of rows) {
      const own = reviews.filter((review) => review.reportId === row.$id);
      if (options.apply) {
        try {
          if (deps.files) await deps.files.remove(pdfFileId(row.$id));
          else if (row.pdfFileId) throw new StoreError("unavailable", "No access to the files");
        } catch (error) {
          if (!isStoreError(error)) throw error;
          counts.waiting += 1;
          return false;
        }
        try {
          await store.commit([unchanged("reports", row), ...emptyReportOps([row], own)]);
        } catch (error) {
          if (!lostRace(error)) throw error;
          counts.waiting += 1;
          return false;
        }
      }
      emptied.add(row.$id);
      counts.reports += 1;
    }
    return true;
  }

  const isWorking = (job: JobRecord) => job.status === "leased" && !isPast(job.nextActionAt);

  const openJobsOf = async (orderId: string) =>
    (await all("jobs", { filters: [{ field: "orderId", op: "eq", value: orderId }] }))
      .map(rowToJob)
      .filter((job) => !TERMINAL_JOB_STATUSES.has(job.status));

  /**
   * An order that cannot close because nobody settled an operation. Its job stays for a person to
   * decide, but that must not keep the details beyond the latest date.
   */
  async function isStuck(order: OrderRecord): Promise<boolean> {
    if (CLOSED.includes(order.status)) return false;
    const jobs = await openJobsOf(order.$id);
    return jobs.some((job) => job.pendingOperation !== undefined) && !jobs.some(isWorking);
  }

  async function closeUnfinished() {
    const rows = await all("orders", {
      filters: [
        { field: "status", op: "in", value: [...OPEN] },
        { field: "placedAt", op: "lte", value: ago(RETENTION_DAYS.unfinishedOrder) },
      ],
      orderBy: { field: "placedAt", direction: "asc" },
    });
    for (const row of rows) {
      if (counts.closed >= limit) return;
      const order = rowToOrder(row);
      const jobs = await openJobsOf(order.$id);
      // Work in progress ends by itself, and an operation with an unknown result is settled first.
      const usageOps: RowOperation[] = [];
      let active = jobs.some(isWorking);
      for (const job of jobs.filter((j) => j.pendingOperation !== undefined)) {
        // After the latest date nobody can release it any more, so a paid call ends as unknown.
        // Its money stays counted. Any other operation still waits for a person.
        const usage = isPast(latestEndDate(order.placedAt))
          ? await pendingUsageRow(store, job)
          : null;
        if (usage) usageOps.push(...unknownResultOps(usage, nowIso));
        else active = true;
      }
      if (active || !canTransitionOrder(order.status, "cancelled")) {
        counts.waiting += 1;
        continue;
      }
      const retainUntil = personalEndDate(nowIso, order.placedAt);
      const profiles = order.customerId ? await profilesOf(order.customerId) : [];
      await save("closed", [
        ...cancelOrderOps(order, nowIso),
        ...jobs.flatMap((job) => [
          unchanged("jobs", job),
          update("jobs", job.$id, {
            // An abandoned lease cannot become `cancelled`.
            status: job.status === "leased" ? "failed" : "cancelled",
            leaseOwner: null,
            pendingOperation: null,
            finishedAt: nowIso,
            lastErrorCode: "order_closed",
          }),
        ]),
        ...usageOps,
        ...(order.customerId ? [update("customers", order.customerId, { retainUntil })] : []),
        ...profiles.map((p) => update("birth_profiles", p.$id, { retainUntil })),
      ]);
    }
  }

  async function erasePersonal() {
    // `retainUntil` is the latest possible date. An order that closed on its first day is due up
    // to 30 days earlier, so look that far ahead and decide by the order.
    const customers = await all("customers", {
      filters: [
        { field: "status", op: "eq", value: "provisional" },
        {
          field: "retainUntil",
          op: "lte",
          value: daysAfter(nowIso, RETENTION_DAYS.unfinishedOrder),
        },
      ],
      orderBy: { field: "retainUntil", direction: "asc" },
    });
    for (const customer of customers) {
      if (counts.erased >= limit) return;
      const orders = (
        await all("orders", { filters: [{ field: "customerId", op: "eq", value: customer.$id }] })
      ).map(rowToOrder);
      const pastLatest = isPast(String(customer.retainUntil));
      let due = orders.length > 0 || pastLatest;
      for (const o of orders) {
        const ended = o.closedAt !== undefined && CLOSED.includes(o.status);
        due &&= ended
          ? isPast(personalEndDate(o.closedAt!, o.placedAt))
          : isPast(latestEndDate(o.placedAt)) && (await isStuck(o));
      }
      if (!due) continue;
      let isEmpty = true;
      for (const o of orders) {
        isEmpty = (await emptyAnswers(await savedAnswerRows(store, o.$id))) && isEmpty;
        const { reports, reviews } = await reportRowsOf(store, o.$id);
        isEmpty = (await emptyReports(reports, reviews)) && isEmpty;
      }
      if (!isEmpty) continue;
      const profiles = await profilesOf(customer.$id);
      const tokens = (
        await Promise.all(
          orders.map((o) =>
            all("access_tokens", { filters: [{ field: "orderId", op: "eq", value: o.$id }] }),
          ),
        )
      )
        .flat()
        .filter((t) => typeof t.revokedAt !== "string");
      await save("erased", [
        ...emptyOps(
          customer,
          profiles.map((p) => p.$id),
          nowIso,
        ),
        ...orders.flatMap((o) => [
          unchanged("orders", o),
          update("orders", o.$id, { ...withoutRequest(o), currentReportId: null }),
        ]),
        ...tokens.map((t) => revokeOp(t.$id, "retention", nowIso)),
        audit.appendOp(
          {
            actorType: "service",
            actorId: "retention",
            actionCode: "customer.erased",
            resourceType: "customer",
            resourceId: customer.$id,
            outcome: "success",
            requestId: options.requestId,
            detail: { reason: "retention" },
          },
          auditRowId("retention", "customer.erased", customer.$id),
        ),
      ]);
    }
  }

  async function unlinkOrders() {
    const rows = await all("orders", {
      filters: [
        { field: "status", op: "in", value: [...CLOSED] },
        { field: "placedAt", op: "lte", value: ago(RETENTION_DAYS.orderRecord) },
        // Not yet separated.
        { field: "customerId", op: "gt", value: "" },
      ],
      orderBy: { field: "placedAt", direction: "asc" },
    });
    for (const row of rows) {
      if (counts.unlinked >= limit) return;
      const order = rowToOrder(row);
      if (!order.closedAt || !isPast(daysAfter(order.closedAt, RETENTION_DAYS.orderRecord))) {
        continue;
      }
      // Never cut the link to details that still exist: nobody would find them again.
      const customer = await store.get("customers", order.customerId!);
      if (customer && customer.status !== "anonymised") continue;
      // Otherwise the record would still lead to a person, through their account.
      const link = await store.get("account_orders", accountOrderId(order.$id));
      await save("unlinked", [
        unchanged("orders", order),
        update("orders", order.$id, { customerId: null, birthProfileId: null }),
        ...(link?.status === "linked" ? removeLinkOps(link) : []),
      ]);
    }
  }

  /** Answers of an order without a customer record, or missed for any other reason. */
  async function emptyExpiredAnswers() {
    const rows = await all("calculation_cache", {
      filters: [
        { field: "status", op: "in", value: ["fresh", "stale"] },
        { field: "expiresAt", op: "lte", value: nowIso },
      ],
      orderBy: { field: "expiresAt", direction: "asc" },
    });
    // A preview empties nothing, so do not count what the customers above already counted.
    await emptyAnswers(rows.filter((row) => !emptied.has(row.$id)));
  }

  /** The same for reports. The last day stands on the report itself. */
  async function emptyExpiredReports() {
    const rows = await all("reports", {
      filters: [{ field: "retainUntil", op: "lte", value: nowIso }],
      orderBy: { field: "retainUntil", direction: "asc" },
    });
    for (const row of rows) {
      if (emptied.has(row.$id) || row.status === "expired") continue;
      const reviews = await all("report_reviews", {
        filters: [{ field: "reportId", op: "eq", value: row.$id }],
      });
      await emptyReports([row], reviews);
    }
  }

  /** Files that a stopped run or a late upload left behind. */
  async function sweepFiles(): Promise<void> {
    if (!deps.files) return;
    const ids: { readonly id: string; readonly createdAt: string }[] = [];
    while (ids.length < MAX_FILES) {
      const last = ids.at(-1);
      const page = await deps.files.list({
        limit: MAX_QUERY_LIMIT,
        ...(last ? { cursorAfter: last.id } : {}),
      });
      ids.push(...page);
      if (page.length < MAX_QUERY_LIMIT) break;
    }
    for (const { id, createdAt } of ids) {
      const reportId = reportOfFile(id);
      const row = reportId ? await store.get("reports", reportId) : null;
      if (row?.status === "expired") {
        try {
          if (options.apply) await deps.files.remove(id);
          counts.files += 1;
        } catch (error) {
          if (!isStoreError(error)) throw error;
          counts.waiting += 1;
        }
      } else if (!row && isPast(daysAfter(createdAt, 1))) counts.strays += 1;
    }
  }

  await closeUnfinished();
  await erasePersonal();
  await emptyExpiredAnswers();
  await emptyExpiredReports();
  await unlinkOrders();
  // Last, because it reads a row for every file. A file store that fails must not stop the rest.
  await sweepFiles().catch((error: unknown) => {
    if (!isStoreError(error)) throw error;
    counts.waiting += 1;
  });
  if (options.apply) {
    await audit.append({
      actorType: "service",
      actorId: "retention",
      actionCode: "retention.run",
      resourceType: "retention",
      resourceId: "guest_details",
      outcome: "success",
      requestId: options.requestId,
      detail: counts,
    });
  }
  return counts;
}
