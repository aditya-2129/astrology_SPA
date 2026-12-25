/**
 * The finished report, for whoever already opened the order: with its own secret, or through their
 * account. The report itself holds no name and no birth detail, so the head of the page gets them
 * from their own row.
 */
import { personalEndDate, reportView } from "@arthaveda/core";
import { readBirthForReport, reportForCustomer, type OrderRecord } from "@arthaveda/database";
import type { CustomerReport } from "../contract.ts";
import { CheckoutError } from "../errors.ts";
import { tokensOf, type CheckoutRuntime } from "../runtime.ts";
import { orderFor, requireCookie, tokenUse } from "./access.ts";

/** Whether an order has a report to read. Older made-up orders finished without one. */
export const hasReport = (
  order: Pick<OrderRecord, "status" | "currentReportId" | "placedAt" | "closedAt">,
  nowIso: string,
) =>
  order.status === "completed" &&
  order.currentReportId !== undefined &&
  order.closedAt !== undefined &&
  Date.parse(nowIso) < Date.parse(personalEndDate(order.closedAt, order.placedAt));

/** The caller has to prove first that the order may be opened. Null: nothing to read, or not yet. */
export async function customerReport(
  runtime: CheckoutRuntime,
  order: OrderRecord,
): Promise<CustomerReport | null> {
  const deps = { store: runtime.store, keys: runtime.keys, clock: runtime.clock };
  const report = await reportForCustomer(deps, order);
  if (!report) return null;
  return {
    orderNumber: order.orderNumber,
    subject: await readBirthForReport(deps, order),
    report: reportView(report),
  };
}

export async function readReport(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
): Promise<CustomerReport> {
  const cookie = requireCookie(runtime, headers, ref);
  const token = await tokensOf(runtime).check(tokenUse(runtime, cookie));
  const report = await customerReport(runtime, await orderFor(runtime, token));
  if (!report) throw new CheckoutError("no_report");
  return report;
}
