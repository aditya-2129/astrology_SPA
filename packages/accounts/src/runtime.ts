/**
 * Accounts use the store, data keys, origin, address and clock of checkout, and add their own
 * secret. Checkout knows nothing about accounts.
 */
import type { CheckoutRuntime } from "@arthaveda/checkout";
import type { TownMatch } from "@arthaveda/checkout/contract";
import { codeFrom, RECOVERY_CODE_CHARS, deriveKey, keyedDigest } from "@arthaveda/core";
import { accessRowId, phoneLookup, scopedStore, type AccessKind } from "@arthaveda/database";

/** Consent evidence for one order and purpose, without unrelated tables or write rights. */
export interface OrderConsentRow {
  readonly subjectType: string;
  readonly subjectId: string;
  readonly purpose: string;
  readonly decision: string;
  readonly noticeVersion: string;
  readonly languageCode: string;
  readonly decidedAt: string;
}

export type OrderConsentPurpose = "profile_saving" | "data_processing";
export type OrderConsentReader = (
  orderId: string,
  purpose: OrderConsentPurpose,
) => Promise<readonly OrderConsentRow[]>;

/** From Meta. There is deliberately no sending token: we never send a message. */
export interface WhatsAppSettings {
  readonly appSecret: string;
  readonly verifyToken: string;
  readonly phoneNumberId: string;
  readonly accountId: string;
  /** The business number, digits only. */
  readonly number: string;
}

export interface AccountRuntime {
  readonly checkout: CheckoutRuntime;
  /** Keys for cookies, codes, access and limits are derived from this, each with its own label. */
  readonly secret: Buffer;
  readonly whatsapp: WhatsAppSettings;
  /**
   * Optional seams wired by the host / tests for self-profile reuse (Phase 15 section 3).
   * Each seam fails closed when omitted.
   */
  readonly readOrderConsents?: OrderConsentReader;
  readonly resolveTown?: (townId: string) => TownMatch | null;
  readonly reuseNoticeVersions?: readonly string[];
}

const SALT = "arthaveda-accounts";
export const accountKey = (runtime: AccountRuntime, label: string) =>
  deriveKey(runtime.secret, SALT, label);

const digest = (runtime: AccountRuntime, label: string, value: string) =>
  keyedDigest(accountKey(runtime, label), label, value);

export const codeDigest = (runtime: AccountRuntime, code: string) =>
  digest(runtime, "signin-code", code);
export const browserDigest = (runtime: AccountRuntime, secret: string) =>
  digest(runtime, "signin-browser", secret);
/** WhatsApp's own ID for a person. Kept only to notice that it changed. */
export const senderDigest = (runtime: AccountRuntime, userId: string) =>
  digest(runtime, "whatsapp-user", userId);
/** Addresses are stored only like this. */
export const limitTag = (runtime: AccountRuntime, address: string) =>
  digest(runtime, "limits", address).slice(0, 32);
export const phoneDigest = (runtime: AccountRuntime, phone: string) =>
  phoneLookup(runtime.checkout.keys, phone);

/** Where a session, browser or recovery code is stored, and the digest that must match there. */
export function accessPlace(runtime: AccountRuntime, kind: AccessKind, secret: string) {
  return {
    rowId: accessRowId(kind, digest(runtime, `${kind}-id`, secret)),
    secretHash: digest(runtime, `${kind}-secret`, secret),
  };
}

export const recoveryCodeFrom = (hex: string) =>
  codeFrom(Buffer.from(hex, "hex").subarray(0, RECOVERY_CODE_CHARS));

/**
 * What one sign-in creates follows from its browser secret. If the answer is lost, the same
 * browser gets the same session and recovery code again, instead of a second account.
 */
export function signinSecrets(secret: string) {
  const from = (label: string) =>
    deriveKey(Buffer.from(secret, "hex"), SALT, label).toString("hex");
  return {
    accountSeed: from("account"),
    session: from("session"),
    recoveryCode: recoveryCodeFrom(from("recovery")),
  };
}

export const signinStore = (runtime: AccountRuntime) =>
  scopedStore(runtime.checkout.store, "account_signin");
export const accountStore = (runtime: AccountRuntime) =>
  scopedStore(runtime.checkout.store, "account_service");
export const webhookStore = (runtime: AccountRuntime) =>
  scopedStore(runtime.checkout.store, "whatsapp_webhook");

export const nowMs = (runtime: AccountRuntime) => runtime.checkout.clock.nowMs();
export const nowIso = (runtime: AccountRuntime) => runtime.checkout.clock.nowIso();

export function logCode(runtime: AccountRuntime, code: string, requestId: string): void {
  runtime.checkout.logger.write({
    time: nowIso(runtime),
    level: "error",
    event: "accounts",
    code,
    requestId,
  });
}
