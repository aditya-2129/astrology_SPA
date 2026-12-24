/**
 * The member screen: list, change a role, remove, sign out everywhere and acknowledge a change
 * made outside this app. Adding a member is an operator command.
 * See docs/phase-04/implementation-plan.md section 5.
 */
import {
  ADMIN_ROLES,
  isAdminRole,
  isStoreError,
  type AdminMembership,
  type AuditAction,
  type AuditDetail,
} from "@arthaveda/core";
import {
  auditRowId,
  claimMemberGuard,
  memberChangeRunning,
  readMemberGuard,
  type AdminMemberChange,
  type AdminMemberState,
  type AuditEntry,
} from "@arthaveda/database";
import { AdminError, markAudited } from "../errors.ts";
import type { AdminActor, AdminRequest } from "../guard.ts";
import { IDEMPOTENCY_KEY, fields, text, textList } from "../input.ts";
import { auditOf, configStore, membersOf, type AdminRuntime } from "../runtime.ts";
import { endServiceSessions } from "./revocation.ts";

const sameRoles = (a: readonly string[], b: readonly string[]) =>
  [...a].sort().join(",") === [...b].sort().join(",");

export interface MemberDifference {
  readonly userId: string;
  readonly code: "unexpected_member" | "unexpected_role" | "member_missing";
  /** The roles this app recorded. */
  readonly auditedRoles: readonly string[];
  readonly liveRoles: readonly string[];
}

export function memberDifferences(
  live: readonly AdminMembership[],
  records: ReadonlyMap<string, AdminMemberState | null>,
): MemberDifference[] {
  const out: MemberDifference[] = [];
  for (const member of live) {
    const audited = records.get(member.userId)?.roles ?? [];
    if (sameRoles(audited, member.roles)) continue;
    out.push({
      userId: member.userId,
      code: audited.length === 0 ? "unexpected_member" : "unexpected_role",
      auditedRoles: audited,
      liveRoles: member.roles,
    });
  }
  const present = new Set(live.map((m) => m.userId));
  for (const record of records.values()) {
    if (record && record.roles.length > 0 && !present.has(record.userId)) {
      out.push({
        userId: record.userId,
        code: "member_missing",
        auditedRoles: record.roles,
        liveRoles: [],
      });
    }
  }
  return out;
}

/** Member changes that were asked for and never got a result. */
async function unfinishedChanges(runtime: AdminRuntime) {
  const { records } = await auditOf(runtime).list({ group: "members", limit: 100 });
  const settled = new Set<string>();
  const out: { userId: string; action: string; occurredAt: string }[] = [];
  for (const record of records) {
    const action = record.actionCode.replace(/\.requested$/, "");
    const key = `${record.resourceId}|${action}`;
    if (settled.has(key)) continue;
    settled.add(key);
    if (record.actionCode.endsWith(".requested")) {
      out.push({ userId: record.resourceId, action, occurredAt: record.occurredAt });
    }
  }
  return out;
}

export async function memberState(runtime: AdminRuntime) {
  const [live, records, unfinished] = await Promise.all([
    runtime.identity.listMemberships(),
    membersOf(runtime).list(),
    unfinishedChanges(runtime),
  ]);
  return { live, records, unfinished, differences: memberDifferences(live, records) };
}

export async function listMembers(request: AdminRequest, actor: AdminActor) {
  const { live, unfinished, differences } = await memberState(request.runtime);
  const changed = new Set(differences.map((d) => d.userId));
  return {
    members: live.map((m) => ({
      id: m.id,
      userId: m.userId,
      displayName: m.displayName,
      roles: m.roles,
      confirmed: m.confirmed,
      mfa: m.mfa,
      self: m.userId === actor.userId,
      changedOutside: changed.has(m.userId),
    })),
    differences,
    unfinished,
  };
}

interface Change {
  readonly userId: string;
  readonly action: AuditAction;
  readonly idempotencyKey: string;
  readonly detail: AuditDetail;
  /** Refuses the change for the live list given. Runs before and after the guard is claimed. */
  readonly validate: (live: readonly AdminMembership[]) => void;
  /** The change in the identity service. Null when only our own record changes. */
  readonly apply: (() => Promise<void>) | null;
  /** What our own record says afterwards. Every one of these also ends the person's sessions. */
  readonly next?: AdminMemberChange;
}

interface ChangeAnswer {
  readonly recorded: boolean;
  readonly replayed: boolean;
  /** Admin access has ended, but the identity service did not confirm ending its own sessions. */
  readonly serviceSessionsOpen?: true;
}

/**
 * The identity service cannot share a transaction with our store: the request is recorded first,
 * then the change is made, then our record of it. Until that is saved the person has no access,
 * because the two disagree. Only one guarded change runs at a time.
 */
async function guardedChange(
  request: AdminRequest,
  actor: AdminActor,
  change: Change,
): Promise<ChangeAnswer> {
  const { runtime } = request;
  const audit = auditOf(runtime);
  const resultId = auditRowId(actor.userId, change.action, change.idempotencyKey);
  const failedId = auditRowId(actor.userId, change.action, `${change.idempotencyKey}:failed`);
  const serviceId = auditRowId(actor.userId, "session.service_ended", change.idempotencyKey);
  const sessionsAnswer = (ended: boolean) => (ended ? {} : { serviceSessionsOpen: true as const });
  const earlier = await audit.get(resultId);
  if (earlier) {
    const same =
      earlier.resourceId === change.userId &&
      JSON.stringify(earlier.detail.toRoles) === JSON.stringify(change.detail.toRoles);
    if (!same) throw new AdminError("idempotency_mismatch");
    const ended = (await audit.get(serviceId))?.outcome === "success";
    return { recorded: true, replayed: true, ...sessionsAnswer(ended) };
  }

  const entry = (actionCode: AuditAction, outcome: AuditEntry["outcome"]): AuditEntry => ({
    actorType: "admin",
    actorId: actor.userId,
    actionCode,
    resourceType: "member",
    resourceId: change.userId,
    outcome,
    detail: change.detail,
    requestId: request.requestId,
  });
  const requested = `${change.action}.requested` as AuditAction;

  change.validate(await runtime.identity.listMemberships());

  const store = configStore(runtime);
  const guard = await readMemberGuard(store);
  if (await memberChangeRunning(store, guard, runtime.clock.nowMs())) {
    throw new AdminError("change_in_progress");
  }
  try {
    await claimMemberGuard(store, {
      version: (guard?.version ?? 0) + 1,
      at: runtime.clock.nowIso(),
      results: [resultId, failedId],
    });
  } catch (error) {
    if (isStoreError(error) && error.code === "conflict") {
      throw new AdminError("change_in_progress");
    }
    throw error;
  }
  const failed = () =>
    audit.append(entry(change.action, "failed"), failedId).catch(() => undefined);
  const save = () =>
    membersOf(runtime).change({
      userId: change.userId,
      next: (current) => ({ ...change.next, sessionEpoch: current.sessionEpoch + 1 }),
      entry: entry(change.action, "success"),
      auditId: resultId,
    });

  try {
    // Read again: another change may have finished just before the claim.
    change.validate(await runtime.identity.listMemberships());
    await audit.append(entry(requested, "success"));
    await (change.apply ?? save)();
  } catch (error) {
    // An unknown outcome stays unfinished: neither result would be true.
    if ((error as { code?: unknown }).code !== "unknown_outcome") await failed();
    // This is its audit row. A second one is not wanted.
    throw markAudited(error);
  }
  const recorded =
    change.apply === null ||
    (await save().then(
      () => true,
      () => false,
    ));
  const ended = await endServiceSessions(
    request,
    actor.userId,
    { type: "member", id: change.userId },
    () => runtime.identity.deleteUserSessions(change.userId),
    serviceId,
  );
  return { recorded, replayed: false, ...sessionsAnswer(ended) };
}

/** Nobody changes themselves, and the last owner with an authenticator stays. */
function protect(
  live: readonly AdminMembership[],
  actor: AdminActor,
  membershipId: string,
  expectedRoles: readonly string[],
): void {
  const self = live.find((m) => m.userId === actor.userId);
  if (!self?.confirmed || !self.roles.includes("owner")) {
    throw new AdminError("forbidden", { reason: "not_an_owner" });
  }
  const target = live.find((m) => m.id === membershipId);
  if (!target) throw new AdminError("not_found");
  if (target.userId === actor.userId) {
    throw new AdminError("forbidden", { reason: "own_membership" });
  }
  if (!sameRoles(target.roles, expectedRoles)) throw new AdminError("stale");
  if (target.roles.includes("owner")) {
    const another = live.some(
      (m) => m.userId !== target.userId && m.confirmed && m.mfa && m.roles.includes("owner"),
    );
    if (!another) throw new AdminError("last_owner");
  }
}

async function findMember(runtime: AdminRuntime, id: string): Promise<AdminMembership> {
  const member = (await runtime.identity.listMemberships()).find((m) => m.id === id);
  if (!member) throw new AdminError("not_found");
  return member;
}

const rolesOf = (value: unknown) => textList(value, /^[A-Za-z0-9_.-]{1,36}$/, 10);

export async function changeRole(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, ["role", "expectedRoles", "idempotencyKey"]);
  const role = text(input.role, /^[a-z]{1,20}$/);
  const expectedRoles = rolesOf(input.expectedRoles);
  if (!isAdminRole(role)) throw new AdminError("invalid_request");
  // Owners are added by the operator command only.
  if (role === ADMIN_ROLES[0]) throw new AdminError("forbidden", { reason: "owner_role" });
  const key = text(input.idempotencyKey, IDEMPOTENCY_KEY);
  const { runtime } = request;
  const target = await findMember(runtime, id);
  const identity = runtime.identity.forSession(actor.cookie.secret);
  const replay = await auditOf(runtime).get(auditRowId(actor.userId, "member.role_changed", key));
  return guardedChange(request, actor, {
    userId: target.userId,
    action: "member.role_changed",
    idempotencyKey: key,
    detail: {
      fromRoles: replay?.detail.fromRoles ?? target.roles.filter(isAdminRole),
      toRoles: [role],
    },
    validate: (live) => protect(live, actor, id, expectedRoles),
    apply: () => identity.setMemberRoles(id, [role]),
    next: { roles: [role] },
  });
}

export async function removeMember(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, ["expectedRoles", "idempotencyKey"]);
  const expectedRoles = rolesOf(input.expectedRoles);
  const key = text(input.idempotencyKey, IDEMPOTENCY_KEY);
  const { runtime } = request;
  // A repeat of a finished removal no longer finds the membership.
  const replay = await auditOf(runtime).get(auditRowId(actor.userId, "member.removed", key));
  if (replay) {
    // A membership that still exists was not the one removed: the key belongs to another change.
    if ((await runtime.identity.listMemberships()).some((m) => m.id === id)) {
      throw new AdminError("idempotency_mismatch");
    }
    const service = auditRowId(actor.userId, "session.service_ended", key);
    const ended = (await auditOf(runtime).get(service))?.outcome === "success";
    return { recorded: true, replayed: true, ...(ended ? {} : { serviceSessionsOpen: true }) };
  }
  const target = await findMember(runtime, id);
  const identity = runtime.identity.forSession(actor.cookie.secret);
  return guardedChange(request, actor, {
    userId: target.userId,
    action: "member.removed",
    idempotencyKey: key,
    detail: { fromRoles: target.roles.filter(isAdminRole), toRoles: [] },
    validate: (live) => protect(live, actor, id, expectedRoles),
    apply: () => identity.removeMember(id),
    next: { roles: [], enrolmentOpenUntil: null },
  });
}

export async function signOutMember(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, ["idempotencyKey"]);
  const key = text(input.idempotencyKey, IDEMPOTENCY_KEY);
  const { runtime } = request;
  const target = await findMember(runtime, id);
  return guardedChange(request, actor, {
    userId: target.userId,
    action: "member.signed_out",
    idempotencyKey: key,
    detail: {},
    validate: (live) => {
      if (!live.some((m) => m.id === id)) throw new AdminError("not_found");
    },
    apply: null,
  });
}

/** Acknowledges the live state. A member removed outside is named by user ID. */
export async function reconcileMember(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, ["expectedRoles", "idempotencyKey"]);
  const expectedRoles = rolesOf(input.expectedRoles);
  const key = text(input.idempotencyKey, IDEMPOTENCY_KEY);
  const { runtime } = request;
  const audit = auditOf(runtime);
  const rowId = auditRowId(actor.userId, "member.reconciled", key);
  const earlier = await audit.get(rowId);
  const [live, records] = await Promise.all([
    runtime.identity.listMemberships(),
    membersOf(runtime).list(),
  ]);
  const member = live.find((m) => m.id === id);
  if (earlier) {
    if (earlier.resourceId !== (member?.userId ?? id)) {
      throw new AdminError("idempotency_mismatch");
    }
    return { recorded: true, replayed: true };
  }
  const gone = records.get(id);
  const userId = member?.userId ?? (gone === null || gone?.roles.length ? id : null);
  if (!userId) throw new AdminError("not_found");
  const liveRoles = member?.roles ?? [];
  if (!sameRoles(liveRoles, expectedRoles)) throw new AdminError("stale");
  const codes = (roles: readonly string[]) => roles.filter(isAdminRole);
  const fromRoles = codes(records.get(userId)?.roles ?? []);
  const toRoles = codes(liveRoles);
  // There is one owner. Someone made an owner outside this app is never accepted as one.
  if (toRoles.includes("owner") && !fromRoles.includes("owner")) {
    throw new AdminError("forbidden", { reason: "owner_role" });
  }
  await membersOf(runtime).change({
    userId,
    next: (current) => ({
      roles: toRoles,
      ...(sameRoles(fromRoles, toRoles) ? {} : { sessionEpoch: current.sessionEpoch + 1 }),
    }),
    entry: {
      actorType: "admin",
      actorId: actor.userId,
      actionCode: "member.reconciled",
      resourceType: "member",
      resourceId: userId,
      outcome: "success",
      detail: { fromRoles, toRoles },
      requestId: request.requestId,
    },
    auditId: rowId,
  });
  return { recorded: true, replayed: false };
}
