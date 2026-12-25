/** Records a made-up member the way the operator commands and the app do. Mock data only. */
import { ENROLMENT_GRANT_SECONDS, addSecondsIso, createFixedClock } from "@arthaveda/core";
import { createAdminMemberRepository, type RowStore } from "@arthaveda/database";
import type { SimulatedAccount } from "@arthaveda/admin/simulated-accounts";

export async function recordSimulatedMember(
  store: RowStore,
  account: SimulatedAccount,
  nowIso: string,
): Promise<void> {
  if (account.role === null) return;
  const { userId, role, grant } = account;
  // An expired setup window was opened two hours ago.
  const at = grant === "expired" ? addSecondsIso(nowIso, -7_200) : nowIso;
  const base = { outcome: "success", requestId: "cli_simulated" } as const;
  const operator = { ...base, actorType: "service", actorId: "operator" } as const;
  const members = createAdminMemberRepository({ store, clock: createFixedClock(at) });
  await members.change({
    userId,
    next: () => ({
      roles: [role],
      enrolmentOpenUntil: grant === "none" ? null : addSecondsIso(at, ENROLMENT_GRANT_SECONDS),
    }),
    entry: {
      ...operator,
      actionCode: "member.provisioned",
      resourceType: "member",
      resourceId: userId,
      detail: { toRoles: [role] },
    },
    also:
      grant === "none"
        ? []
        : [
            {
              ...operator,
              actionCode: "mfa.enrolment_opened",
              resourceType: "user",
              resourceId: userId,
              detail: { reason: "provisioned" },
            },
          ],
  });
  if (!account.enrolled) return;
  await members.change({
    userId,
    next: () => ({ authenticator: true }),
    entry: {
      ...base,
      actorType: "admin",
      actorId: userId,
      actionCode: "mfa.enrolled",
      resourceType: "user",
      resourceId: userId,
    },
    also: [
      {
        ...base,
        actorType: "admin",
        actorId: userId,
        actionCode: "mfa.recovery_codes_created",
        resourceType: "user",
        resourceId: userId,
      },
    ],
  });
}
