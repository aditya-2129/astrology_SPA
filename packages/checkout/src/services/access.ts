/** Opening one order with the secret this browser holds. Every failure looks the same. */
import { isAppError } from "@arthaveda/core";
import {
  createOrdersRepository,
  type AccessTokenRecord,
  type OrderRecord,
  type RowStore,
} from "@arthaveda/database";
import { readCheckoutCookie, type CheckoutCookie } from "../cookies.ts";
import { CheckoutError } from "../errors.ts";
import {
  checkoutSecrets,
  checkoutStore,
  tokenPepper,
  tokensOf,
  type CheckoutRuntime,
} from "../runtime.ts";

export const tokenUse = (runtime: CheckoutRuntime, cookie: CheckoutCookie) => ({
  rawToken: checkoutSecrets(cookie.secret).token,
  expectedPurpose: "guest_order" as const,
  pepper: tokenPepper(runtime),
});

export function requireCookie(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
): CheckoutCookie {
  const cookie = readCheckoutCookie(runtime, headers, ref);
  if (!cookie) throw new CheckoutError("order_unavailable");
  return cookie;
}

export async function orderFor(
  runtime: CheckoutRuntime,
  token: AccessTokenRecord,
  store: RowStore = checkoutStore(runtime),
): Promise<OrderRecord> {
  const order = token.orderId
    ? await createOrdersRepository({ store }).getById(token.orderId)
    : null;
  if (!order) throw new CheckoutError("order_unavailable");
  return order;
}

/**
 * `none` means this checkout has no order yet. `closed` means its order can no longer be opened.
 */
export async function stateOf(
  runtime: CheckoutRuntime,
  cookie: CheckoutCookie,
): Promise<"none" | "closed" | OrderRecord> {
  try {
    return await orderFor(runtime, await tokensOf(runtime).check(tokenUse(runtime, cookie)));
  } catch (error) {
    if (error instanceof CheckoutError) return "closed";
    if (!isAppError(error) || !error.code.startsWith("token_")) throw error;
    return error.code === "token_invalid" ? "none" : "closed";
  }
}

export interface HeldOrder {
  readonly orderId: string;
  /** Null once an old record was separated from the person. */
  readonly customerId: string | null;
}

/** The order this request can open with its own cookie, or null. Used by customer accounts. */
export async function heldOrder(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
): Promise<HeldOrder | null> {
  const cookie = readCheckoutCookie(runtime, headers, ref);
  const state = cookie ? await stateOf(runtime, cookie) : "none";
  if (typeof state === "string") return null;
  return { orderId: state.$id, customerId: state.customerId ?? null };
}
