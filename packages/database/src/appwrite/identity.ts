/**
 * The admin identity port on Appwrite. Errors keep a code and drop the provider's message.
 */
import {
  Account,
  AuthenticationFactor,
  AuthenticatorType,
  Client,
  Query,
  Teams,
  Users,
} from "node-appwrite";
import {
  ADMIN_TEAM_ID,
  IdentityError,
  type AdminMembership,
  type IdentityPort,
  type IdentitySession,
  type SessionIdentity,
} from "@arthaveda/core";

type Raw = Record<string, unknown>;

/** The calls used with the server key. */
export interface AppwriteServerSdk {
  createEmailPasswordSession(params: {
    email: string;
    password: string;
    duration: number;
  }): Promise<Raw>;
  listMemberships(params: { teamId: string; queries: string[] }): Promise<{ memberships: Raw[] }>;
  deleteUserSessions(params: { userId: string }): Promise<unknown>;
}

/** The calls made with the person's own session. */
export interface AppwriteSessionSdk {
  get(): Promise<Raw>;
  getSession(params: { sessionId: string }): Promise<Raw>;
  listSessions(): Promise<{ sessions: Raw[] }>;
  deleteSession(params: { sessionId: string }): Promise<unknown>;
  listMFAFactors(): Promise<Raw>;
  createMFAAuthenticator(params: { type: AuthenticatorType }): Promise<Raw>;
  updateMFAAuthenticator(params: { type: AuthenticatorType; otp: string }): Promise<unknown>;
  deleteMFAAuthenticator(params: { type: AuthenticatorType }): Promise<unknown>;
  updateMFA(params: { mfa: boolean }): Promise<unknown>;
  createMFAChallenge(params: { factor: AuthenticationFactor }): Promise<Raw>;
  updateMFAChallenge(params: { challengeId: string; otp: string }): Promise<unknown>;
  createMFARecoveryCodes(): Promise<Raw>;
  updateMFARecoveryCodes(): Promise<Raw>;
  updateMembership(params: {
    teamId: string;
    membershipId: string;
    roles: string[];
  }): Promise<unknown>;
  deleteMembership(params: { teamId: string; membershipId: string }): Promise<unknown>;
}

export interface AppwriteIdentitySdk {
  readonly server: AppwriteServerSdk;
  /** A new client every time: a session client is never shared between requests. */
  session(secret: string): AppwriteSessionSdk;
}

type Phase = "read" | "write";

const typeOf = (error: unknown): unknown => (error as { type?: unknown } | null)?.type;

/** Appwrite's own name for a refusal, for the server log. Never its message. */
function refusalName(error: unknown): string {
  const type = typeOf(error);
  return typeof type === "string" && /^[a-z0-9_]{1,60}$/.test(type) ? type : "unknown";
}

/** A definite no, as opposed to a lost answer. */
function isRefusal(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "number" && code >= 400 && code < 500 && code !== 408;
}

const LAST_FACTOR = "user_authenticator_last_factor";

function mapError(error: unknown, phase: Phase, onRefused: (type: string) => void): IdentityError {
  if (error instanceof IdentityError) return error;
  const { type, code } = (error ?? {}) as { type?: unknown; code?: unknown };
  switch (type) {
    case "user_more_factors_required":
      return new IdentityError("more_factors_required");
    case "user_invalid_token":
    case "user_invalid_code":
      return new IdentityError("invalid_code");
    case "user_challenge_required":
      return new IdentityError("challenge_required");
    case "user_token_expired":
    case "user_challenge_not_found":
      return new IdentityError("challenge_expired");
    // The server key lacks a scope: a setup fault, not the person's.
    case "general_unauthorized_scope":
      if (code !== 401) return new IdentityError("unavailable");
  }
  if (code === 401) return new IdentityError("session_invalid");
  if (code === 404) return new IdentityError("not_found");
  if (code === 403) return new IdentityError("not_permitted");
  // A rule of the service itself, which says nothing about the person's role.
  if (isRefusal(error) && code !== 429) {
    onRefused(refusalName(error));
    return new IdentityError("refused");
  }
  // A lost or failed write may still have happened.
  return new IdentityError(phase === "read" || code === 429 ? "unavailable" : "unknown_outcome");
}

function signInError(error: unknown): IdentityError {
  const { type } = (error ?? {}) as { type?: unknown };
  const refused =
    type === "user_invalid_credentials" ||
    type === "user_blocked" ||
    type === "user_password_mismatch" ||
    type === "general_argument_invalid";
  return new IdentityError(refused ? "invalid_credentials" : "unavailable");
}

const unexpected = () => new IdentityError("unavailable");

function text(value: unknown): string {
  if (typeof value !== "string" || value === "") throw unexpected();
  return value;
}

function toSession(raw: Raw): IdentitySession {
  if (!Array.isArray(raw.factors)) throw unexpected();
  return {
    id: text(raw.$id),
    userId: text(raw.userId),
    createdAt: text(raw.$createdAt),
    expiresAt: text(raw.expire),
    factors: raw.factors.map(String),
    mfaUpdatedAt:
      typeof raw.mfaUpdatedAt === "string" && raw.mfaUpdatedAt !== "" ? raw.mfaUpdatedAt : null,
  };
}

function toMembership(raw: Raw): AdminMembership {
  return {
    id: text(raw.$id),
    userId: text(raw.userId),
    teamId: text(raw.teamId),
    // Anything but an explicit true counts as no.
    confirmed: raw.confirm === true,
    mfa: raw.mfa === true,
    roles: Array.isArray(raw.roles) ? raw.roles.map(String) : [],
    displayName: typeof raw.userName === "string" ? raw.userName : "",
  };
}

function codesOf(raw: Raw): readonly string[] {
  if (!Array.isArray(raw.recoveryCodes) || raw.recoveryCodes.length === 0) throw unexpected();
  return raw.recoveryCodes.map(String);
}

const PAGE = 100;

export interface AppwriteIdentityOptions {
  /** Told Appwrite's name for a refusal the person's role does not explain. */
  readonly onRefused?: (type: string) => void;
}

export function createAppwriteIdentity(
  sdk: AppwriteIdentitySdk,
  { onRefused = () => undefined }: AppwriteIdentityOptions = {},
): IdentityPort {
  async function call<T>(phase: Phase, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      throw mapError(error, phase, onRefused);
    }
  }

  /** A call made with the server key. A refused key is a setup fault, never the person's session. */
  async function serverCall<T>(phase: Phase, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === 401) {
        throw new IdentityError("unavailable");
      }
      throw mapError(error, phase, onRefused);
    }
  }

  function forSession(secret: string): SessionIdentity {
    const client = () => sdk.session(secret);
    const totp = AuthenticatorType.Totp;
    return {
      current: () =>
        call("read", async () => {
          const api = client();
          const [user, session] = await Promise.all([
            api.get(),
            api.getSession({ sessionId: "current" }),
          ]);
          if (typeof user.status !== "boolean") throw unexpected();
          return {
            session: toSession(session),
            user: { id: text(user.$id), enabled: user.status, mfa: user.mfa === true },
          };
        }),
      factors: () =>
        call("read", async () => {
          const raw = await client().listMFAFactors();
          return { totp: raw.totp === true, recoveryCode: raw.recoveryCode === true };
        }),
      startAuthenticator: () =>
        call("write", async () => {
          const raw = await client().createMFAAuthenticator({ type: totp });
          return { setupKey: text(raw.secret), uri: text(raw.uri) };
        }),
      confirmAuthenticator: (otp) =>
        call("write", async () => {
          await client().updateMFAAuthenticator({ type: totp, otp });
        }),
      removeAuthenticator: () =>
        call("write", async () => {
          const api = client();
          try {
            await api.deleteMFAAuthenticator({ type: totp });
            return;
          } catch (error) {
            if (typeOf(error) !== LAST_FACTOR) throw error;
            onRefused(LAST_FACTOR);
          }
          // Appwrite keeps the last factor while its MFA switch is on, so it goes off first. That
          // opens nothing here: the guard needs the switch on, and our own record of a new
          // authenticator. Setting up the new one turns it on again.
          let off = false;
          try {
            await api.updateMFA({ mfa: false });
            off = true;
            await api.deleteMFAAuthenticator({ type: totp });
          } catch (error) {
            // The old authenticator may still be there. If this fails too, admin stays closed and
            // the next complete sign-in turns the switch on.
            if (off || !isRefusal(error)) await api.updateMFA({ mfa: true }).catch(() => undefined);
            throw error;
          }
        }),
      enableMfa: () =>
        call("write", async () => {
          await client().updateMFA({ mfa: true });
        }),
      completeChallenge: (factor, otp) =>
        call("write", async () => {
          const api = client();
          const challenge = await api.createMFAChallenge({
            factor:
              factor === "totp" ? AuthenticationFactor.Totp : AuthenticationFactor.Recoverycode,
          });
          await api.updateMFAChallenge({ challengeId: text(challenge.$id), otp });
        }),
      createRecoveryCodes: () =>
        call("write", async () => codesOf(await client().createMFARecoveryCodes())),
      replaceRecoveryCodes: () =>
        call("write", async () => codesOf(await client().updateMFARecoveryCodes())),
      setMemberRoles: (membershipId, roles) =>
        call("write", async () => {
          await client().updateMembership({
            teamId: ADMIN_TEAM_ID,
            membershipId,
            roles: [...roles],
          });
        }),
      removeMember: (membershipId) =>
        call("write", async () => {
          await client().deleteMembership({ teamId: ADMIN_TEAM_ID, membershipId });
        }),
      signOut: (scope) =>
        call("write", async () => {
          const api = client();
          if (scope === "current") {
            await api.deleteSession({ sessionId: "current" });
            return;
          }
          // The list's own `current` mark is not set for a session used this way.
          const [own, { sessions }] = await Promise.all([
            api.getSession({ sessionId: "current" }),
            api.listSessions(),
          ]);
          const ids = sessions.map((session) => text(session.$id));
          if (!ids.includes(text(own.$id))) throw unexpected();
          for (const sessionId of ids) {
            if (sessionId !== own.$id) await api.deleteSession({ sessionId });
          }
        }),
    };
  }

  return {
    async createPasswordSession({ email, password, durationSeconds }) {
      let raw: Raw;
      try {
        raw = await sdk.server.createEmailPasswordSession({
          email,
          password,
          duration: durationSeconds,
        });
      } catch (error) {
        throw signInError(error);
      }
      // The secret is only present when the call carried a server key.
      return { session: toSession(raw), secret: text(raw.secret) };
    },

    listMemberships: (filter) =>
      serverCall("read", async () => {
        const out: AdminMembership[] = [];
        let cursor: string | undefined;
        for (;;) {
          const page = await sdk.server.listMemberships({
            teamId: ADMIN_TEAM_ID,
            queries: [
              Query.limit(PAGE),
              ...(filter ? [Query.equal("userId", filter.userId)] : []),
              ...(cursor !== undefined ? [Query.cursorAfter(cursor)] : []),
            ],
          });
          if (!Array.isArray(page.memberships)) throw unexpected();
          out.push(...page.memberships.map(toMembership));
          if (page.memberships.length < PAGE) return out;
          cursor = String(page.memberships[page.memberships.length - 1]!.$id);
        }
      }),

    deleteUserSessions: (userId) =>
      serverCall("write", async () => {
        await sdk.server.deleteUserSessions({ userId });
      }),

    forSession,
  };
}

export function createAppwriteIdentityFromConfig(config: {
  readonly endpoint: string;
  readonly projectId: string;
  readonly apiKey: string;
  readonly onRefused?: (type: string) => void;
}): IdentityPort {
  const base = () => new Client().setEndpoint(config.endpoint).setProject(config.projectId);
  const server = base().setKey(config.apiKey);
  const account = new Account(server);
  const teams = new Teams(server);
  const users = new Users(server);
  const sdk: AppwriteIdentitySdk = {
    server: {
      createEmailPasswordSession: async (p) =>
        (await account.createEmailPasswordSession(p)) as unknown as Raw,
      listMemberships: async (p) =>
        (await teams.listMemberships(p)) as unknown as { memberships: Raw[] },
      deleteUserSessions: (p) => users.deleteSessions(p),
    },
    session(secret) {
      const client = base().setSession(secret);
      const own = new Account(client);
      const ownTeams = new Teams(client);
      return {
        get: async () => (await own.get()) as unknown as Raw,
        getSession: async (p) => (await own.getSession(p)) as unknown as Raw,
        listSessions: async () => (await own.listSessions()) as unknown as { sessions: Raw[] },
        deleteSession: (p) => own.deleteSession(p),
        listMFAFactors: async () => (await own.listMFAFactors()) as unknown as Raw,
        createMFAAuthenticator: async (p) =>
          (await own.createMFAAuthenticator(p)) as unknown as Raw,
        updateMFAAuthenticator: (p) => own.updateMFAAuthenticator(p),
        deleteMFAAuthenticator: (p) => own.deleteMFAAuthenticator(p),
        updateMFA: (p) => own.updateMFA(p),
        createMFAChallenge: async (p) => (await own.createMFAChallenge(p)) as unknown as Raw,
        updateMFAChallenge: (p) => own.updateMFAChallenge(p),
        createMFARecoveryCodes: async () => (await own.createMFARecoveryCodes()) as unknown as Raw,
        updateMFARecoveryCodes: async () => (await own.updateMFARecoveryCodes()) as unknown as Raw,
        updateMembership: (p) => ownTeams.updateMembership(p),
        deleteMembership: (p) => ownTeams.deleteMembership(p),
      };
    },
  };
  return createAppwriteIdentity(sdk, config.onRefused ? { onRefused: config.onRefused } : {});
}
