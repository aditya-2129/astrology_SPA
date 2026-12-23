import type { TeamDefinition } from "@arthaveda/database";

export const ADMIN_TEAM_ROLES = [
  "owner",
  "administrator",
  "content",
  "support",
  "reviewer",
  "analyst",
] as const;

export const ADMIN_TEAM: TeamDefinition & { readonly members: readonly string[] } = {
  id: "arthaveda-admins",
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
  if (team.id !== "arthaveda-admins") {
    issues.push(`Unexpected admin team ID "${team.id}"`);
  }
  if (team.members && team.members.length > 0) {
    issues.push(`Admin team "${team.id}" must have no members in Phase 02`);
  }
  const expected = [...ADMIN_TEAM_ROLES].sort().join(",");
  const actual = [...team.roles].sort().join(",");
  if (actual !== expected) {
    issues.push(`Admin team roles mismatch: expected [${expected}], got [${actual}]`);
  }
  return issues;
}
