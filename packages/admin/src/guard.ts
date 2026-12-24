/**
 * The one guard for every protected page and endpoint. Nothing is remembered between requests,
 * and anything unexpected refuses. See docs/phase-04/implementation-plan.md section 3.
 */
import {
  ADMIN_TEAM_ID,
  IdentityError,
  SESSION_LIMITS,
  capabilitiesFor,
  isAdminRole,
  rowIdFrom,
  type AdminMembership,
  type AdminRole,
  type Capability,
  type IdentitySession,
  type IdentityUser,
} from "@arthaveda/core";
import type { AdminMemberState } from "@arthaveda/database";
import { readSessionCookie, type SessionCookie } from "./cookies.ts";
import { AdminError, markAudited } from "./errors.ts";
import { assertSameOrigin } from "./origin.ts";
import { auditOf, logCode, membersOf, type AdminRuntime } from "./runtime.ts";

export interface AdminRequest {
  readonly runtime: AdminRuntime;
  readonly method: string;
  readonly headers: Headers;
  readonly requestId: string;
}

export interface AdminActor {
  readonly userId: string;
  readonly roles: readonly AdminRole[];
  readonly capabilities: ReadonlySet<Capability>;
  readonly sessionId: string;
  readonly freshUntil: string | null;
  readonly via: "totp" | "recovery";
  readonly displayName: string;
  /** For the services. Never put in a response. */
  readonly cookie: SessionCookie;
}

export interface FreshOptions {
  /** `recovery_allowed` also accepts a challenge passed with a recovery code. */
  readonly fresh?: boolean | "recovery_allowed";
}

/**
 * Complete means a password and then the authenticator app or a recovery code, on this very
 * session, and nothing else. The identity service also offers codes by email and phone. They never
 * count, not even next to an accepted factor.
 */
export function hasCompletedMfa(
  session: IdentitySession,
  user: IdentityUser,
  via: "totp" | "recovery",
): boolean {
  if (user.mfa !== true || session.mfaUpdatedAt === null) return false;
  const passed = Date.parse(session.mfaUpdatedAt);
  const created = Date.parse(session.createdAt);
  const factors = new Set(session.factors.map((factor) => factor.toLowerCase()));
  const accepted = new Set(["password", "totp", "recoverycode"]);
  // Anything unreadable compares as false.
  return (
    passed >= created &&
    factors.has("password") &&
    factors.has(via === "totp" ? "totp" : "recoverycode") &&
    [...factors].every((factor) => accepted.has(factor))
  );
}

export function freshUntilOf(session: IdentitySession): string | null {
  const passed = Date.parse(session.mfaUpdatedAt ?? "");
  if (Number.isNaN(passed)) return null;
  return new Date(passed + SESSION_LIMITS.freshSeconds * 1000).toISOString();
}

export function assertFresh(
  runtime: AdminRuntime,
  actor: AdminActor,
  mode: NonNullable<FreshOptions["fresh"]>,
): void {
  if (mode === false) return;
  const stale = actor.freshUntil === null || runtime.clock.nowMs() >= Date.parse(actor.freshUntil);
  if (stale || (actor.via === "recovery" && mode !== "recovery_allowed")) {
    throw new AdminError("fresh_auth_required");
  }
}

export async function endSession(runtime: AdminRuntime, secret: string): Promise<void> {
  await runtime.identity
    .forSession(secret)
    .signOut("current")
    .catch(() => undefined);
}

/** Checks 3: the cookie opens and is within its limits. */
export async function requireCookie(request: AdminRequest): Promise<SessionCookie> {
  const found = readSessionCookie(request.runtime, request.headers);
  if (!found) throw new AdminError("session_required");
  if (found.expired) {
    await endSession(request.runtime, found.cookie.secret);
    throw new AdminError("session_required");
  }
  return found.cookie;
}

/** Exactly one confirmed membership of the admin team for this user. */
export function memberFrom(
  memberships: readonly AdminMembership[],
  userId: string,
): AdminMembership | null {
  const [only, ...others] = memberships;
  if (!only || others.length > 0) return null;
  const exact = only.teamId === ADMIN_TEAM_ID && only.userId === userId && only.confirmed === true;
  return exact ? only : null;
}

export interface KnownMember {
  readonly member: AdminMembership;
  readonly state: AdminMemberState;
}

/** A live membership that this app also recorded. One without the other gives nothing. */
export function knownMember(
  memberships: readonly AdminMembership[],
  state: AdminMemberState | null,
  userId: string,
): KnownMember | null {
  const member = memberFrom(memberships, userId);
  return member && state && state.roles.length > 0 ? { member, state } : null;
}

/** Refuses anyone who is not a known member, and any session ended since it was started. */
async function requireKnown(
  runtime: AdminRuntime,
  cookie: SessionCookie,
  memberships: readonly AdminMembership[],
  state: AdminMemberState | null,
): Promise<KnownMember> {
  const known = knownMember(memberships, state, cookie.userId);
  if (!known || known.state.sessionEpoch !== cookie.epoch) {
    await endSession(runtime, cookie.secret);
    throw new AdminError("session_required");
  }
  return known;
}

export async function requireMember(
  request: AdminRequest,
  cookie: SessionCookie,
): Promise<KnownMember> {
  const { runtime } = request;
  const [memberships, state] = await Promise.all([
    runtime.identity.listMemberships({ userId: cookie.userId }),
    membersOf(runtime).get(cookie.userId),
  ]);
  return requireKnown(runtime, cookie, memberships, state);
}

export async function deny(
  request: AdminRequest,
  userId: string,
  capability: Capability,
): Promise<never> {
  const { runtime, requestId } = request;
  // One row per person, capability and hour: repeating a refused request must not use up writes.
  const hour = Math.floor(runtime.clock.nowMs() / 3_600_000);
  await auditOf(runtime).appendBestEffort(
    {
      actorType: "admin",
      actorId: userId,
      actionCode: "access.denied",
      resourceType: "capability",
      resourceId: capability,
      outcome: "denied",
      detail: { capability },
      requestId,
    },
    runtime.logger,
    rowIdFrom("aud_", `denied:${userId}:${capability}:${hour}`),
  );
  throw markAudited(new AdminError("forbidden"));
}

async function check(
  request: AdminRequest,
  capability: Capability,
  options: FreshOptions,
): Promise<AdminActor> {
  const { runtime } = request;
  if (request.method !== "GET") assertSameOrigin(request.headers, runtime.origin);
  const cookie = await requireCookie(request);

  // Asked together, judged in order.
  const [current, memberships, recorded] = await Promise.allSettled([
    runtime.identity.forSession(cookie.secret).current(),
    runtime.identity.listMemberships({ userId: cookie.userId }),
    membersOf(runtime).get(cookie.userId),
  ]);
  if (current.status === "rejected") throw current.reason;
  const { session, user } = current.value;
  if (
    user.enabled !== true ||
    user.id !== cookie.userId ||
    session.userId !== cookie.userId ||
    session.id !== cookie.sessionId ||
    !(Date.parse(session.expiresAt) > runtime.clock.nowMs())
  ) {
    throw new AdminError("session_required");
  }
  if (cookie.via === "password" || !hasCompletedMfa(session, user, cookie.via)) {
    // A sign-in that was ended here is over, whatever its factors say now. Replacing the
    // authenticator does both, and "enter your code" would send that device round in circles.
    if (
      cookie.via !== "password" &&
      memberships.status === "fulfilled" &&
      recorded.status === "fulfilled"
    ) {
      const known = knownMember(memberships.value, recorded.value, cookie.userId);
      if (known && known.state.sessionEpoch !== cookie.epoch) {
        await endSession(runtime, cookie.secret);
        throw new AdminError("session_required");
      }
    }
    throw new AdminError("mfa_required");
  }
  if (memberships.status === "rejected") throw memberships.reason;
  if (recorded.status === "rejected") throw recorded.reason;
  const { member, state } = await requireKnown(runtime, cookie, memberships.value, recorded.value);
  if (!state.authenticator) throw new AdminError("mfa_required");
  // A role counts only when the identity service and our own record both have it, so a role given
  // outside this app gives nothing. No role means no capability: refused and recorded just below.
  const roles = member.roles.filter(isAdminRole).filter((role) => state.roles.includes(role));
  const capabilities = capabilitiesFor(roles);
  if (!capabilities.has(capability)) await deny(request, user.id, capability);

  const actor: AdminActor = {
    userId: user.id,
    roles,
    capabilities,
    sessionId: session.id,
    freshUntil: freshUntilOf(session),
    via: cookie.via,
    displayName: member.displayName,
    cookie,
  };
  assertFresh(runtime, actor, options.fresh ?? false);
  return actor;
}

export async function requireAdmin(
  request: AdminRequest,
  capability: Capability,
  options: FreshOptions = {},
): Promise<AdminActor> {
  try {
    return await check(request, capability, options);
  } catch (error) {
    if (error instanceof AdminError) throw error;
    if (error instanceof IdentityError) {
      if (error.code === "session_invalid") throw new AdminError("session_required");
      if (error.code === "more_factors_required") throw new AdminError("mfa_required");
    }
    logCode(request.runtime, "guard_unavailable", request.requestId);
    throw new AdminError("unavailable");
  }
}
