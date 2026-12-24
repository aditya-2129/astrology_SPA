/**
 * Admin team members through the Appwrite Teams API with the operator key. Listing and adding
 * only. Tested with a stub; not yet verified against a hosted project.
 */
import { Query } from "node-appwrite";
import {
  ADMIN_TEAM_ID,
  IdentityError,
  type AdminMembership,
  type MemberAdminPort,
} from "@arthaveda/core";
import { mapAppwriteError } from "@arthaveda/database/appwrite";

interface TeamsLike {
  listMemberships(params: { teamId: string; queries?: string[] }): Promise<{
    memberships: Array<{
      $id: string;
      userId: string;
      teamId: string;
      confirm: boolean;
      mfa: boolean;
      roles: string[];
      userName: string;
    }>;
    total?: number;
  }>;
  createMembership(params: { teamId: string; roles: string[]; userId: string }): Promise<{
    $id: string;
    userId: string;
    teamId: string;
    confirm: boolean;
    mfa: boolean;
    roles: string[];
    userName: string;
  }>;
}

const PAGE = 100;

type Raw = Awaited<ReturnType<TeamsLike["createMembership"]>>;

const toMembership = (m: Raw): AdminMembership => ({
  id: m.$id,
  userId: m.userId,
  teamId: m.teamId,
  // Anything but an explicit true counts as no.
  confirmed: m.confirm === true,
  mfa: m.mfa === true,
  roles: Array.isArray(m.roles) ? m.roles.map(String) : [],
  displayName: String(m.userName ?? ""),
});

/** Keeps a code and drops the provider's message. */
function identityError(error: unknown, phase: "read" | "before_commit"): IdentityError {
  const { code } = mapAppwriteError(error, phase) as { code: string };
  if (code === "not_found") return new IdentityError("not_found");
  if (code === "unknown_outcome") return new IdentityError("unknown_outcome");
  if (code === "conflict" || code === "invalid") return new IdentityError("not_permitted");
  return new IdentityError("unavailable");
}

export function createHostedMemberPort(teams: TeamsLike): MemberAdminPort {
  return {
    async listMemberships(filter) {
      const out: AdminMembership[] = [];
      let cursor: string | undefined;
      for (;;) {
        const queries = [
          Query.limit(PAGE),
          ...(filter ? [Query.equal("userId", filter.userId)] : []),
          ...(cursor !== undefined ? [Query.cursorAfter(cursor)] : []),
        ];
        let page;
        try {
          page = await teams.listMemberships({ teamId: ADMIN_TEAM_ID, queries });
        } catch (error) {
          throw identityError(error, "read");
        }
        out.push(...page.memberships.map(toMembership));
        if (page.memberships.length < PAGE) return out;
        cursor = page.memberships[page.memberships.length - 1]!.$id;
      }
    },

    async addMember({ userId, roles }) {
      try {
        // With a server key the member is added at once, without an email.
        return toMembership(
          await teams.createMembership({ teamId: ADMIN_TEAM_ID, roles: [...roles], userId }),
        );
      } catch (error) {
        throw identityError(error, "before_commit");
      }
    },
  };
}
