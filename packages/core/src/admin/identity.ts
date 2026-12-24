/** Identity contracts. See docs/phase-04/implementation-plan.md section 10. */

export const ADMIN_TEAM_ID = "arthaveda-admins";

export type IdentityErrorCode =
  | "invalid_credentials"
  | "more_factors_required"
  | "invalid_code"
  | "challenge_expired"
  | "challenge_required"
  | "session_invalid"
  | "not_permitted"
  /** A rule of the identity service itself, not about the person's role. */
  | "refused"
  | "not_found"
  | "unavailable"
  | "unknown_outcome";

/** Carries a code only, never a message from the identity provider. */
export class IdentityError extends Error {
  readonly code: IdentityErrorCode;

  constructor(code: IdentityErrorCode) {
    super(code);
    this.name = "IdentityError";
    this.code = code;
  }

  /** By name too: Next bundles pages and routes separately, and they share the simulated service. */
  static override [Symbol.hasInstance](value: unknown): boolean {
    return value instanceof Error && value.name === "IdentityError";
  }
}

export interface IdentitySession {
  readonly id: string;
  readonly userId: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly factors: readonly string[];
  readonly mfaUpdatedAt: string | null;
}

export interface IdentityUser {
  readonly id: string;
  readonly enabled: boolean;
  readonly mfa: boolean;
}

export interface AdminMembership {
  readonly id: string;
  readonly userId: string;
  readonly teamId: string;
  readonly confirmed: boolean;
  readonly mfa: boolean;
  readonly roles: readonly string[];
  readonly displayName: string;
}

export interface IdentityPort {
  // With the server key
  createPasswordSession(input: {
    email: string;
    password: string;
    durationSeconds: number;
  }): Promise<{ session: IdentitySession; secret: string }>;
  listMemberships(filter?: { userId: string }): Promise<readonly AdminMembership[]>;
  deleteUserSessions(userId: string): Promise<void>;
  // With the person's own session
  forSession(secret: string): SessionIdentity;
}

export interface SessionIdentity {
  current(): Promise<{ session: IdentitySession; user: IdentityUser }>;
  factors(): Promise<{ totp: boolean; recoveryCode: boolean }>;
  startAuthenticator(): Promise<{ setupKey: string; uri: string }>;
  confirmAuthenticator(code: string): Promise<void>;
  removeAuthenticator(): Promise<void>;
  enableMfa(): Promise<void>;
  completeChallenge(factor: "totp" | "recovery", code: string): Promise<void>;
  createRecoveryCodes(): Promise<readonly string[]>;
  replaceRecoveryCodes(): Promise<readonly string[]>;
  setMemberRoles(membershipId: string, roles: readonly string[]): Promise<void>;
  removeMember(membershipId: string): Promise<void>;
  signOut(scope: "current" | "others"): Promise<void>;
}

/** What the operator commands need, with the operator key. It cannot change or remove anyone. */
export interface MemberAdminPort {
  listMemberships(filter?: { userId: string }): Promise<readonly AdminMembership[]>;
  addMember(input: { userId: string; roles: readonly string[] }): Promise<AdminMembership>;
}
