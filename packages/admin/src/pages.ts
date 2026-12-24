/** The same guard for server-rendered pages. A page cannot set cookies. */
import type { Capability } from "@arthaveda/core";
import { resolveAdminRuntime } from "./environment.ts";
import { AdminError, toAdminError } from "./errors.ts";
import { requireAdmin, requireCookie, requireMember, type AdminActor } from "./guard.ts";
import type { AdminRuntime } from "./runtime.ts";

export type PageAccess =
  | {
      readonly status: "ok";
      readonly actor: Omit<AdminActor, "cookie" | "sessionId" | "capabilities"> & {
        readonly capabilities: readonly Capability[];
      };
      readonly simulated: boolean;
    }
  | { readonly status: "signin" | "mfa" | "denied" | "unavailable"; readonly simulated: boolean };

export async function authorizePage(
  headers: Headers,
  capability: Capability,
  options: { readonly runtime?: AdminRuntime | null } = {},
): Promise<PageAccess> {
  const runtime =
    options.runtime !== undefined
      ? options.runtime
      : await resolveAdminRuntime(process.env, headers);
  if (!runtime) return { status: "unavailable", simulated: false };
  const simulated = runtime.mode === "simulated";
  try {
    const requestId = `req_${runtime.ids.randomHex(16)}`;
    const actor = await requireAdmin({ runtime, method: "GET", headers, requestId }, capability);
    const { userId, roles, freshUntil, via, displayName } = actor;
    return {
      status: "ok",
      actor: {
        userId,
        roles,
        freshUntil,
        via,
        displayName,
        capabilities: [...actor.capabilities],
      },
      simulated,
    };
  } catch (error) {
    const code = error instanceof AdminError ? error.code : "unavailable";
    if (code === "session_required") return { status: "signin", simulated };
    if (code === "mfa_required") return { status: "mfa", simulated };
    if (code === "forbidden") return { status: "denied", simulated };
    return { status: "unavailable", simulated };
  }
}

/**
 * Where someone is between the password and the second step, so the sign-in pages can send them
 * to the right one. It grants nothing: each API route checks for itself.
 */
export type AuthStep = "unavailable" | "none" | "enrol" | "verify" | "complete";

export async function authStep(
  headers: Headers,
  options: { readonly runtime?: AdminRuntime | null } = {},
): Promise<{ step: AuthStep; simulated: boolean }> {
  const runtime =
    options.runtime !== undefined
      ? options.runtime
      : await resolveAdminRuntime(process.env, headers);
  if (!runtime) return { step: "unavailable", simulated: false };
  const simulated = runtime.mode === "simulated";
  try {
    const requestId = `req_${runtime.ids.randomHex(16)}`;
    const request = { runtime, method: "GET", headers, requestId };
    const cookie = await requireCookie(request);
    if (cookie.via !== "password") return { step: "complete", simulated };
    await requireMember(request, cookie);
    const factors = await runtime.identity.forSession(cookie.secret).factors();
    return { step: factors.totp ? "verify" : "enrol", simulated };
  } catch (error) {
    const code = toAdminError(error).code;
    return { step: code === "session_required" ? "none" : "unavailable", simulated };
  }
}

/** Whether to show the sign-in screen at all, and the "Simulated sign-in" label. */
export async function adminStatus(headers: Headers) {
  const runtime = await resolveAdminRuntime(process.env, headers);
  return { available: runtime !== null, simulated: runtime?.mode === "simulated" };
}
