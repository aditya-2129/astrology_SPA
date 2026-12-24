/**
 * An identity service held in memory that behaves as section 1 of the implementation plan
 * describes Appwrite. It is not evidence about Appwrite itself.
 */
import {
  ADMIN_TEAM_ID,
  IdentityError,
  defaultClock,
  defaultIdSource,
  type AdminMembership,
  type Clock,
  type IdSource,
  type IdentityPort,
  type IdentitySession,
  type SessionIdentity,
} from "@arthaveda/core";
import {
  SIMULATED_ACCOUNTS,
  simulatedAuthenticatorSecret,
  simulatedEmail,
  simulatedPassword,
  simulatedRecoveryCodes,
  type SimulatedAccount,
} from "./accounts.ts";
import { base32Decode, totpAt, totpStep } from "./totp.ts";

/** Also the key the running state is kept under, so a second module copy finds it. */
export const SIMULATED_MARKER = "arthaveda-simulated-identity";

const RECENT_CHALLENGE_MS = 10 * 60 * 1000;

export interface SimulatedUser {
  readonly id: string;
  readonly email: string;
  readonly password: string;
  enabled: boolean;
  mfa: boolean;
  totp: { secret: string; verified: boolean } | null;
  recoveryCodes: Set<string>;
  /** Time steps whose code was already used. */
  usedSteps: Set<number>;
  generation: number;
}

export interface SimulatedSession {
  id: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  factors: string[];
  mfaUpdatedAt: string | null;
}

export type SimulatedFault = "unreachable" | "slow" | "shape" | "unknown_outcome";

export interface SimulatedIdentityOptions {
  readonly seed: string;
  readonly clock?: Clock;
  readonly ids?: IdSource;
  readonly accounts?: readonly SimulatedAccount[];
  /** The team as it stands. Defaults to the accounts that have a role. */
  readonly members?: readonly AdminMembership[];
}

export class SimulatedIdentity implements IdentityPort {
  readonly users = new Map<string, SimulatedUser>();
  /** By session secret. */
  readonly sessions = new Map<string, SimulatedSession>();
  members: AdminMembership[];
  /** Applies to every call while set. */
  fault: SimulatedFault | null = null;
  private readonly seed: string;
  private readonly clock: Clock;
  private readonly ids: IdSource;

  constructor(options: SimulatedIdentityOptions) {
    this.seed = options.seed;
    this.clock = options.clock ?? defaultClock;
    this.ids = options.ids ?? defaultIdSource;
    const accounts = options.accounts ?? SIMULATED_ACCOUNTS;
    for (const account of accounts) this.addUser(account);
    this.members = structuredClone([
      ...(options.members ??
        accounts.filter((a) => a.role !== null).map((a) => this.membershipOf(a))),
    ]);
  }

  addUser(account: SimulatedAccount): void {
    const { userId, enrolled } = account;
    this.users.set(userId, {
      id: userId,
      email: simulatedEmail(account.name),
      password: simulatedPassword(this.seed, account.name),
      enabled: true,
      mfa: enrolled,
      totp: enrolled
        ? { secret: simulatedAuthenticatorSecret(this.seed, userId), verified: true }
        : null,
      recoveryCodes: new Set(enrolled ? simulatedRecoveryCodes(this.seed, userId) : []),
      usedSteps: new Set(),
      generation: 0,
    });
  }

  membershipOf(account: SimulatedAccount): AdminMembership {
    return {
      id: `mem-${account.name}`,
      userId: account.userId,
      teamId: ADMIN_TEAM_ID,
      confirmed: account.confirmed,
      mfa: account.enrolled,
      roles: account.role === null ? [] : [account.role],
      displayName: `Made-up ${account.name}`,
    };
  }

  private async faulted<T>(write: boolean, run: () => T): Promise<T> {
    if (this.fault === "unreachable") throw new IdentityError("unavailable");
    if (this.fault === "slow") await new Promise(() => undefined);
    if (this.fault === "shape") return { unexpected: true } as T;
    const value = run();
    // The change happened, but the answer was lost.
    if (write && this.fault === "unknown_outcome") throw new IdentityError("unknown_outcome");
    return value;
  }

  private enforced(user: SimulatedUser): boolean {
    return user.mfa && user.totp?.verified === true;
  }

  private resolve(secret: string) {
    const session = this.sessions.get(secret);
    const user = session && this.users.get(session.userId);
    if (!session || !user?.enabled || Date.parse(session.expiresAt) <= this.clock.nowMs()) {
      throw new IdentityError("session_invalid");
    }
    return { session, user };
  }

  /** Refused while a second factor is still owed. */
  private complete(secret: string) {
    const found = this.resolve(secret);
    if (this.enforced(found.user) && found.session.mfaUpdatedAt === null) {
      throw new IdentityError("more_factors_required");
    }
    return found;
  }

  private recent(secret: string) {
    const found = this.complete(secret);
    const passed = Date.parse(found.session.mfaUpdatedAt ?? "");
    if (!(this.clock.nowMs() - passed < RECENT_CHALLENGE_MS)) {
      throw new IdentityError("challenge_required");
    }
    return found;
  }

  private useTotp(user: SimulatedUser, code: string): void {
    const now = totpStep(this.clock.nowMs());
    const secret = base32Decode(user.totp!.secret);
    const step = [now, now - 1, now + 1].find((s) => totpAt(secret, s) === code);
    if (step === undefined || user.usedSteps.has(step)) throw new IdentityError("invalid_code");
    user.usedSteps.add(step);
  }

  private dropSessions(userId: string, except?: string): void {
    for (const [secret, session] of this.sessions) {
      if (session.userId === userId && secret !== except) this.sessions.delete(secret);
    }
  }

  private requireOwner(userId: string): void {
    const own = this.members.find((m) => m.userId === userId);
    if (!own?.confirmed || !own.roles.includes("owner")) throw new IdentityError("not_permitted");
  }

  private view(session: SimulatedSession): IdentitySession {
    return { ...session, factors: [...session.factors] };
  }

  createPasswordSession(input: { email: string; password: string; durationSeconds: number }) {
    return this.faulted(false, () => {
      const email = input.email.toLowerCase();
      const user = [...this.users.values()].find((u) => u.email === email);
      if (!user?.enabled || user.password !== input.password) {
        throw new IdentityError("invalid_credentials");
      }
      const now = this.clock.nowIso();
      const session: SimulatedSession = {
        id: `ses_${this.ids.randomHex(10)}`,
        userId: user.id,
        createdAt: now,
        expiresAt: new Date(Date.parse(now) + input.durationSeconds * 1000).toISOString(),
        factors: ["password"],
        mfaUpdatedAt: null,
      };
      const secret = this.ids.randomHex(32);
      this.sessions.set(secret, session);
      return { session: this.view(session), secret };
    });
  }

  listMemberships(filter?: { userId: string }) {
    return this.faulted(false, () =>
      structuredClone(
        filter ? this.members.filter((m) => m.userId === filter.userId) : this.members,
      ),
    );
  }

  deleteUserSessions(userId: string) {
    return this.faulted(true, () => this.dropSessions(userId));
  }

  forSession(secret: string): SessionIdentity {
    const read = <T>(run: () => T) => this.faulted(false, run);
    const write = <T>(run: () => T) => this.faulted(true, run);
    return {
      current: () =>
        read(() => {
          const { session, user } = this.complete(secret);
          return {
            session: this.view(session),
            user: { id: user.id, enabled: user.enabled, mfa: user.mfa },
          };
        }),
      factors: () =>
        read(() => {
          const { user } = this.resolve(secret);
          return { totp: user.totp?.verified === true, recoveryCode: user.recoveryCodes.size > 0 };
        }),
      startAuthenticator: () =>
        write(() => {
          const { user } = this.complete(secret);
          if (user.totp?.verified) throw new IdentityError("refused");
          user.generation += 1;
          const setupKey = simulatedAuthenticatorSecret(this.seed, user.id, user.generation);
          user.totp = { secret: setupKey, verified: false };
          return {
            setupKey,
            uri: `otpauth://totp/ArthaVeda%20simulated:${user.id}?secret=${setupKey}&issuer=ArthaVeda%20simulated`,
          };
        }),
      // Verifying a new authenticator does not count as passing a challenge.
      confirmAuthenticator: (code) =>
        write(() => {
          const { user } = this.complete(secret);
          if (!user.totp) throw new IdentityError("not_found");
          this.useTotp(user, code);
          user.totp.verified = true;
        }),
      removeAuthenticator: () =>
        write(() => {
          const { user } = this.recent(secret);
          user.totp = null;
          user.mfa = false;
          user.usedSteps.clear();
          this.setMfaFlag(user.id, false);
        }),
      enableMfa: () =>
        write(() => {
          const { user } = this.resolve(secret);
          user.mfa = true;
          if (user.totp?.verified) this.setMfaFlag(user.id, true);
        }),
      completeChallenge: (factor, code) =>
        write(() => {
          const { session, user } = this.resolve(secret);
          if (factor === "totp") {
            if (!user.totp?.verified) throw new IdentityError("invalid_code");
            this.useTotp(user, code);
          } else if (!user.recoveryCodes.delete(code)) {
            throw new IdentityError("invalid_code");
          }
          const name = factor === "totp" ? "totp" : "recoverycode";
          if (!session.factors.includes(name)) session.factors.push(name);
          session.mfaUpdatedAt = this.clock.nowIso();
        }),
      createRecoveryCodes: () =>
        write(() => {
          const { user } = this.complete(secret);
          if (user.recoveryCodes.size > 0) throw new IdentityError("refused");
          return this.newRecoveryCodes(user);
        }),
      replaceRecoveryCodes: () => write(() => this.newRecoveryCodes(this.recent(secret).user)),
      setMemberRoles: (membershipId, roles) =>
        write(() => {
          this.requireOwner(this.complete(secret).user.id);
          const at = this.members.findIndex((m) => m.id === membershipId);
          if (at < 0) throw new IdentityError("not_found");
          this.members[at] = { ...this.members[at]!, roles: [...roles] };
        }),
      removeMember: (membershipId) =>
        write(() => {
          this.requireOwner(this.complete(secret).user.id);
          const at = this.members.findIndex((m) => m.id === membershipId);
          if (at < 0) throw new IdentityError("not_found");
          this.members.splice(at, 1);
        }),
      signOut: (scope) =>
        write(() => {
          const session = this.sessions.get(secret);
          if (!session) throw new IdentityError("session_invalid");
          if (scope === "current") this.sessions.delete(secret);
          else this.dropSessions(session.userId, secret);
        }),
    };
  }

  private newRecoveryCodes(user: SimulatedUser): string[] {
    user.generation += 1;
    const codes = simulatedRecoveryCodes(this.seed, user.id, user.generation);
    user.recoveryCodes = new Set(codes);
    return codes;
  }

  private setMfaFlag(userId: string, mfa: boolean): void {
    this.members = this.members.map((m) => (m.userId === userId ? { ...m, mfa } : m));
  }
}
