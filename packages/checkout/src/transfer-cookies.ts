/**
 * Independent key labels, sealed envelope format and read-only cookie helpers for second-device
 * transfer (Phase 15 section 6). Completely separate from owner cookies and owner token peppers so
 * neither credential can ever be accepted where the other is expected.
 */
import { cookieHeader, hmacDigest, openText, readCookie, sealText } from "@arthaveda/core";
import { REF } from "./input.ts";
import { guestKey, type CheckoutMode, type CheckoutRuntime } from "./runtime.ts";
import { READ_ONLY_ACCESS_SECONDS } from "./transfer-contract.ts";

const READ_ONLY_PREFIX = (mode: CheckoutMode) =>
  mode === "simulated" ? "av_order_ro_sim_" : "__Host-av_order_ro_";

export const readOnlyCookieName = (mode: CheckoutMode, ref: string) =>
  `${READ_ONLY_PREFIX(mode)}${ref}`;

/** Distinct HKDF labels — independent of `"cookie"` and `"token-pepper"` in runtime.ts. */
export const transferTokenPepper = (runtime: CheckoutRuntime) =>
  guestKey(runtime, "transfer-token-pepper").toString("hex");

const transferEnvelopeKey = (runtime: CheckoutRuntime) => guestKey(runtime, "transfer-envelope");

const readOnlyCookieKey = (runtime: CheckoutRuntime) => guestKey(runtime, "read-only-cookie");

export interface TransferEnvelope {
  readonly parentTokenId: string;
  readonly orderId: string;
  readonly tokenId: string;
  readonly expiresAt: string;
}

const ROW_ID = /^[a-z]{3}_[0-9a-f]{32}$/;
const HEX_64 = /^[0-9a-f]{64}$/;
const ENVELOPE_PART = /^[A-Za-z0-9_-]{40,512}$/;

/**
 * Splits a pasted reference into its 256-bit secret and sealed envelope without trusting either.
 * Returns null for any malformed input.
 */
export function splitTransferReference(
  reference: string,
): { readonly rawSecret: string; readonly envelope: string } | null {
  const parts = reference.split(".");
  if (parts.length !== 2) return null;
  const [rawSecret, envelope] = parts as [string, string];
  if (!HEX_64.test(rawSecret) || !ENVELOPE_PART.test(envelope)) return null;
  return { rawSecret, envelope };
}

/**
 * Builds the one-use reference shown once to the owner. The envelope binds the parent token ID,
 * order ID, exchange token ID and expiry using AES-256-GCM with AAD bound to the token hash.
 */
export function sealTransferReference(
  runtime: CheckoutRuntime,
  rawSecret: string,
  payload: TransferEnvelope,
): string {
  const tokenHash = hmacDigest(transferTokenPepper(runtime), rawSecret);
  const sealed = sealText(
    transferEnvelopeKey(runtime),
    `transfer:${tokenHash}`,
    JSON.stringify({ v: 1, ...payload }),
  );
  return `${rawSecret}.${sealed}`;
}

/**
 * Verifies the sealed envelope against the secret's keyed hash. Returns null if tampered, spliced
 * onto a different secret, sealed with another key or malformed.
 */
export function openTransferReference(
  runtime: CheckoutRuntime,
  reference: string,
): { readonly rawSecret: string; readonly envelope: TransferEnvelope } | null {
  const parts = splitTransferReference(reference);
  if (!parts) return null;
  const tokenHash = hmacDigest(transferTokenPepper(runtime), parts.rawSecret);
  const text = openText(transferEnvelopeKey(runtime), `transfer:${tokenHash}`, parts.envelope);
  if (text === null) return null;
  try {
    const parsed = JSON.parse(text) as Partial<TransferEnvelope> & { v?: unknown };
    const ok =
      parsed.v === 1 &&
      typeof parsed.parentTokenId === "string" &&
      ROW_ID.test(parsed.parentTokenId) &&
      typeof parsed.orderId === "string" &&
      ROW_ID.test(parsed.orderId) &&
      typeof parsed.tokenId === "string" &&
      ROW_ID.test(parsed.tokenId) &&
      typeof parsed.expiresAt === "string" &&
      Number.isFinite(Date.parse(parsed.expiresAt));
    if (!ok) return null;
    return {
      rawSecret: parts.rawSecret,
      envelope: {
        parentTokenId: parsed.parentTokenId!,
        orderId: parsed.orderId!,
        tokenId: parsed.tokenId!,
        expiresAt: parsed.expiresAt!,
      },
    };
  } catch {
    return null;
  }
}

export interface ReadOnlyCookie {
  readonly ref: string;
  readonly orderId: string;
  readonly parentTokenId: string;
  readonly transferTokenId: string;
  readonly expiresAt: string;
}

export function readOnlyCookieHeader(
  runtime: CheckoutRuntime,
  cookie: ReadOnlyCookie,
  nowMs: number,
): string {
  const { ref, ...payload } = cookie;
  const name = readOnlyCookieName(runtime.mode, ref);
  const remaining = Math.floor((Date.parse(cookie.expiresAt) - nowMs) / 1000);
  const maxAge = Math.min(READ_ONLY_ACCESS_SECONDS, Math.max(1, remaining));
  const value = sealText(readOnlyCookieKey(runtime), name, JSON.stringify({ v: 1, ...payload }));
  return cookieHeader(name, value, maxAge, "Lax");
}

export const clearReadOnlyCookieHeader = (runtime: CheckoutRuntime, ref: string) =>
  cookieHeader(readOnlyCookieName(runtime.mode, ref), "", 0, "Lax");

/**
 * Opens a read-only second-device cookie. Fails closed for any owner cookie, reference mismatch,
 * tampering or expiry.
 */
export function readReadOnlyCookie(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
): ReadOnlyCookie | null {
  const name = readOnlyCookieName(runtime.mode, ref);
  const raw = REF.test(ref) ? readCookie(headers, name) : null;
  if (!raw) return null;
  // Cookie name is authenticated as AAD, so copying to another reference fails decryption.
  const text = openText(readOnlyCookieKey(runtime), name, raw);
  if (text === null) return null;
  try {
    const payload = JSON.parse(text) as Partial<ReadOnlyCookie> & { v?: unknown };
    const ok =
      payload.v === 1 &&
      typeof payload.orderId === "string" &&
      ROW_ID.test(payload.orderId) &&
      typeof payload.parentTokenId === "string" &&
      ROW_ID.test(payload.parentTokenId) &&
      typeof payload.transferTokenId === "string" &&
      ROW_ID.test(payload.transferTokenId) &&
      typeof payload.expiresAt === "string" &&
      Number.isFinite(Date.parse(payload.expiresAt));
    if (!ok) return null;
    return {
      ref,
      orderId: payload.orderId!,
      parentTokenId: payload.parentTokenId!,
      transferTokenId: payload.transferTokenId!,
      expiresAt: payload.expiresAt!,
    };
  } catch {
    return null;
  }
}
