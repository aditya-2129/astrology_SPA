/** Everything a request needs, passed in so tests control the clock, IDs, identity and store. */
import {
  IDENTITY_TIMEOUT_MS,
  IdentityError,
  createLogger,
  defaultClock,
  defaultIdSource,
  type Clock,
  type IdSource,
  type IdentityErrorCode,
  type IdentityPort,
  type Logger,
  type SessionIdentity,
} from "@arthaveda/core";
import {
  createAdminMemberRepository,
  createAuditRepository,
  scopedStore,
  type FileStore,
  type PersonalKeys,
  type RowStore,
} from "@arthaveda/database";

export type AdminMode = "simulated" | "appwrite";

export interface AdminRuntime {
  readonly wakeReports?: (() => Promise<void>) | undefined;
  readonly mode: AdminMode;
  readonly identity: IdentityPort;
  readonly store: RowStore;
  /** Opens saved reports. Null: this website has no key for them, and everything else works. */
  readonly keys: PersonalKeys | null;
  /** The PDFs of the reports. */
  readonly files: FileStore | null;
  /** Keys for cookies and attempt counters are derived from this. */
  readonly secret: Buffer;
  /** The only origin that may send changes. */
  readonly origin: string;
  readonly clientAddress: string;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly logger: Logger;
  readonly sleep: (ms: number) => Promise<void>;
}

export type RuntimeInput = Pick<AdminRuntime, "mode" | "identity" | "store" | "secret" | "origin"> &
  Partial<
    Pick<
      AdminRuntime,
      "wakeReports" | "keys" | "files" | "clientAddress" | "clock" | "ids" | "logger" | "sleep"
    >
  > & {
    readonly identityTimeoutMs?: number;
  };

function within<T>(run: Promise<T>, ms: number, code: IdentityErrorCode): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new IdentityError(code)), ms);
  });
  return Promise.race([run, late]).finally(() => clearTimeout(timer));
}

/**
 * A slow identity service counts as no answer. A change that timed out may still happen, so it
 * is reported as unknown rather than failed.
 */
function timed(port: IdentityPort, ms: number): IdentityPort {
  const read = <T>(run: Promise<T>) => within(run, ms, "unavailable");
  const write = <T>(run: Promise<T>) => within(run, ms, "unknown_outcome");
  return {
    createPasswordSession: (input) => read(port.createPasswordSession(input)),
    listMemberships: (filter) => read(port.listMemberships(filter)),
    deleteUserSessions: (userId) => write(port.deleteUserSessions(userId)),
    forSession(secret): SessionIdentity {
      const s = port.forSession(secret);
      return {
        current: () => read(s.current()),
        factors: () => read(s.factors()),
        startAuthenticator: () => write(s.startAuthenticator()),
        confirmAuthenticator: (code) => write(s.confirmAuthenticator(code)),
        removeAuthenticator: () => write(s.removeAuthenticator()),
        enableMfa: () => write(s.enableMfa()),
        completeChallenge: (factor, code) => write(s.completeChallenge(factor, code)),
        createRecoveryCodes: () => write(s.createRecoveryCodes()),
        replaceRecoveryCodes: () => write(s.replaceRecoveryCodes()),
        setMemberRoles: (id, roles) => write(s.setMemberRoles(id, roles)),
        removeMember: (id) => write(s.removeMember(id)),
        signOut: (scope) => write(s.signOut(scope)),
      };
    },
  };
}

export function createRuntime(input: RuntimeInput): AdminRuntime {
  return {
    mode: input.mode,
    wakeReports: input.wakeReports,
    identity: timed(input.identity, input.identityTimeoutMs ?? IDENTITY_TIMEOUT_MS),
    store: input.store,
    keys: input.keys ?? null,
    files: input.files ?? null,
    secret: input.secret,
    origin: input.origin,
    clientAddress: input.clientAddress ?? "unknown",
    clock: input.clock ?? defaultClock,
    ids: input.ids ?? defaultIdSource,
    logger: input.logger ?? createLogger(),
    sleep: input.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms))),
  };
}

export function auditOf(runtime: AdminRuntime) {
  return createAuditRepository({
    store: scopedStore(runtime.store, "admin_security"),
    clock: runtime.clock,
    ids: runtime.ids,
  });
}

/** Who has admin access now. The audit log is never asked. */
export function membersOf(runtime: AdminRuntime) {
  return createAdminMemberRepository({
    store: scopedStore(runtime.store, "admin_members"),
    clock: runtime.clock,
    ids: runtime.ids,
    onRefused: () =>
      runtime.logger.write({
        time: runtime.clock.nowIso(),
        level: "error",
        event: "admin",
        code: "member_state_refused",
      }),
  });
}

export const securityStore = (runtime: AdminRuntime) =>
  scopedStore(runtime.store, "admin_security");

export const configStore = (runtime: AdminRuntime) => scopedStore(runtime.store, "config_admin");

export function logCode(runtime: AdminRuntime, code: string, requestId: string): void {
  runtime.logger.write({
    time: runtime.clock.nowIso(),
    level: "error",
    event: "admin",
    code,
    requestId,
  });
}
