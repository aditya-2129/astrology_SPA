/** Three sealed cookies: an open sign-in, the session, and a remembered browser. */
import {
  BROWSER_SECONDS,
  CHALLENGE_SECONDS,
  SESSION_SECONDS,
  cookieHeader,
  openText,
  readCookie,
  sealText,
} from "@arthaveda/core";
import type { SignInPurpose } from "./contract.ts";
import { accountKey, type AccountRuntime } from "./runtime.ts";

const SECONDS = {
  // Time to send, then time to press Continue.
  signin: 2 * CHALLENGE_SECONDS,
  account: SESSION_SECONDS,
  browser: BROWSER_SECONDS,
} as const;
type CookieKind = keyof typeof SECONDS;

export interface SigninCookie {
  /** 256 random bits. */
  readonly secret: string;
  readonly code: string;
  /** Not saved on the server until an account needs it. */
  readonly phone: string;
  readonly purpose: SignInPurpose;
  /** For a number change: the recovery code row that was checked at the start. */
  readonly recoveryId?: string;
}

const cookieName = (runtime: AccountRuntime, kind: CookieKind) =>
  runtime.checkout.mode === "simulated" ? `av_${kind}_sim` : `__Host-av_${kind}`;

function write(runtime: AccountRuntime, kind: CookieKind, payload: object): string {
  const name = cookieName(runtime, kind);
  const value = sealText(accountKey(runtime, "cookie"), name, JSON.stringify({ v: 1, ...payload }));
  return cookieHeader(name, value, SECONDS[kind], "Lax");
}

function read(runtime: AccountRuntime, headers: Headers, kind: CookieKind) {
  const name = cookieName(runtime, kind);
  const value = readCookie(headers, name);
  // The name is authenticated, so one kind of cookie never opens as another.
  const text = value ? openText(accountKey(runtime, "cookie"), name, value) : null;
  if (text === null) return null;
  try {
    const payload = JSON.parse(text) as Record<string, unknown>;
    const ok = payload.v === 1 && /^[0-9a-f]{64}$/.test(String(payload.secret));
    return ok ? payload : null;
  } catch {
    return null;
  }
}

export const signinCookie = (runtime: AccountRuntime, cookie: SigninCookie) =>
  write(runtime, "signin", cookie);
export const readSignin = (runtime: AccountRuntime, headers: Headers) =>
  read(runtime, headers, "signin") as unknown as SigninCookie | null;

export const secretCookie = (
  runtime: AccountRuntime,
  kind: "account" | "browser",
  secret: string,
) => write(runtime, kind, { secret });
export const readSecret = (
  runtime: AccountRuntime,
  headers: Headers,
  kind: "account" | "browser",
): string | null => (read(runtime, headers, kind)?.secret as string | undefined) ?? null;

export const clearCookie = (runtime: AccountRuntime, kind: CookieKind) =>
  cookieHeader(cookieName(runtime, kind), "", 0, "Lax");
