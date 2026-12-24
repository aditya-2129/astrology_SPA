import { ADMIN_ROLES, ADMIN_TEAM_ID } from "@arthaveda/core";
import type { TeamDefinition } from "@arthaveda/database";

/** The list lives in core with the capability map, so there is only one. */
export const ADMIN_TEAM_ROLES = ADMIN_ROLES;

export const ADMIN_TEAM: TeamDefinition & { readonly members: readonly string[] } = {
  id: ADMIN_TEAM_ID,
  name: "ArthaVeda administrators",
  roles: [...ADMIN_TEAM_ROLES],
  members: [],
};

export function toTeamDefinition(
  team: TeamDefinition & { readonly members?: readonly string[] },
): TeamDefinition {
  return {
    id: team.id,
    name: team.name,
    roles: [...team.roles],
  };
}

export function validateTeamDefinition(
  team: TeamDefinition & { readonly members?: readonly string[] },
): string[] {
  const issues: string[] = [];
  if (team.id !== ADMIN_TEAM_ID) {
    issues.push(`Unexpected admin team ID "${team.id}"`);
  }
  if (team.members && team.members.length > 0) {
    issues.push(`Admin team "${team.id}" must name no members in the repository`);
  }
  const expected = [...ADMIN_TEAM_ROLES].sort().join(",");
  const actual = [...team.roles].sort().join(",");
  if (actual !== expected) {
    issues.push(`Admin team roles mismatch: expected [${expected}], got [${actual}]`);
  }
  return issues;
}
