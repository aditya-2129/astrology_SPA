/**
 * The last look before a report goes out. Whatever happened since it was saved or approved counts:
 * a correction, a withdrawn text, another key. See docs/phase-11/implementation-plan.md section 6.
 */
import { isAppError } from "@arthaveda/core";
import {
  createOrdersRepository,
  recheckReport,
  reportRowId,
  revisionOf,
  scopedStore,
  type JobRecord,
  type PersonalKeys,
  type RowStore,
} from "@arthaveda/database";

/** Null: it may go out. Otherwise the code of why the order waits for a person. */
export async function deliveryProblem(
  deps: { readonly store: RowStore; readonly keys?: PersonalKeys },
  job: JobRecord,
): Promise<string | null> {
  if (!deps.keys) return "engine_without_keys";
  const store = scopedStore(deps.store, "report_check");
  const order = await createOrdersRepository({ store }).getById(job.orderId);
  if (!order) return "report_missing";
  const rowId = reportRowId(order.$id, revisionOf(job));
  if (order.currentReportId !== rowId) return "report_missing";
  const row = await store.get("reports", rowId);
  if (!row) return "report_missing";
  if (row.status !== "approved") return "report_not_approved";
  try {
    const { blocked } = await recheckReport({ store: deps.store, keys: deps.keys }, order, row);
    return blocked[0] ?? null;
  } catch (error) {
    if (isAppError(error) && error.detailCode === "report_damaged") return "report_damaged";
    throw error;
  }
}
