/** The guest cancels an order nobody has started on, and the details are deleted. */
import { isAppError, pageLanguage } from "@arthaveda/core";
import { cancelGuestOrder, guestRowIds } from "@arthaveda/database";
import { clearCookieHeader, type CheckoutCookie } from "../cookies.ts";
import { CheckoutError } from "../errors.ts";
import {
  checkoutSecrets,
  privacyStore,
  tokensOf,
  type CheckoutRuntime,
  logCode,
} from "../runtime.ts";
import { requireCookie, tokenUse } from "./access.ts";
import { noticeForWithdrawal } from "./notices.ts";

/** Access ended because this very order was cancelled: a repeat after a lost answer. */
async function alreadyDone(runtime: CheckoutRuntime, cookie: CheckoutCookie): Promise<boolean> {
  const { orderId, customerId } = guestRowIds(checkoutSecrets(cookie.secret).orderKey);
  const store = privacyStore(runtime);
  const order = await store.get("orders", orderId);
  const customer = await store.get("customers", customerId);
  return order?.status === "cancelled" && customer?.status === "anonymised";
}

export async function cancelOrder(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
  requestId: string,
  setCookie: (header: string) => void,
): Promise<Record<string, never>> {
  const cookie = requireCookie(runtime, headers, ref);
  const store = privacyStore(runtime);
  // The notice of the page on which the agreement is withdrawn. The one agreed to stays with the
  // order: cancelling may write consents, but never read them.
  const notice = await noticeForWithdrawal(runtime.store, "order-notice", pageLanguage(headers));
  try {
    const token = await tokensOf(runtime, store).consume(tokenUse(runtime, cookie));
    if (!token.orderId) throw new CheckoutError("order_unavailable");
    const result = await cancelGuestOrder(
      {
        store,
        clock: runtime.clock,
        ...(runtime.files ? { files: runtime.files } : {}),
        onProblem: (code) => logCode(runtime, code, requestId),
      },
      {
        orderId: token.orderId,
        tokenId: token.$id,
        noticeVersion: notice.version,
        noticeLanguage: notice.language,
        requestId,
      },
    );
    if (result === "too_late") throw new CheckoutError("too_late");
  } catch (error) {
    if (!isAppError(error) || error.code !== "token_revoked") throw error;
    if (!(await alreadyDone(runtime, cookie))) throw error;
  }
  setCookie(clearCookieHeader(runtime, ref));
  return {};
}
