/**
 * Sign-in, authenticator enrolment and challenge, recovery codes, sign-out and expiry.
 * See docs/phase-04/implementation-plan.md section 2.
 */
import {
  ENROLMENT_GRANT_SECONDS,
  IdentityError,
  SESSION_LIMITS,
  SIGNIN_MINIMUM_MS,
  addSecondsIso,
  rowIdFrom,
  type IdentitySession,
} from "@arthaveda/core";
import { enrolmentIsOpen, type AdminMemberState, type AuditEntry } from "@arthaveda/database";
import type { Me, SignInNext } from "../contract.ts";
import {
  cookieNames,
  deviceCookieHeader,
  readCookie,
  readDeviceCookie,
  readSessionCookie,
  sessionCookieHeader,
  sessionExpiry,
  serializeCookie,
  type SessionCookie,
} from "../cookies.ts";
import { AdminError } from "../errors.ts";
import {
  endSession,
  freshUntilOf,
  hasCompletedMfa,
  knownMember,
  requireMember,
  type AdminActor,
  type AdminRequest,
  type KnownMember,
} from "../guard.ts";
import { fields, text } from "../input.ts";
import { auditOf, membersOf, type AdminRuntime } from "../runtime.ts";
import {
  accountTag,
  claimCode,
  reserveCodeAttempt,
  reservePasswordAttempt,
  type CodeAttempt,
} from "../throttle.ts";
import { endServiceSessions } from "./revocation.ts";

/** Cookies the response will set. */
export type SetCookie = (header: string) => void;

const TOTP = /^\d{6}$/;
const RECOVERY = /^[A-Za-z0-9-]{6,32}$/;

const clearSession = (runtime: AdminRuntime) =>
  serializeCookie(cookieNames(runtime.mode).session, "", 0);

function userEvent(
  request: AdminRequest,
  userId: string,
  actionCode: AuditEntry["actionCode"],
  outcome: AuditEntry["outcome"] = "success",
  detail?: AuditEntry["detail"],
): AuditEntry {
  return {
    actorType: "admin",
    actorId: userId,
    actionCode,
    resourceType: "user",
    resourceId: userId,
    outcome,
    ...(detail ? { detail } : {}),
    requestId: request.requestId,
  };
}

/** True when the result of a change could not be saved: the answer says so. */
async function record(request: AdminRequest, entry: AuditEntry, rowId?: string): Promise<boolean> {
  return auditOf(request.runtime).appendBestEffort(entry, request.runtime.logger, rowId);
}

/** One row per session and event, for events a caller can repeat without limit. */
const oncePerSession = (sessionId: string, event: string) =>
  rowIdFrom("aud_", `${sessionId}:${event}`);

export async function signIn(
  request: AdminRequest,
  body: unknown,
  setCookie: SetCookie,
): Promise<{ next: SignInNext }> {
  const { runtime } = request;
  const input = fields(body, ["email", "password"]);
  const email = text(input.email, /^[^\s]{1,320}$/);
  const password = text(input.password, /^[\s\S]{1,256}$/);
  const started = runtime.clock.nowMs();
  const account = accountTag(runtime, email);

  /** The same answer, after the same minimum time, whatever was wrong. */
  const minimumTime = async () => {
    const left = started + SIGNIN_MINIMUM_MS - runtime.clock.nowMs();
    if (left > 0) await runtime.sleep(left);
  };
  const failed = async (): Promise<never> => {
    await record(request, {
      actorType: "system",
      actorId: "anonymous",
      actionCode: "signin.password",
      resourceType: "account",
      resourceId: account,
      outcome: "failed",
      requestId: request.requestId,
    });
    await minimumTime();
    throw new AdminError("signin_failed");
  };

  const device = readDeviceCookie(runtime, request.headers);
  await reservePasswordAttempt(runtime, {
    account,
    deviceId: device?.accountTag === account ? device.deviceId : null,
    requestId: request.requestId,
  });

  let created: { session: IdentitySession; secret: string };
  try {
    created = await runtime.identity.createPasswordSession({
      email,
      password,
      durationSeconds: SESSION_LIMITS.absoluteSeconds,
    });
  } catch (error) {
    if (error instanceof IdentityError && error.code === "invalid_credentials") return failed();
    throw error;
  }
  const { session, secret } = created;

  let known: KnownMember | null;
  let hasAuthenticator: boolean;
  try {
    known = knownMember(
      await runtime.identity.listMemberships({ userId: session.userId }),
      await membersOf(runtime).get(session.userId),
      session.userId,
    );
    hasAuthenticator = known ? (await runtime.identity.forSession(secret).factors()).totp : false;
  } catch (error) {
    await endSession(runtime, secret);
    throw error;
  }
  if (!known) {
    await endSession(runtime, secret);
    return failed();
  }

  try {
    await auditOf(runtime).append(userEvent(request, session.userId, "signin.password"));
  } catch {
    await endSession(runtime, secret);
    throw new AdminError("unavailable");
  }
  const now = runtime.clock.nowMs();
  setCookie(
    sessionCookieHeader(runtime, {
      secret,
      sessionId: session.id,
      userId: session.userId,
      tag: account,
      issuedAt: now,
      seenAt: now,
      via: "password",
      epoch: known.state.sessionEpoch,
    }),
  );
  await minimumTime();
  return { next: hasAuthenticator ? "verify" : "enrol" };
}

/**
 * Counts the attempt, uses up the code and runs `check`. Five wrong codes in one session delete it.
 */
async function withCode<T>(
  request: AdminRequest,
  cookie: SessionCookie,
  input: { code: string; kind: "totp" | "recovery"; action: AuditEntry["actionCode"] },
  setCookie: SetCookie,
  check: () => Promise<T>,
): Promise<T> {
  const { runtime } = request;
  const device = readDeviceCookie(runtime, request.headers);
  let attempt: CodeAttempt;
  try {
    attempt = await reserveCodeAttempt(runtime, {
      sessionId: cookie.sessionId,
      userId: cookie.userId,
      account: cookie.tag,
      deviceId: device?.accountTag === cookie.tag ? device.deviceId : null,
      requestId: request.requestId,
    });
  } catch (error) {
    await record(
      request,
      userEvent(request, cookie.userId, input.action, "denied"),
      oncePerSession(cookie.sessionId, `${input.action}:denied`),
    );
    throw error;
  }

  const wrong = async (): Promise<never> => {
    await record(request, userEvent(request, cookie.userId, input.action, "failed"));
    if (await attempt.isSessionSpent()) {
      await endSession(runtime, cookie.secret);
      setCookie(clearSession(runtime));
    }
    throw new AdminError("code_invalid");
  };

  const unused = await claimCode(runtime, {
    userId: cookie.userId,
    code: input.code,
    kind: input.kind,
  });
  if (!unused) return wrong();
  let value: T;
  try {
    value = await check();
  } catch (error) {
    const code = error instanceof IdentityError ? error.code : null;
    if (code === "invalid_code" || code === "challenge_expired") return wrong();
    throw error;
  }
  await attempt.release();
  return value;
}

/** Passes the second step of sign-in with an authenticator or recovery code. */
export async function verify(
  request: AdminRequest,
  body: unknown,
  cookie: SessionCookie,
  setCookie: SetCookie,
): Promise<{ next: "home" }> {
  const { runtime } = request;
  const input = fields(body, ["factor", "code"]);
  const factor = text(input.factor, /^(totp|recovery)$/) as "totp" | "recovery";
  const code = text(input.code, factor === "totp" ? TOTP : RECOVERY);
  const action = factor === "totp" ? "signin.mfa" : "signin.recovery";
  const identity = runtime.identity.forSession(cookie.secret);
  // The identity service lets a password alone add the first authenticator, whatever our setup
  // window says. Only one that was set up here counts.
  if (!(await membersOf(runtime).get(cookie.userId))?.authenticator) {
    throw new AdminError("enrolment_closed");
  }

  await withCode(request, cookie, { code, kind: factor, action }, setCookie, () =>
    identity.completeChallenge(factor, code),
  );

  let { session, user } = await identity.current();
  // Enrolment that stopped between confirming the authenticator and turning MFA on.
  if (!user.mfa && session.mfaUpdatedAt !== null) {
    await identity.enableMfa();
    ({ session, user } = await identity.current());
  }
  if (session.id !== cookie.sessionId || !hasCompletedMfa(session, user, factor)) {
    throw new AdminError("mfa_required");
  }
  await requireMember(request, cookie);
  try {
    await auditOf(runtime).append(
      userEvent(request, cookie.userId, action, "success", { via: factor }),
    );
  } catch {
    await endSession(runtime, cookie.secret);
    setCookie(clearSession(runtime));
    throw new AdminError("unavailable");
  }
  const now = runtime.clock.nowMs();
  setCookie(sessionCookieHeader(runtime, { ...cookie, via: factor, seenAt: now }));
  setCookie(
    deviceCookieHeader(runtime, {
      accountTag: cookie.tag,
      deviceId: runtime.ids.randomHex(16),
      issuedAt: now,
    }),
  );
  return { next: "home" };
}

/** Enrolment is allowed only with no authenticator and while a grant is open. */
async function requireEnrolment(request: AdminRequest, cookie: SessionCookie) {
  const { runtime } = request;
  const identity = runtime.identity.forSession(cookie.secret);
  if ((await identity.factors()).totp) throw new AdminError("enrolment_closed");
  const { session, user } = await identity.current();
  if (session.id !== cookie.sessionId || user.id !== cookie.userId) {
    throw new AdminError("session_required");
  }
  if (!enrolmentIsOpen(await membersOf(runtime).get(cookie.userId), runtime.clock.nowMs())) {
    throw new AdminError("enrolment_closed");
  }
  return identity;
}

export async function startEnrolment(
  request: AdminRequest,
  body: unknown,
  cookie: SessionCookie,
): Promise<{ setupKey: string; uri: string }> {
  fields(body, []);
  const identity = await requireEnrolment(request, cookie);
  return identity.startAuthenticator();
}

export async function confirmEnrolment(
  request: AdminRequest,
  body: unknown,
  cookie: SessionCookie,
  setCookie: SetCookie,
): Promise<{ next: "verify_next_code" }> {
  const code = text(fields(body, ["code"]).code, TOTP);
  const identity = await requireEnrolment(request, cookie);
  await withCode(request, cookie, { code, kind: "totp", action: "signin.mfa" }, setCookie, () =>
    identity.confirmAuthenticator(code),
  );
  // Required: the second step refuses an authenticator that is not recorded here.
  await membersOf(request.runtime).change({
    userId: cookie.userId,
    next: () => ({ authenticator: true, enrolmentOpenUntil: null }),
    entry: userEvent(request, cookie.userId, "mfa.enrolled"),
  });
  await identity.enableMfa();
  return { next: "verify_next_code" };
}

export async function recoveryCodes(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
): Promise<{ codes: readonly string[]; recorded: boolean }> {
  fields(body, []);
  const identity = request.runtime.identity.forSession(actor.cookie.secret);
  const existing = (await identity.factors()).recoveryCode;
  const codes = existing
    ? await identity.replaceRecoveryCodes()
    : await identity.createRecoveryCodes();
  const action = existing ? "mfa.recovery_codes_replaced" : "mfa.recovery_codes_created";
  return { codes, recorded: await record(request, userEvent(request, actor.userId, action)) };
}

/** Every other session of this person has just ended here. This one goes on. */
function keepSession(
  runtime: AdminRuntime,
  actor: AdminActor,
  state: AdminMemberState,
  setCookie: SetCookie,
): void {
  setCookie(sessionCookieHeader(runtime, { ...actor.cookie, epoch: state.sessionEpoch }));
}

/**
 * The next session number, for a change that keeps or follows the caller's own session. A session
 * ended after it passed the guard must not be given the new number.
 */
function raisedBy(actor: AdminActor, current: AdminMemberState): number {
  if (current.sessionEpoch !== actor.cookie.epoch) throw new AdminError("session_required");
  return current.sessionEpoch + 1;
}

export async function removeAuthenticator(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  setCookie: SetCookie,
): Promise<{ next: "signin"; recorded: boolean }> {
  fields(body, []);
  const { runtime } = request;
  const identity = runtime.identity.forSession(actor.cookie.secret);
  // Setup is opened first, so an interrupted replacement can be finished, and every session but
  // this one ends here. Refused if it cannot be saved.
  const state = await membersOf(runtime).change({
    userId: actor.userId,
    next: (current) => ({
      enrolmentOpenUntil: addSecondsIso(runtime.clock.nowIso(), ENROLMENT_GRANT_SECONDS),
      sessionEpoch: raisedBy(actor, current),
    }),
    entry: userEvent(request, actor.userId, "mfa.enrolment_opened", "success", {
      reason: "replacement",
    }),
  });
  try {
    await identity.removeAuthenticator();
  } catch (error) {
    keepSession(runtime, actor, state, setCookie);
    throw error;
  }
  const recorded = await membersOf(runtime)
    .change({
      userId: actor.userId,
      next: (current) => ({ authenticator: false, sessionEpoch: current.sessionEpoch + 1 }),
      entry: userEvent(request, actor.userId, "mfa.authenticator_removed"),
    })
    .then(
      () => true,
      () => false,
    );
  await endServiceSessions(request, actor.userId, { type: "user", id: actor.userId }, () =>
    identity.signOut("others"),
  );
  // This session too: it still counts as having passed a challenge, so a copy of its cookie would
  // keep working. Setup starts from a new sign-in.
  await endSession(runtime, actor.cookie.secret);
  setCookie(clearSession(runtime));
  return { next: "signin", recorded };
}

/** A new authenticator challenge on this session. A recovery code does not count. */
export async function confirmSession(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  setCookie: SetCookie,
): Promise<{ freshUntil: string }> {
  const { runtime } = request;
  const code = text(fields(body, ["code"]).code, TOTP);
  const identity = runtime.identity.forSession(actor.cookie.secret);
  await withCode(
    request,
    actor.cookie,
    { code, kind: "totp", action: "session.confirmed" },
    setCookie,
    () => identity.completeChallenge("totp", code),
  );
  const { session } = await identity.current();
  const freshUntil = freshUntilOf(session);
  if (!freshUntil) throw new AdminError("unavailable");
  await record(request, userEvent(request, actor.userId, "session.confirmed"));
  setCookie(
    sessionCookieHeader(runtime, {
      ...actor.cookie,
      via: "totp",
      seenAt: runtime.clock.nowMs(),
    }),
  );
  return { freshUntil };
}

const expiryTimes = (cookie: SessionCookie) => {
  const { idle, absolute } = sessionExpiry(cookie);
  return {
    idleExpiresAt: new Date(Math.min(idle, absolute)).toISOString(),
    absoluteExpiresAt: new Date(absolute).toISOString(),
  };
};

/** The only thing that extends the idle limit. It is called after real input, never by a timer. */
export function touch(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  setCookie: SetCookie,
): { idleExpiresAt: string; absoluteExpiresAt: string } {
  fields(body, []);
  const cookie = { ...actor.cookie, seenAt: request.runtime.clock.nowMs() };
  setCookie(sessionCookieHeader(request.runtime, cookie));
  return expiryTimes(cookie);
}

/** Always clears the cookie, even if the identity service or the audit log cannot be reached. */
export async function signOut(
  request: AdminRequest,
  setCookie: SetCookie,
): Promise<Record<string, never>> {
  const { runtime } = request;
  const hadCookie = readCookie(request.headers, cookieNames(runtime.mode).session) !== null;
  setCookie(clearSession(runtime));
  const found = readSessionCookie(runtime, request.headers);
  if (!found) {
    if (hadCookie) return {};
    throw new AdminError("session_required");
  }
  await record(
    request,
    userEvent(request, found.cookie.userId, "session.signed_out"),
    oncePerSession(found.cookie.sessionId, "signed_out"),
  );
  await endSession(runtime, found.cookie.secret);
  return {};
}

export async function signOutOthers(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  setCookie: SetCookie,
): Promise<{ recorded: boolean; serviceSessionsOpen?: true }> {
  fields(body, []);
  const { runtime } = request;
  // Ends admin access on every other device, whatever the identity service answers next.
  const state = await membersOf(runtime).change({
    userId: actor.userId,
    next: (current) => ({ sessionEpoch: raisedBy(actor, current) }),
    entry: userEvent(request, actor.userId, "session.others_signed_out"),
  });
  keepSession(runtime, actor, state, setCookie);
  const ended = await endServiceSessions(
    request,
    actor.userId,
    { type: "user", id: actor.userId },
    () => runtime.identity.forSession(actor.cookie.secret).signOut("others"),
  );
  return { recorded: true, ...(ended ? {} : { serviceSessionsOpen: true }) };
}

export async function me(request: AdminRequest, actor: AdminActor): Promise<Me> {
  const identity = request.runtime.identity.forSession(actor.cookie.secret);
  const factors = await identity.factors();
  return {
    userId: actor.userId,
    displayName: actor.displayName,
    roles: actor.roles,
    capabilities: [...actor.capabilities],
    via: actor.via,
    freshUntil:
      actor.freshUntil && Date.parse(actor.freshUntil) > request.runtime.clock.nowMs()
        ? actor.freshUntil
        : null,
    ...expiryTimes(actor.cookie),
    recoveryCodesMissing: !factors.recoveryCode,
    simulated: request.runtime.mode === "simulated",
  };
}
