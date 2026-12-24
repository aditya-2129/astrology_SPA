/** In-memory admin team members for the mock CLI and tests. Holds made-up IDs only. */
import {
  ADMIN_TEAM_ID,
  IdentityError,
  digest,
  type AdminMembership,
  type MemberAdminPort,
} from "@arthaveda/core";

export interface MemoryMemberOptions {
  readonly members?: readonly AdminMembership[];
  /** When given, only these users exist. */
  readonly users?: readonly string[];
}

export class MemoryMemberPort implements MemberAdminPort {
  private members: AdminMembership[];
  private readonly users: ReadonlySet<string> | null;
  public writeCount = 0;

  constructor(options: MemoryMemberOptions = {}) {
    this.members = structuredClone([...(options.members ?? [])]);
    this.users = options.users ? new Set(options.users) : null;
  }

  async listMemberships(filter?: { userId: string }): Promise<readonly AdminMembership[]> {
    const found = filter ? this.members.filter((m) => m.userId === filter.userId) : this.members;
    return structuredClone(found);
  }

  async addMember(input: { userId: string; roles: readonly string[] }): Promise<AdminMembership> {
    if (this.users && !this.users.has(input.userId)) throw new IdentityError("not_found");
    if (this.members.some((m) => m.userId === input.userId)) {
      throw new IdentityError("not_permitted");
    }
    const member: AdminMembership = {
      id: `mem_${digest(input.userId).slice(0, 20)}`,
      userId: input.userId,
      teamId: ADMIN_TEAM_ID,
      confirmed: true,
      mfa: false,
      roles: [...input.roles],
      displayName: "",
    };
    this.members.push(member);
    this.writeCount += 1;
    return structuredClone(member);
  }

  snapshot(): AdminMembership[] {
    return structuredClone(this.members);
  }
}
