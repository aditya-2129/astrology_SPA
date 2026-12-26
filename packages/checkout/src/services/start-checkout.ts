/** Prepares one checkout. It saves nothing on the server. */
import { CHECKOUT_SECONDS, MAX_ORDERS_PER_BROWSER, RECENT_ORDER_SECONDS } from "@arthaveda/core";
import type { RecentOrder, StartResult } from "../contract.ts";
import { checkoutCookieHeader, clearCookieHeader, listCheckoutCookies } from "../cookies.ts";
import { CheckoutError } from "../errors.ts";
import type { CheckoutRuntime } from "../runtime.ts";
import { stateOf } from "./access.ts";
import { findProduct, loadOffer } from "./offer.ts";

/** Open forms in other tabs that keep their cookie. */
const MAX_WAITING = 3;
/** A newer one is kept beyond that, because its order may be on its way. */
const SETTLE_SECONDS = 10 * 60;

export async function startCheckout(
  runtime: CheckoutRuntime,
  headers: Headers,
  slug: string,
  setCookie: (header: string) => void,
): Promise<StartResult> {
  // Only whether it can be ordered. No word of it is shown.
  await loadOffer(runtime, slug, "en");
  const product = await findProduct(runtime, slug);
  const now = runtime.clock.nowMs();

  const states = await Promise.all(
    listCheckoutCookies(runtime, headers).map(async ({ ref, cookie }) => ({
      ref,
      cookie,
      state: cookie ? await stateOf(runtime, cookie) : ("closed" as const),
    })),
  );
  const orders = states.flatMap(({ ref, state }) =>
    typeof state === "string" ? [] : [{ ref, order: state }],
  );
  const waiting = states
    .filter(
      ({ cookie, state }) =>
        state === "none" && cookie && now - cookie.startedAt < CHECKOUT_SECONDS * 1000,
    )
    .sort((a, b) => b.cookie!.startedAt - a.cookie!.startedAt)
    // Orders and forms together never pass the limit, however many forms are sent.
    .slice(0, Math.max(0, MAX_ORDERS_PER_BROWSER - orders.length - 1))
    .filter(
      ({ cookie }, i) => i < MAX_WAITING - 1 || now - cookie!.startedAt < SETTLE_SECONDS * 1000,
    );
  const keep = new Set([...orders, ...waiting].map((s) => s.ref));
  for (const { ref } of states) {
    if (!keep.has(ref)) setCookie(clearCookieHeader(runtime, ref));
  }
  if (orders.length >= MAX_ORDERS_PER_BROWSER) throw new CheckoutError("too_many_orders_here");

  const recent = orders
    .filter(
      ({ order }) =>
        order.productId === product.$id &&
        now - Date.parse(order.placedAt) < RECENT_ORDER_SECONDS * 1000,
    )
    .sort((a, b) => Date.parse(b.order.placedAt) - Date.parse(a.order.placedAt))
    .map(({ ref, order }): RecentOrder => ({ ref, orderNumber: order.orderNumber }))[0];

  const ref = runtime.ids.randomHex(16);
  setCookie(
    checkoutCookieHeader(runtime, {
      ref,
      secret: runtime.ids.randomHex(32),
      productId: product.$id,
      startedAt: now,
    }),
  );
  return {
    ref,
    submitBy: new Date(now + CHECKOUT_SECONDS * 1000).toISOString(),
    recent: recent ?? null,
  };
}
