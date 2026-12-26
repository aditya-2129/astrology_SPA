/** Made-up admin team, a seeded store and a browser-like client for the admin API. */
import { createHash } from "node:crypto";
import {
  createFieldCipher,
  createFixedClock,
  createSeededIdSource,
  type IdentityPort,
} from "@arthaveda/core";
import { createRuntime, handleAdmin, type AdminRouteName } from "@arthaveda/admin";
import {
  SIMULATED_ACCOUNTS,
  simulatedCode,
  simulatedEmail,
  simulatedPassword,
  type SimulatedAccount,
} from "@arthaveda/admin/simulated-accounts";
import type { MemoryRowStore, PersonalKeys, RowStore } from "@arthaveda/database";
import { SimulatedIdentity } from "../../packages/admin/src/simulated/identity.ts";
import { recordSimulatedMember } from "../../scripts/admin-sim-members.ts";
import { NOW, fixture } from "./config-fixture.ts";
import { filesOf } from "./pdf-fixture.ts";

export const SEED = "made-up-test-seed-0001";
export const ORIGIN = "http://127.0.0.1:3187";

let keys = 0;
export const key = () => `admin-request-${String((keys += 1)).padStart(8, "0")}`;

/** Made up for the tests. */
export const KEYS: PersonalKeys = {
  cipher: createFieldCipher(new Map([[1, Buffer.alloc(32, 1)]])),
  lookupKey: Buffer.alloc(32, 2),
};

export interface AdminFixtureOptions {
  /** Account names to make members of. Defaults to every account with a role. */
  readonly team?: readonly string[];
  readonly store?: Parameters<typeof fixture>[0];
  readonly identityTimeoutMs?: number;
  readonly wrapIdentity?: (identity: SimulatedIdentity) => IdentityPort;
  readonly wrapStore?: (store: MemoryRowStore) => RowStore;
}

export async function adminFixture(options: AdminFixtureOptions = {}) {
  const base = await fixture(options.store ?? {});
  const clock = createFixedClock(NOW);
  const identity = new SimulatedIdentity({
    seed: SEED,
    clock,
    ids: createSeededIdSource("identity"),
  });
  if (options.team) {
    identity.members = identity.members.filter((m) =>
      options.team!.includes(m.userId.replace("sim-", "")),
    );
  }
  for (const account of SIMULATED_ACCOUNTS) {
    if (!identity.members.some((m) => m.userId === account.userId)) continue;
    await recordSimulatedMember(base.store, account, clock.nowIso());
  }

  const logs: string[] = [];
  const slept: number[] = [];
  const runtimeFor = (
    address = "203.0.113.7",
    store?: RowStore,
    keys: PersonalKeys | null = KEYS,
  ) =>
    createRuntime({
      mode: "simulated",
      identity: options.wrapIdentity?.(identity) ?? identity,
      store: store ?? options.wrapStore?.(base.store) ?? base.store,
      keys,
      files: filesOf(base.store),
      secret: createHash("sha256").update("test-cookie-key").digest(),
      origin: ORIGIN,
      clientAddress: address,
      clock,
      // Random, as in production: two instances must not repeat each other's row IDs.
      logger: { write: (entry) => void logs.push(JSON.stringify(entry)) },
      sleep: async (ms) => {
        slept.push(ms);
      },
      ...(options.identityTimeoutMs ? { identityTimeoutMs: options.identityTimeoutMs } : {}),
    });
  const runtime = runtimeFor();

  const auditRows = () => Object.values(base.store.snapshot().tables.audit_logs ?? {});
  /** Moves past the current code, so the next one has not been used. */
  const nextCode = (name: string) => {
    clock.advanceSeconds(30);
    return simulatedCode(SEED, name, clock.nowMs());
  };
  return { ...base, clock, identity, runtime, runtimeFor, logs, slept, auditRows, nextCode };
}

export type AdminFixture = Awaited<ReturnType<typeof adminFixture>>;

export interface Answer {
  readonly status: number;
  readonly ok: boolean;
  readonly code: string | undefined;
  readonly data: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  readonly body: Record<string, unknown>;
  readonly headers: Headers;
}

export interface CallOptions {
  readonly body?: unknown;
  /** Path under /api/admin, when it differs from the route name (ids and queries). */
  readonly path?: string;
  readonly headers?: Record<string, string | null>;
  readonly raw?: string;
}

export class Browser {
  readonly cookies = new Map<string, string>();
  readonly fixture: AdminFixture;
  runtime: AdminFixture["runtime"];

  constructor(fixture: AdminFixture, runtime = fixture.runtime) {
    this.fixture = fixture;
    this.runtime = runtime;
  }

  request(route: AdminRouteName, options: CallOptions = {}): Request {
    const [method, pattern] = route.split(" ") as [string, string];
    const headers = new Headers({ host: "127.0.0.1:3187" });
    if (method !== "GET") {
      headers.set("origin", ORIGIN);
      headers.set("sec-fetch-site", "same-origin");
      headers.set("content-type", "application/json");
      headers.set("x-arthaveda-admin", "1");
    }
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    if (cookie) headers.set("cookie", cookie);
    for (const [name, value] of Object.entries(options.headers ?? {})) {
      if (value === null) headers.delete(name);
      else headers.set(name, value);
    }
    const body = options.raw ?? (method === "GET" ? undefined : JSON.stringify(options.body ?? {}));
    return new Request(`${ORIGIN}/api/admin/${options.path ?? pattern}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body }),
    });
  }

  async call(route: AdminRouteName, options: CallOptions = {}): Promise<Answer> {
    const response = await handleAdmin(route, this.request(route, options), {
      runtime: this.runtime,
    });
    this.keep(response.headers);
    const body = (await response.json()) as Record<string, unknown>;
    return {
      status: response.status,
      ok: body.ok === true,
      code: body.code as string | undefined,
      data: body.data,
      body,
      headers: response.headers,
    };
  }

  keep(headers: Headers): void {
    for (const header of headers.getSetCookie()) {
      const [pair] = header.split(";") as [string];
      const name = pair.slice(0, pair.indexOf("="));
      const value = pair.slice(pair.indexOf("=") + 1);
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
  }

  password(name: string, password = simulatedPassword(SEED, name)) {
    return this.call("POST session", { body: { email: simulatedEmail(name), password } });
  }

  verify(code: string, factor: "totp" | "recovery" = "totp") {
    return this.call("POST session/verify", { body: { factor, code } });
  }

  /** Password then a fresh authenticator code. */
  async signIn(name: string): Promise<this> {
    const first = await this.password(name);
    if (!first.ok) throw new Error(`password step for ${name}: ${first.code}`);
    const second = await this.verify(this.fixture.nextCode(name));
    if (!second.ok) throw new Error(`code step for ${name}: ${second.code}`);
    return this;
  }

  confirm(name: string) {
    return this.call("POST session/confirm", { body: { code: this.fixture.nextCode(name) } });
  }
}

export const signedIn = (fixture: AdminFixture, name: string) => new Browser(fixture).signIn(name);

export const account = (name: string): SimulatedAccount =>
  SIMULATED_ACCOUNTS.find((a) => a.name === name)!;
