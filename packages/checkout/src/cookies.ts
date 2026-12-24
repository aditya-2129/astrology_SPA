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
} from "@arthaveda/core";
import { REF } from "./input.ts";
import { guestKey, type CheckoutMode, type CheckoutRuntime } from "./runtime.ts";

export interface CheckoutCookie {
  readonly ref: string;
  /** 256 random bits. */
  readonly secret: string;
  readonly productId: string;
  readonly startedAt: number;
}

const prefix = (mode: CheckoutMode) =>
  mode === "simulated" ? "av_order_sim_" : "__Host-av_order_";
export const cookieName = (mode: CheckoutMode, ref: string) => `${prefix(mode)}${ref}`;

export function checkoutCookieHeader(runtime: CheckoutRuntime, cookie: CheckoutCookie): string {
  const { ref, ...payload } = cookie;
  const name = cookieName(runtime.mode, ref);
  const value = sealText(guestKey(runtime, "cookie"), name, JSON.stringify({ v: 1, ...payload }));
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
    const ok =
      payload.v === 1 &&
      /^[0-9a-f]{64}$/.test(payload.secret ?? "") &&
      typeof payload.productId === "string" &&
      Number.isSafeInteger(payload.startedAt);
    return ok ? { ...(payload as CheckoutCookie), ref } : null;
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
