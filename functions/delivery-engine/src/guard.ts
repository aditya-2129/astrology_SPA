/**
 * The last look before a report goes out. Whatever happened since it was saved or approved counts:
 * a correction, a withdrawn text, another key, a lost PDF. See docs/phase-11/implementation-plan.md section 6.
 */
import { isAppError } from "@arthaveda/core";
import {
  createOrdersRepository,
  openPdf,
  recheckReport,
  reportRowId,
  revisionOf,
  scopedStore,
  type FileStore,
  type JobRecord,
  type PersonalKeys,
  type RowStore,
} from "@arthaveda/database";

/** Null: it may go out. Otherwise the code of why the order waits for a person. */
export async function deliveryProblem(
  deps: {
    readonly store: RowStore;
    readonly keys?: PersonalKeys;
    readonly files?: FileStore;
  },
  job: JobRecord,
  /** The file is large, so it is opened once and not at every stage. */
  options: { readonly withFile: boolean } = { withFile: true },
): Promise<string | null> {
  if (!deps.keys) return "engine_without_keys";
  if (!deps.files) return "engine_without_pdf";
  const store = scopedStore(deps.store, "report_check");
  const order = await createOrdersRepository({ store }).getById(job.orderId);
  if (!order) return "report_missing";
  const rowId = reportRowId(order.$id, revisionOf(job));
  if (order.currentReportId !== rowId) return "report_missing";
  const row = await store.get("reports", rowId);
  if (!row) return "report_missing";
  // Approved, and its PDF is saved.
  if (row.status !== "rendered") return "report_not_approved";
  try {
    if (options.withFile) await openPdf({ files: deps.files, keys: deps.keys }, row);
    const { blocked } = await recheckReport({ store: deps.store, keys: deps.keys }, order, row);
    return blocked[0] ?? null;
  } catch (error) {
    const code = isAppError(error) ? error.detailCode : undefined;
    if (code === "report_damaged" || code === "pdf_lost") return code;
    throw error;
  }
}
