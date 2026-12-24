/**
 * Operator commands for admin members. They never handle a password, email address or name, and
 * they never change or remove a membership. See docs/phase-04/owner-provisioning.md.
 */
import {
  AppError,
  ENROLMENT_GRANT_SECONDS,
  MAX_OWNERS,
  addSecondsIso,
  defaultClock,
  defaultIdSource,
  isAdminRole,
  isStoreError,
  type AdminMembership,
  type AdminRole,
  type Clock,
  type IdSource,
  type MemberAdminPort,
} from "@arthaveda/core";
import {
  claimMemberGuard,
  createAdminMemberRepository,
  createAuditRepository,
  enrolmentIsOpen,
  memberChangeRunning,
  readMemberGuard,
  scopedStore,
  type AdminMemberState,
  type AuditEntry,
  type RowStore,
} from "@arthaveda/database";

export interface MemberCommandDeps {
  readonly members: MemberAdminPort;
  readonly rows: RowStore;
  readonly clock?: Clock;
  readonly ids?: IdSource;
}

export interface ProvisionResult {
  readonly status: "provisioned" | "already_provisioned";
  readonly userId: string;
  readonly role: AdminRole;
  /** False when the person was added but our record of it could not be saved. Run it again. */
  readonly recorded: boolean;
  readonly enrolmentOpen: boolean;
}

export interface MemberFinding {
  readonly code:
    | "no_confirmed_owner"
    | "too_many_owners"
    | "unknown_role"
    | "unconfirmed_member"
    | "unexpected_member"
    | "unexpected_role"
    | "member_missing"
    | "member_state_invalid"
    | "member_without_mfa";
  readonly userId?: string;
}

export interface MemberCheck {
  readonly ok: boolean;
  readonly memberCount: number;
  readonly ownerCount: number;
  readonly failures: readonly MemberFinding[];
  readonly warnings: readonly MemberFinding[];
}

const OPERATOR = "operator";
const USER_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/;

export function requireUserId(userId: string | undefined, flag = "--user-id"): string {
  // The value is never repeated: someone may have typed an email address.
  if (!userId || !USER_ID.test(userId)) {
    throw new AppError("invalid", `${flag} needs the user ID shown in the Appwrite Console`);
  }
  return userId;
}

const sameRoles = (a: readonly string[], b: readonly string[]) =>
  [...a].sort().join(",") === [...b].sort().join(",");

const confirmedOwner = (m: AdminMembership) => m.confirmed && m.roles.includes("owner");

function context(deps: MemberCommandDeps) {
  const ids = deps.ids ?? defaultIdSource;
  const clock = deps.clock ?? defaultClock;
  const audit = createAuditRepository({
    store: scopedStore(deps.rows, "admin_security"),
    clock,
    ids,
  });
  const states = createAdminMemberRepository({
    store: scopedStore(deps.rows, "admin_members"),
    clock,
    ids,
  });
  // Holds the lock that lets only one member change run at a time, here and in the app.
  const lock = scopedStore(deps.rows, "config_admin");
  const requestId = `cli_${ids.randomHex(16)}`;
  const entry = (
    actionCode: AuditEntry["actionCode"],
    resourceType: "member" | "user",
    userId: string,
    detail: AuditEntry["detail"],
  ): AuditEntry => ({
    actorType: "service",
    actorId: OPERATOR,
    actionCode,
    resourceType,
    resourceId: userId,
    outcome: "success",
    ...(detail ? { detail } : {}),
    requestId,
  });
  const newAuditId = () => `aud_${ids.randomHex(16)}`;
  const enrolmentEnd = () => addSecondsIso(clock.nowIso(), ENROLMENT_GRANT_SECONDS);
  return { audit, states, lock, clock, entry, newAuditId, enrolmentEnd };
}

type Context = ReturnType<typeof context>;

/** An earlier run got as far as asking for this exact membership. */
async function wasRequested(ctx: Context, userId: string, role: AdminRole): Promise<boolean> {
  const { records } = await ctx.audit.list({ resource: { type: "member", id: userId } });
  const latest = records.find((r) => r.actionCode.startsWith("member.provisioned"));
  return (
    latest?.actionCode === "member.provisioned.requested" &&
    sameRoles(latest.detail.toRoles as readonly string[], [role])
  );
}

type States = ReadonlyMap<string, AdminMemberState | null>;
/** Looks at everyone except the person being added. */
type Refuse = (others: readonly AdminMembership[], recorded: States) => AppError | null;

async function provision(
  deps: MemberCommandDeps,
  userId: string,
  role: AdminRole,
  refuse: Refuse,
): Promise<ProvisionResult> {
  const ctx = context(deps);
  const detail = { toRoles: [role] };

  const live = async () => {
    const all = await deps.members.listMemberships();
    const others = all.filter((m) => m.userId !== userId);
    const recorded = new Map(await ctx.states.list());
    recorded.delete(userId);
    return {
      existing: all.find((m) => m.userId === userId),
      refusal: refuse(others, recorded),
    };
  };
  /** Our own record, its audit row and the open setup window are saved together. */
  const save = async (auditId: string, enrol: boolean): Promise<ProvisionResult> => {
    let recorded = true;
    try {
      await ctx.states.change({
        userId,
        next: (current) => ({
          roles: [role],
          sessionEpoch: current.sessionEpoch + 1,
          enrolmentOpenUntil: enrol ? ctx.enrolmentEnd() : null,
        }),
        entry: ctx.entry("member.provisioned", "member", userId, detail),
        auditId,
        also: enrol
          ? [ctx.entry("mfa.enrolment_opened", "user", userId, { reason: "provisioned" })]
          : [],
      });
    } catch {
      recorded = false;
    }
    return { status: "provisioned", userId, role, recorded, enrolmentOpen: recorded && enrol };
  };

  const before = await live();
  if (before.existing) {
    const { existing } = before;
    if (!existing.confirmed || !sameRoles(existing.roles, [role])) {
      throw new AppError("member_exists", "This user is already a member with another state");
    }
    const state = await ctx.states.get(userId);
    if (state && sameRoles(state.roles, [role])) {
      const enrolmentOpen = enrolmentIsOpen(state, ctx.clock.nowMs());
      return { status: "already_provisioned", userId, role, recorded: true, enrolmentOpen };
    }
    // Finish an interrupted run. A member added elsewhere is never adopted.
    if (state?.roles.length || !(await wasRequested(ctx, userId, role))) {
      throw new AppError("unexpected_member", "This member was not added by these commands");
    }
    if (before.refusal) throw before.refusal;
    return save(ctx.newAuditId(), !existing.mfa);
  }
  if (before.refusal) throw before.refusal;

  // One member change at a time, so two commands cannot both find the place of the owner empty.
  const [resultId, failedId] = [ctx.newAuditId(), ctx.newAuditId()];
  const guard = await readMemberGuard(ctx.lock);
  const busy = () =>
    new AppError("change_in_progress", "Another member change is running. Try again in 2 minutes");
  if (await memberChangeRunning(ctx.lock, guard, ctx.clock.nowMs())) throw busy();
  try {
    await claimMemberGuard(
      ctx.lock,
      {
        version: (guard?.version ?? 0) + 1,
        at: ctx.clock.nowIso(),
        results: [resultId, failedId],
      },
      [ctx.audit.appendOp(ctx.entry("member.provisioned.requested", "member", userId, detail))],
    );
  } catch (error) {
    if (isStoreError(error) && error.code === "conflict") throw busy();
    throw error;
  }
  try {
    // Read again: another change may have finished just before the claim.
    const { refusal } = await live();
    if (refusal) throw refusal;
    await deps.members.addMember({ userId, roles: [role] });
  } catch (error) {
    // An unknown outcome stays unfinished: neither result would be true.
    if ((error as { code?: unknown }).code !== "unknown_outcome") {
      const entry = ctx.entry("member.provisioned", "member", userId, detail);
      await ctx.audit.append({ ...entry, outcome: "failed" }, failedId).catch(() => undefined);
    }
    throw error;
  }
  return save(resultId, true);
}

/** There is one owner, in the team and in our own record. */
const refuseSecondOwner: Refuse = (others, recorded) => {
  if (others.some((m) => m.roles.includes("owner"))) {
    return new AppError("owner_exists", "There is already an owner, and there is only ever one");
  }
  if ([...recorded.values()].some((state) => state?.roles.includes("owner"))) {
    return new AppError(
      "owner_exists",
      "The previous owner is still recorded. Use replace-owner with --previous-user-id",
    );
  }
  return null;
};

/** Adds the owner. There is never a second one, not even for recovery. */
export function provisionOwner(
  deps: MemberCommandDeps,
  input: { readonly userId: string | undefined },
): Promise<ProvisionResult> {
  return provision(deps, requireUserId(input.userId), "owner", refuseSecondOwner);
}

/**
 * After a total lockout: the owner has removed the old membership and created a new user in the
 * Console. The old account is closed in our record first, and only then is the new one added, so
 * there are never two. Running it again finishes an interrupted run.
 */
export async function replaceOwner(
  deps: MemberCommandDeps,
  input: { readonly userId: string | undefined; readonly previousUserId: string | undefined },
): Promise<ProvisionResult> {
  const userId = requireUserId(input.userId);
  const previous = requireUserId(input.previousUserId, "--previous-user-id");
  if (userId === previous) {
    throw new AppError("invalid", "The new owner needs a new user, not the previous one");
  }
  const ctx = context(deps);
  const recorded = await ctx.states.list();
  const state = recorded.get(previous);
  if (state === undefined) {
    throw new AppError("not_found", "The previous user ID is not recorded as a member");
  }
  if (state?.roles.length && !state.roles.includes("owner")) {
    throw new AppError("invalid", "The previous user ID is not the owner");
  }
  const live = await deps.members.listMemberships();
  if (live.some((m) => m.userId === previous)) {
    throw new AppError("owner_exists", "Remove the previous owner from the team in the Console");
  }
  if (live.some((m) => m.userId !== userId && m.roles.includes("owner"))) {
    throw new AppError("owner_exists", "There is already another owner in the team");
  }
  const mine = live.find((m) => m.userId === userId);
  if (mine && !sameRoles(mine.roles, ["owner"])) {
    throw new AppError("member_exists", "This user is already a member with another state");
  }
  if (state === null || state.roles.length > 0) {
    await ctx.states.change({
      userId: previous,
      next: (current) => ({
        roles: [],
        enrolmentOpenUntil: null,
        sessionEpoch: current.sessionEpoch + 1,
      }),
      entry: ctx.entry("member.removed", "member", previous, {
        fromRoles: ["owner"],
        toRoles: [],
        reason: "owner_replaced",
      }),
    });
  }
  return provisionOwner(deps, { userId });
}

export function provisionMember(
  deps: MemberCommandDeps,
  input: { readonly userId: string | undefined; readonly role: string | undefined },
): Promise<ProvisionResult> {
  const userId = requireUserId(input.userId);
  const role = input.role;
  if (!role || !isAdminRole(role) || role === "owner") {
    throw new AppError(
      "invalid",
      "--role must be administrator, content, support, reviewer or analyst",
    );
  }
  return provision(deps, userId, role, () => null);
}

/** Reopens enrolment for a known member who has not finished it. */
export async function openEnrolment(
  deps: MemberCommandDeps,
  input: { readonly userId: string | undefined },
): Promise<{ status: "opened" | "already_open"; userId: string }> {
  const userId = requireUserId(input.userId);
  const ctx = context(deps);
  const member = (await deps.members.listMemberships({ userId })).find((m) => m.userId === userId);
  if (!member) throw new AppError("not_found", "This user is not a member");
  const state = await ctx.states.get(userId);
  if (!member.confirmed || !state?.roles.length || !sameRoles(state.roles, member.roles)) {
    throw new AppError("unexpected_member", "This membership does not match our own record");
  }
  if (member.mfa) {
    throw new AppError("already_enrolled", "This member already has an authenticator");
  }
  if (enrolmentIsOpen(state, ctx.clock.nowMs())) return { status: "already_open", userId };
  await ctx.states.change({
    userId,
    next: () => ({ authenticator: false, enrolmentOpenUntil: ctx.enrolmentEnd() }),
    entry: ctx.entry("mfa.enrolment_opened", "user", userId, { reason: "reopened" }),
  });
  return { status: "opened", userId };
}

/** Compares the live members with our own record. Returns counts, codes and user IDs only. */
export async function checkMembers(deps: MemberCommandDeps): Promise<MemberCheck> {
  const ctx = context(deps);
  const live = await deps.members.listMemberships();
  const recorded = await ctx.states.list();
  const failures: MemberFinding[] = [];
  const warnings: MemberFinding[] = [];

  const owners = live.filter(confirmedOwner).length;
  if (owners === 0) failures.push({ code: "no_confirmed_owner" });
  const recordedOwners = [...recorded.values()].filter((s) => s?.roles.includes("owner")).length;
  const liveOwners = live.filter((m) => m.roles.includes("owner")).length;
  if (Math.max(liveOwners, recordedOwners) > MAX_OWNERS) {
    failures.push({ code: "too_many_owners" });
  }
  for (const member of [...live].sort((a, b) => a.userId.localeCompare(b.userId))) {
    // An ID that is not a plain code is not printed.
    const who = USER_ID.test(member.userId) ? { userId: member.userId } : {};
    if (member.roles.length === 0 || !member.roles.every(isAdminRole)) {
      failures.push({ code: "unknown_role", ...who });
    }
    if (!member.confirmed) failures.push({ code: "unconfirmed_member", ...who });
    const state = recorded.get(member.userId);
    if (state === null) {
      failures.push({ code: "member_state_invalid", ...who });
    } else if (!state || state.roles.length === 0) {
      failures.push({ code: "unexpected_member", ...who });
    } else if (!sameRoles(state.roles, member.roles)) {
      failures.push({ code: "unexpected_role", ...who });
    }
    if (!member.mfa) warnings.push({ code: "member_without_mfa", ...who });
  }
  const present = new Set(live.map((m) => m.userId));
  for (const [userId, state] of recorded) {
    if (present.has(userId)) continue;
    if (state === null) failures.push({ code: "member_state_invalid", userId });
    else if (state.roles.length > 0) failures.push({ code: "member_missing", userId });
  }
  return {
    ok: failures.length === 0,
    memberCount: live.length,
    ownerCount: owners,
    failures,
    warnings,
  };
}
