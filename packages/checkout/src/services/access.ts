/** Opening one order with the secret this browser holds. Every failure looks the same. */
import { isAppError } from "@arthaveda/core";
import {
  createOrdersRepository,
  type AccessTokenRecord,
  type OrderRecord,
  type Row,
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
import type { OrderViewerAccess } from "../transfer-contract.ts";
import { readReadOnlyCookie } from "../transfer-cookies.ts";

export interface OrderAccess {
  readonly access: OrderViewerAccess;
  readonly order: OrderRecord;
  readonly parentToken: AccessTokenRecord;
  /** ISO instant when this viewer's access ends. */
  readonly expiresAt: string;
  readonly transferTokenId?: string;
}

function parseTokenRow(row: Row): AccessTokenRecord | null {
  if (
    typeof row.tokenHash !== "string" ||
    typeof row.purpose !== "string" ||
    typeof row.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(row.expiresAt))
  ) {
    return null;
  }
  return {
    $id: row.$id,
    tokenHash: row.tokenHash,
    pepperVersion: Number(row.pepperVersion),
    purpose: row.purpose as AccessTokenRecord["purpose"],
    ...(typeof row.orderId === "string" ? { orderId: row.orderId } : {}),
    ...(typeof row.reportId === "string" ? { reportId: row.reportId } : {}),
    ...(typeof row.customerId === "string" ? { customerId: row.customerId } : {}),
    maxUses: Number(row.maxUses),
    useCount: Number(row.useCount),
    expiresAt: row.expiresAt,
    ...(typeof row.revokedAt === "string" ? { revokedAt: row.revokedAt } : {}),
    ...(typeof row.revokedCode === "string" ? { revokedCode: row.revokedCode } : {}),
    ...(typeof row.lastUsedAt === "string" ? { lastUsedAt: row.lastUsedAt } : {}),
  };
}

function minIso(a: string, b: string): string {
  return Date.parse(a) <= Date.parse(b) ? a : b;
}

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
 * Rechecks the originating parent grant and order for a transfer reference or derived read-only
 * cookie. Removing or cancelling in the original browser immediately invalidates derived access.
 */
export async function checkParentToken(
  runtime: CheckoutRuntime,
  parentTokenId: string,
  orderId: string,
  store: RowStore = checkoutStore(runtime),
): Promise<{ readonly parentToken: AccessTokenRecord; readonly order: OrderRecord }> {
  const row = await store.get("access_tokens", parentTokenId);
  const parentToken = row ? parseTokenRow(row) : null;
  const nowMs = runtime.clock.nowMs();
  const valid =
    parentToken !== null &&
    parentToken.purpose === "guest_order" &&
    parentToken.orderId === orderId &&
    parentToken.revokedAt === undefined &&
    Date.parse(parentToken.expiresAt) > nowMs &&
    parentToken.useCount < parentToken.maxUses;
  if (!valid) throw new CheckoutError("order_unavailable");
  const order = await orderFor(runtime, parentToken, store);
  if (order.status === "cancelled") throw new CheckoutError("order_unavailable");
  return { parentToken, order };
}

/** Accepts the original owner cookie only. Used for cancel, forget, transfer and linking. */
export async function requireOwnerAccess(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
): Promise<OrderAccess> {
  const cookie = requireCookie(runtime, headers, ref);
  const parentToken = await tokensOf(runtime).check(tokenUse(runtime, cookie));
  const order = await orderFor(runtime, parentToken);
  return { access: "owner", order, parentToken, expiresAt: parentToken.expiresAt };
}

/**
 * Accepts either the owner cookie or a valid read-only second-device cookie. Only used by
 * status, report reading and PDF download. If an owner cookie is present, it is checked strictly
 * and never falls through to a read-only cookie.
 */
export async function requireOrderAccess(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
): Promise<OrderAccess> {
  const ownerCookie = readCheckoutCookie(runtime, headers, ref);
  if (ownerCookie) {
    const parentToken = await tokensOf(runtime).check(tokenUse(runtime, ownerCookie));
    const order = await orderFor(runtime, parentToken);
    return { access: "owner", order, parentToken, expiresAt: parentToken.expiresAt };
  }
  const roCookie = readReadOnlyCookie(runtime, headers, ref);
  const nowMs = runtime.clock.nowMs();
  if (!roCookie || Date.parse(roCookie.expiresAt) <= nowMs) {
    throw new CheckoutError("order_unavailable");
  }
  const store = checkoutStore(runtime);
  const { parentToken, order } = await checkParentToken(
    runtime,
    roCookie.parentTokenId,
    roCookie.orderId,
    store,
  );
  // Confirm the consumed transfer token row is still intact and unrevoked.
  const transferRow = await store.get("access_tokens", roCookie.transferTokenId);
  const transferToken = transferRow ? parseTokenRow(transferRow) : null;
  const transferValid =
    transferToken !== null &&
    transferToken.purpose === "guest_order" &&
    transferToken.orderId === roCookie.orderId &&
    transferToken.revokedAt === undefined &&
    transferToken.maxUses === 1 &&
    transferToken.useCount === 1;
  if (!transferValid) throw new CheckoutError("order_unavailable");
  return {
    access: "read_only",
    order,
    parentToken,
    expiresAt: minIso(roCookie.expiresAt, parentToken.expiresAt),
    transferTokenId: roCookie.transferTokenId,
  };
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

/**
 * The order this request can open with its own owner cookie, or null. Used by customer accounts.
 * Read-only second-device cookies are intentionally excluded from account linking.
 */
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
