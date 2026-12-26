/**
 * One sealed cookie for each checkout. It is made before the order, so a lost answer never loses
 * access. The cookie name holds a random reference that opens nothing by itself.
 */
import {
  CHECKOUT_SECONDS,
  GUEST_ACCESS_SECONDS,
  cookieHeader,
  openText,
  readCookie,
  sealText,
  type PageLanguage,
} from "@arthaveda/core";
import { REF, SHA256_HEX } from "./input.ts";
import { guestKey, type CheckoutMode, type CheckoutRuntime } from "./runtime.ts";

export interface CheckoutCookie {
  readonly ref: string;
  /** 256 random bits. */
  readonly secret: string;
  readonly productId: string;
  readonly startedAt: number;
  /** 1: legacy cookie from before offer binding. 2: bound to a reviewed offer and notice. */
  readonly basic?: boolean;
  readonly version?: 1 | 2;
  readonly language?: string;
  readonly noticeLanguage?: PageLanguage;
  readonly noticeVersion?: string;
  readonly offer?: string;
}

const LANGUAGE = /^[A-Za-z0-9-]{2,12}$/;
const NOTICE_VERSION = /^[a-z0-9.-]{1,64}$/;

const prefix = (mode: CheckoutMode) =>
  mode === "simulated" ? "av_order_sim_" : "__Host-av_order_";
export const cookieName = (mode: CheckoutMode, ref: string) => `${prefix(mode)}${ref}`;

export function checkoutCookieHeader(runtime: CheckoutRuntime, cookie: CheckoutCookie): string {
  const { ref, version, ...payload } = cookie;
  const name = cookieName(runtime.mode, ref);
  const v = version === 2 || payload.offer !== undefined ? 2 : 1;
  const value = sealText(guestKey(runtime, "cookie"), name, JSON.stringify({ v, ...payload }));
  return cookieHeader(name, value, CHECKOUT_SECONDS + GUEST_ACCESS_SECONDS, "Lax");
}

export const clearCookieHeader = (runtime: CheckoutRuntime, ref: string) =>
  cookieHeader(cookieName(runtime.mode, ref), "", 0, "Lax");

function open(runtime: CheckoutRuntime, ref: string, value: string): CheckoutCookie | null {
  // The name is authenticated, so a cookie copied to another reference does not open.
  const text = openText(guestKey(runtime, "cookie"), cookieName(runtime.mode, ref), value);
  if (text === null) return null;
  try {
    const payload = JSON.parse(text) as Partial<CheckoutCookie> & { v?: unknown };
    const baseOk =
      /^[0-9a-f]{64}$/.test(payload.secret ?? "") &&
      typeof payload.productId === "string" &&
      Number.isSafeInteger(payload.startedAt);
    if (!baseOk) return null;
    if (payload.v === 1) {
      return {
        ref,
        secret: payload.secret!,
        productId: payload.productId!,
        startedAt: payload.startedAt!,
        version: 1,
      };
    }
    if (payload.v === 2) {
      const boundOk =
        typeof payload.language === "string" &&
        LANGUAGE.test(payload.language) &&
        (payload.noticeLanguage === "en" || payload.noticeLanguage === "hi") &&
        typeof payload.noticeVersion === "string" &&
        NOTICE_VERSION.test(payload.noticeVersion) &&
        typeof payload.offer === "string" &&
        SHA256_HEX.test(payload.offer);
      if (!boundOk) return null;
      return {
        ref,
        secret: payload.secret!,
        productId: payload.productId!,
        startedAt: payload.startedAt!,
        version: 2,
        basic: payload.basic === true,
        language: payload.language!,
        noticeLanguage: payload.noticeLanguage!,
        noticeVersion: payload.noticeVersion!,
        offer: payload.offer!,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function readCheckoutCookie(
  runtime: CheckoutRuntime,
  headers: Headers,
  ref: string,
): CheckoutCookie | null {
  const value = REF.test(ref) ? readCookie(headers, cookieName(runtime.mode, ref)) : null;
  return value ? open(runtime, ref, value) : null;
}

/** Every checkout cookie this browser sent. `cookie` is null when it cannot be opened. */
export function listCheckoutCookies(runtime: CheckoutRuntime, headers: Headers) {
  const start = prefix(runtime.mode);
  const refs = new Set<string>();
  for (const part of (headers.get("cookie") ?? "").split(";")) {
    const name = part.slice(0, Math.max(part.indexOf("="), 0)).trim();
    if (name.startsWith(start) && REF.test(name.slice(start.length))) {
      refs.add(name.slice(start.length));
    }
  }
  return [...refs].map((ref) => ({ ref, cookie: readCheckoutCookie(runtime, headers, ref) }));
}
