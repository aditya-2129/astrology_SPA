/**
 * Sealed cookies. They hold the identity session secret and times, never a role.
 * See docs/phase-04/implementation-plan.md section 2.
 */
import {
  SESSION_LIMITS,
  cookieHeader,
  deriveKey as deriveKeyFor,
  openText,
  readCookie,
  sealText,
} from "@arthaveda/core";
import type { AdminMode, AdminRuntime } from "./runtime.ts";

export const deriveKey = (secret: Buffer, label: string) =>
  deriveKeyFor(secret, "arthaveda-admin", label);

export function cookieNames(mode: AdminMode) {
  return mode === "simulated"
    ? { session: "av_admin_sim", device: "av_admin_device_sim" }
    : { session: "__Host-av_admin", device: "__Host-av_admin_device" };
}

/** The cookie name is authenticated too, so one cookie cannot stand in for the other. */
export function seal(secret: Buffer, name: string, payload: object): string {
  return sealText(deriveKey(secret, "cookie"), name, JSON.stringify(payload));
}

export function open(secret: Buffer, name: string, value: string): Record<string, unknown> | null {
  const text = openText(deriveKey(secret, "cookie"), name, value);
  if (text === null) return null;
  try {
    const payload = JSON.parse(text) as Record<string, unknown>;
    return payload && payload.v === 1 ? payload : null;
  } catch {
    return null;
  }
}

export { readCookie };

export const serializeCookie = (name: string, value: string, maxAgeSeconds: number) =>
  cookieHeader(name, value, maxAgeSeconds, "Strict");

export interface SessionCookie {
  readonly secret: string;
  readonly sessionId: string;
  readonly userId: string;
  /** Keyed tag of the address typed at sign-in, to match the device cookie. */
  readonly tag: string;
  /** Milliseconds. `issuedAt` starts the pre-MFA and absolute limits and never moves. */
  readonly issuedAt: number;
  readonly seenAt: number;
  /** `password` means MFA is not complete. It can only reduce access. */
  readonly via: "password" | "totp" | "recovery";
  /** The person's session number at sign-in. Every request compares it with the current one. */
  readonly epoch: number;
}

export function sessionExpiry(cookie: SessionCookie) {
  return {
    absolute: cookie.issuedAt + SESSION_LIMITS.absoluteSeconds * 1000,
    idle: cookie.seenAt + SESSION_LIMITS.idleSeconds * 1000,
    preMfa:
      cookie.via === "password"
        ? cookie.issuedAt + SESSION_LIMITS.preMfaSeconds * 1000
        : Number.POSITIVE_INFINITY,
  };
}

/** `expired` still carries the secret, so the identity session can be deleted. */
export function readSessionCookie(
  runtime: AdminRuntime,
  headers: Headers,
): { cookie: SessionCookie; expired: boolean } | null {
  const name = cookieNames(runtime.mode).session;
  const value = readCookie(headers, name);
  const raw = value ? open(runtime.secret, name, value) : null;
  if (!raw) return null;
  if (!Number.isSafeInteger(raw.epoch)) return null;
  const cookie = raw as unknown as SessionCookie;
  const now = runtime.clock.nowMs();
  const expiry = sessionExpiry(cookie);
  return { cookie, expired: now >= Math.min(expiry.absolute, expiry.idle, expiry.preMfa) };
}

export function sessionCookieHeader(runtime: AdminRuntime, cookie: SessionCookie): string {
  const name = cookieNames(runtime.mode).session;
  const left = Math.ceil((sessionExpiry(cookie).absolute - runtime.clock.nowMs()) / 1000);
  return serializeCookie(name, seal(runtime.secret, name, { v: 1, ...cookie }), Math.max(left, 0));
}

export interface DeviceCookie {
  readonly accountTag: string;
  readonly deviceId: string;
  readonly issuedAt: number;
}

/** Grants no access. It only selects a separate attempt counter. */
export function readDeviceCookie(runtime: AdminRuntime, headers: Headers): DeviceCookie | null {
  const name = cookieNames(runtime.mode).device;
  const value = readCookie(headers, name);
  const raw = value ? open(runtime.secret, name, value) : null;
  if (!raw) return null;
  const device = raw as unknown as DeviceCookie;
  const age = runtime.clock.nowMs() - device.issuedAt;
  return age < SESSION_LIMITS.deviceCookieSeconds * 1000 ? device : null;
}

export function deviceCookieHeader(runtime: AdminRuntime, device: DeviceCookie): string {
  const name = cookieNames(runtime.mode).device;
  return serializeCookie(
    name,
    seal(runtime.secret, name, { v: 1, ...device }),
    SESSION_LIMITS.deviceCookieSeconds,
  );
}
