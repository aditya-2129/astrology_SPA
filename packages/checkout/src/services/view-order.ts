/** The order page. It shows the order only, never a name, number or birth details. */
import { pageLanguage, type OrderStatus } from "@arthaveda/core";
import type { RowStore } from "@arthaveda/database";
import type { OrderStage } from "../contract.ts";
import { clearCookieHeader } from "../cookies.ts";
import { checkoutStore, privacyStore, tokensOf, type CheckoutRuntime } from "../runtime.ts";
import type { OrderViewWithProgress } from "../transfer-contract.ts";
import { requireCookie, requireOrderAccess, tokenUse } from "./access.ts";
import { readOrderProgress } from "./order-progress.ts";
import { languageName, languageRow, productNames } from "./offer.ts";

const STAGES: Record<OrderStatus, OrderStage> = {
  submitted: "received",
  validated: "received",
  queued: "received",
  processing: "preparing",
  // A person looks at it. The page does not say why.
  review_hold: "checking",
  report_ready: "almost_done",
  delivery_pending: "almost_done",
  completed: "finished",
  failed: "problem",
  cancelled: "cancelled",
};
export const stageOf = (status: OrderStatus) => STAGES[status];

export async function viewOrder(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
  options: { readonly jobStore?: RowStore } = {},
): Promise<OrderViewWithProgress> {
  const viewer = await requireOrderAccess(runtime, headers, ref);
  const { order } = viewer;
  const [product, language, progress] = await Promise.all([
    checkoutStore(runtime).get("products", order.productId),
    languageRow(runtime, order.languageCode),
    readOrderProgress(runtime, {
      order,
      access: viewer.access,
      expiresAt: viewer.expiresAt,
      ...(options.jobStore ? { jobStore: options.jobStore } : {}),
    }),
  ]);
  return {
    orderNumber: order.orderNumber,
    product: await productNames(runtime, pageLanguage(headers))(product),
    language: languageName(language, order.languageCode),
    placedAt: order.placedAt,
    status: stageOf(order.status),
    canCancel: progress.allowedActions.includes("cancel"),
    hasReport: progress.allowedActions.includes("read_report"),
    progress,
  };
}

/**
 * Works at once, also for a copy of the owner cookie. Removing the parent grant also invalidates
 * every unused transfer reference and derived read-only cookie. The order itself continues.
 */
export async function forgetOrder(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
  setCookie: (header: string) => void,
): Promise<Record<string, never>> {
  const cookie = requireCookie(runtime, headers, ref);
  const tokens = tokensOf(runtime, privacyStore(runtime));
  const token = await tokens.consume(tokenUse(runtime, cookie));
  await tokens.revoke({ tokenId: token.$id, revokedCode: "guest_removed" });
  setCookie(clearCookieHeader(runtime, ref));
  return {};
}
