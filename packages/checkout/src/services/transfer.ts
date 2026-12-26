/**
 * One-use second-device transfer (Phase 15 section 6).
 *
 * - Owner confirms and receives a random 256-bit secret paired with a sealed envelope binding
 *   the parent token ID and order ID.
 * - Stored in `access_tokens` with purpose `"guest_order"` and a distinct HKDF pepper label.
 * - Expires in 10 minutes or earlier with the parent grant.
 * - Atomically consumed once (`maxUses: 1`), issuing a separately sealed read-only cookie valid
 *   for up to 24 hours, capped by the parent grant's expiry.
 * - Parent removal or cancellation immediately invalidates unused references and derived cookies.
 */
import {
  personalEndDate,
  networkOf,
  addSecondsIso,
  hmacDigest,
  isAppError,
  isPlainObject,
  isStoreError,
  rowIdFrom,
} from "@arthaveda/core";
import {
  attemptCounter,
  takeAttempts,
  createTokensRepository,
  scopedStore,
  type AccessTokenRecord,
  type RowStore,
} from "@arthaveda/database";
import { CheckoutError } from "../errors.ts";
import { limitTag, type CheckoutRuntime } from "../runtime.ts";
import {
  READ_ONLY_ACCESS_SECONDS,
  TRANSFER_TTL_SECONDS,
  type TransferClearResult,
  type TransferIssueResult,
  type TransferRedeemResult,
} from "../transfer-contract.ts";
import {
  clearReadOnlyCookieHeader,
  openTransferReference,
  readOnlyCookieHeader,
  readReadOnlyCookie,
  sealTransferReference,
  transferTokenPepper,
} from "../transfer-cookies.ts";
import { checkParentToken, requireOwnerAccess } from "./access.ts";

export const GUEST_TRANSFER_IDENTITY = "guest_transfer" as const;

export const transferStore = (runtime: CheckoutRuntime): RowStore =>
  scopedStore(runtime.store, GUEST_TRANSFER_IDENTITY);

const transferTokens = (runtime: CheckoutRuntime, store: RowStore) =>
  createTokensRepository({ store, clock: runtime.clock, idSource: runtime.ids });

/** Validates the body of `POST checkout/transfer/redeem`. Never echoes what was pasted. */
export function parseTransferRedeem(body: unknown): string {
  if (!isPlainObject(body)) throw new CheckoutError("invalid_request");
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== "reference" || typeof body.reference !== "string") {
    throw new CheckoutError("invalid_request");
  }
  const reference = body.reference.trim();
  if (reference.length === 0 || reference.length > 600) {
    throw new CheckoutError("invalid_request");
  }
  return reference;
}

async function countTransfer(
  runtime: CheckoutRuntime,
  store: RowStore,
  action: "issue" | "redeem",
  subject: string,
) {
  const counter = attemptCounter({
    prefix: "transfer",
    metric: "transfer_attempts",
    name: action,
    subject: limitTag(runtime, subject),
    limit: { max: action === "issue" ? 5 : 30, windowSeconds: 3600 },
    nowMs: runtime.clock.nowMs(),
  });
  const result = await takeAttempts(store, [counter], () => runtime.clock.nowMs());
  if (!result.ok) throw new CheckoutError("busy", { retryAfter: result.retryAfter });
}

function minIso(a: string, b: string): string {
  return Date.parse(a) <= Date.parse(b) ? a : b;
}

function ttlUntil(expiresAt: string, nowMs: number, maxSeconds: number): number {
  const remaining = Math.floor((Date.parse(expiresAt) - nowMs) / 1000);
  return Math.min(maxSeconds, Math.max(0, remaining));
}

/**
 * Issues a one-use private reference for the currently open owner order. Caller must have already
 * confirmed the warning (`{ confirm: true }`).
 */
export async function issueTransfer(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
  options: { readonly store?: RowStore } = {},
): Promise<TransferIssueResult> {
  const { order, parentToken } = await requireOwnerAccess(runtime, headers, ref);
  if (order.status === "cancelled") throw new CheckoutError("order_unavailable");

  const nowMs = runtime.clock.nowMs();
  if (order.closedAt && nowMs >= Date.parse(personalEndDate(order.closedAt, order.placedAt)))
    throw new CheckoutError("order_unavailable");
  const nowIso = runtime.clock.nowIso();
  const ttlSeconds = ttlUntil(parentToken.expiresAt, nowMs, TRANSFER_TTL_SECONDS);
  if (ttlSeconds < 1) throw new CheckoutError("order_unavailable");

  const expiresAt = minIso(addSecondsIso(nowIso, TRANSFER_TTL_SECONDS), parentToken.expiresAt);
  const store = options.store ?? transferStore(runtime);
  await countTransfer(runtime, store, "issue", order.$id);
  const rawSecret = runtime.ids.randomHex(32); // 256 random bits
  const tokenHash = hmacDigest(transferTokenPepper(runtime), rawSecret);
  const tokenId = rowIdFrom("tok_", `tr:${tokenHash}`);

  await store.commit([
    {
      kind: "create",
      table: "access_tokens",
      rowId: tokenId,
      data: {
        tokenHash,
        pepperVersion: 1,
        purpose: "guest_order",
        orderId: order.$id,
        maxUses: 1,
        useCount: 0,
        expiresAt,
      },
    },
  ]);

  const reference = sealTransferReference(runtime, rawSecret, {
    parentTokenId: parentToken.$id,
    orderId: order.$id,
    tokenId,
    expiresAt,
  });
  return { reference, expiresAt };
}

/**
 * Atomically consumes a one-use private reference and issues a separately sealed read-only cookie
 * for up to 24 hours, capped by the parent grant's expiry. Any failure returns `order_unavailable`.
 */
export async function redeemTransfer(
  runtime: CheckoutRuntime,
  reference: string,
  setCookie: (header: string) => void,
  options: { readonly store?: RowStore } = {},
): Promise<TransferRedeemResult> {
  const opened = openTransferReference(runtime, reference);
  if (!opened) throw new CheckoutError("order_unavailable");

  const { rawSecret, envelope } = opened;
  const nowMs = runtime.clock.nowMs();
  if (Date.parse(envelope.expiresAt) <= nowMs) throw new CheckoutError("order_unavailable");

  const store = options.store ?? transferStore(runtime);
  // Recheck parent token and order BEFORE consuming the one-use exchange token.
  await checkParentToken(runtime, envelope.parentTokenId, envelope.orderId, store);
  await countTransfer(runtime, store, "redeem", networkOf(runtime.clientAddress));

  let consumed: AccessTokenRecord;
  try {
    consumed = await transferTokens(runtime, store).consume({
      rawToken: rawSecret,
      expectedPurpose: "guest_order",
      orderId: envelope.orderId,
      pepper: transferTokenPepper(runtime),
    });
  } catch (error) {
    if (isStoreError(error) && (error.code === "limit" || error.code === "conflict")) {
      throw new CheckoutError("order_unavailable");
    }
    if (isAppError(error) && error.code.startsWith("token_")) {
      throw new CheckoutError("order_unavailable");
    }
    throw error;
  }

  // Verify the consumed token matches the exact sealed envelope and is strictly one-use.
  if (
    consumed.$id !== envelope.tokenId ||
    consumed.orderId !== envelope.orderId ||
    consumed.maxUses !== 1
  ) {
    throw new CheckoutError("order_unavailable");
  }
  // Recheck parent token after consume so a concurrent forget/cancel never emits a live cookie.
  const latest = await checkParentToken(runtime, envelope.parentTokenId, envelope.orderId, store);

  const nowIso = runtime.clock.nowIso();
  const expiresAt = minIso(
    addSecondsIso(nowIso, READ_ONLY_ACCESS_SECONDS),
    latest.parentToken.expiresAt,
  );
  if (Date.parse(expiresAt) <= nowMs) throw new CheckoutError("order_unavailable");

  const newRef = runtime.ids.randomHex(16);
  setCookie(
    readOnlyCookieHeader(
      runtime,
      {
        ref: newRef,
        orderId: envelope.orderId,
        parentTokenId: latest.parentToken.$id,
        transferTokenId: consumed.$id,
        expiresAt,
      },
      nowMs,
    ),
  );
  return { ref: newRef, expiresAt };
}

/**
 * Clears the read-only cookie on this second device only. Never accepts an owner cookie and never
 * revokes the parent grant or affects the original browser.
 */
export async function clearDevice(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
  setCookie: (header: string) => void,
): Promise<TransferClearResult> {
  const cookie = readReadOnlyCookie(runtime, headers, ref);
  if (!cookie) throw new CheckoutError("order_unavailable");
  await transferTokens(runtime, transferStore(runtime)).revoke({
    tokenId: cookie.transferTokenId,
    revokedCode: "device_cleared",
  });
  setCookie(clearReadOnlyCookieHeader(runtime, ref));
  return {};
}
