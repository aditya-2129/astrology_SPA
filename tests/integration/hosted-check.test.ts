import { Client } from "node-appwrite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoreError } from "@arthaveda/core";
import {
  ALL_TABLES,
  MemoryAdminStore,
  MemoryRowStore,
  type RowStore,
  type TableDefinition,
} from "@arthaveda/database";
import {
  runHostedChecks,
  runSignedInUserCheck,
  UNIQUE_PROBES,
  type AnonymousProbe,
  type CheckResult,
  type UserProbe,
} from "../../infrastructure/appwrite/src/check.ts";
import { runCli } from "../../infrastructure/appwrite/src/cli.ts";
import { createGatedHostedClients } from "../../infrastructure/appwrite/src/hosted/client.ts";

const ENV = {
  ARTHAVEDA_INFRA_ENDPOINT: "https://sgp.cloud.appwrite.io/v1",
  ARTHAVEDA_INFRA_PROJECT_ID: "proj-stub-1",
  ARTHAVEDA_INFRA_API_KEY: "stub-key-never-printed",
  ARTHAVEDA_INFRA_ALLOW: "apply",
};
const TARGET = ["--target", "hosted", "--project", "proj-stub-1"];
const RAW = "raw server text";

function throwing(code: number): () => Promise<never> {
  return async () => {
    throw Object.assign(new Error(RAW), { code });
  };
}

/** Behaves like a correctly locked project with no Functions deployed. */
function lockedAnonymous(overrides: Partial<AnonymousProbe> = {}): AnonymousProbe {
  return {
    getRow: throwing(401),
    listRows: throwing(401),
    createRow: throwing(401),
    listFiles: throwing(401),
    getFile: throwing(401),
    createFile: throwing(401),
    startFunction: throwing(404),
    ...overrides,
  };
}

function statusOf(results: readonly CheckResult[]): Record<string, string> {
  return Object.fromEntries(results.map((r) => [r.id, r.status]));
}

function find(results: readonly CheckResult[], id: string): CheckResult {
  return results.find((r) => r.id === id)!;
}

async function check(rows: RowStore, anonymous: AnonymousProbe = lockedAnonymous()) {
  return runHostedChecks({ rows, anonymous });
}

async function appliedProject(anonymous = lockedAnonymous()) {
  const admin = new MemoryAdminStore();
  const rows = new MemoryRowStore();
  const deps = {
    env: ENV,
    hostedClientFactory: async () => ({ admin, rows, anonymous }),
    pollIntervalMs: 0,
    retryDelayMs: 0,
  };
  const run = async (command: string, hash?: string) =>
    runCli([command, ...TARGET, ...(hash ? ["--plan-hash", hash] : [])], deps);
  const planHash = async () => String((await run("plan")).output.planHash);
  return { admin, rows, deps, run, planHash };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("hosted check command gate", () => {
  it("writes nothing without apply mode, a current plan hash and a complete schema", async () => {
    const project = await appliedProject();
    const beforeSchema = await project.run("check", await project.planHash());
    expect(beforeSchema.exitCode).toBe(1);

    await project.run("apply", await project.planHash());
    const writes = project.rows.writeCount;

    const stale = await project.run("check", "stale");
    expect(stale.exitCode).toBe(3);

    const readOnly = await runCli(["check", ...TARGET, "--plan-hash", await project.planHash()], {
      ...project.deps,
      env: { ...ENV, ARTHAVEDA_INFRA_ALLOW: "read" },
    });
    expect(readOnly.exitCode).toBe(3);
    expect(project.rows.writeCount).toBe(writes);
  });

  it("passes on a correct project and passes again on a repeat run", async () => {
    const project = await appliedProject();
    await project.run("apply", await project.planHash());
    const hash = await project.planHash();

    for (let run = 0; run < 2; run += 1) {
      const res = await project.run("check", hash);
      expect(res.output.checks).toEqual([
        { id: "H-05", status: "pass" },
        { id: "H-06", status: "pass" },
        { id: "H-06-function-start", status: "skipped", reason: "functions_not_deployed" },
        { id: "H-08", status: "pass" },
        { id: "H-09", status: "pass" },
        { id: "H-10", status: "pass" },
      ]);
      expect(res.exitCode).toBe(0);
      expect(JSON.stringify(res.output)).not.toContain(ENV.ARTHAVEDA_INFRA_API_KEY);
    }
  });

  it("never prints an unexpected error message", async () => {
    const project = await appliedProject();
    const res = await runCli(["check", ...TARGET], {
      ...project.deps,
      hostedClientFactory: async () => {
        throw new Error(RAW);
      },
    });
    expect(res.exitCode).toBe(1);
    expect(JSON.stringify(res.output)).not.toContain(RAW);
  });
});

describe("hosted checks find faults", () => {
  it("covers every unique index of the provisioned tables", () => {
    const expected = ALL_TABLES.filter((t) => t.phase === 2 || t.phase === 3).flatMap((t) =>
      t.indexes.filter((i) => i.type === "unique").map((i) => `${t.id}.${i.key}`),
    );
    expect(UNIQUE_PROBES.map((p) => `${p.table}.${p.index}`).sort()).toEqual(expected.sort());
  });

  it("H-05 fails for each missing unique index, also on a repeat run", async () => {
    for (const probe of UNIQUE_PROBES) {
      const tables: TableDefinition[] = ALL_TABLES.map((t) =>
        t.id === probe.table
          ? { ...t, indexes: t.indexes.filter((i) => i.key !== probe.index) }
          : t,
      );
      const rows = new MemoryRowStore({ tables });
      const reason = `duplicate_accepted:${probe.table}.${probe.index}`;
      expect(find(await check(rows), "H-05")).toMatchObject({ status: "fail", reason });
      expect(find(await check(rows), "H-05")).toMatchObject({ status: "fail", reason });
    }
  });

  it("H-06 fails when an outsider is let in or the answer is not a refusal", async () => {
    const cases: [Partial<AnonymousProbe>, string][] = [
      [{ getRow: async () => ({}) }, "not_refused:read:settings"],
      [{ listRows: async () => ({ rows: [] }) }, "not_refused:list:settings"],
      [{ createRow: throwing(409) }, "not_refused:create:settings"],
      [{ listFiles: throwing(500) }, "not_refused:file_list"],
      [{ getFile: throwing(404) }, "not_refused:file_read"],
      [{ createFile: throwing(400) }, "not_refused:file_create"],
    ];
    for (const [override, reason] of cases) {
      const results = await check(new MemoryRowStore(), lockedAnonymous(override));
      expect(find(results, "H-06")).toEqual({ id: "H-06", status: "fail", reason });
      expect(JSON.stringify(results)).not.toContain(RAW);
    }
  });

  it("H-06 accepts a hidden row for row reads only", async () => {
    const hidden = async () => {
      throw Object.assign(new Error(RAW), { code: 404, type: "row_not_found" });
    };
    const status = async (override: Partial<AnonymousProbe>) =>
      find(await check(new MemoryRowStore(), lockedAnonymous(override)), "H-06").status;
    expect(await status({ getRow: hidden })).toBe("pass");
    expect(await status({ listRows: hidden })).toBe("fail");
    expect(await status({ createRow: hidden })).toBe("fail");
    expect(await status({ getFile: hidden })).toBe("fail");
  });

  it("reports Function starts as pass, skipped or fail", async () => {
    const id = "H-06-function-start";
    const status = async (startFunction: AnonymousProbe["startFunction"]) =>
      find(await check(new MemoryRowStore(), lockedAnonymous({ startFunction })), id).status;
    expect(await status(throwing(401))).toBe("pass");
    expect(await status(throwing(404))).toBe("skipped");
    expect(await status(async () => ({}))).toBe("fail");
    expect(await status(throwing(500))).toBe("fail");
  });

  it("H-08 and H-10 fail when a transaction is not atomic", async () => {
    const inner = new MemoryRowStore();
    const results = await check({
      get: (table, id) => inner.get(table, id),
      list: (table, query) => inner.list(table, query),
      async commit(ops) {
        for (const op of ops) await inner.commit([op]);
      },
    });
    expect(find(results, "H-08")).toMatchObject({ status: "fail", reason: "partial_commit" });
    expect(find(results, "H-10")).toMatchObject({ status: "fail", reason: "partial_commit" });
  });

  it("H-09 fails when both claims win", async () => {
    const inner = new MemoryRowStore();
    const results = await check({
      get: (table, id) => inner.get(table, id),
      list: (table, query) => inner.list(table, query),
      commit: (ops) =>
        inner.commit(
          ops.map((op) =>
            op.kind === "increment" && op.table !== "usage_counters"
              ? { ...op, max: op.max + 100 }
              : op,
          ),
        ),
    });
    expect(find(results, "H-09")).toMatchObject({ status: "fail", reason: "winners_2:round_1" });
    expect(statusOf(results)["H-10"]).toBe("pass");
  });

  it("H-09 fails when the losing claim throws instead of returning nothing", async () => {
    const inner = new MemoryRowStore();
    const results = await check({
      get: (table, id) => inner.get(table, id),
      list: (table, query) => inner.list(table, query),
      async commit(ops) {
        try {
          await inner.commit(ops);
        } catch (error) {
          const isJobCas = ops[0]?.kind === "increment" && ops[0].table === "jobs";
          // A code the claim does not handle. It treats `limit` and `conflict` as a lost race.
          if (isJobCas) throw new StoreError("unavailable", RAW);
          throw error;
        }
      },
    });
    expect(find(results, "H-09")).toEqual({
      id: "H-09",
      status: "fail",
      reason: "request_failed",
      errorCode: "unavailable",
    });
    expect(JSON.stringify(results)).not.toContain(RAW);
  });
});

describe("signed-in user outside the team (H-07)", () => {
  const user = (overrides: Partial<UserProbe> = {}): UserProbe => ({
    ...lockedAnonymous(),
    identity: async () => ({ userId: "syn-user", teamIds: [] }),
    ...overrides,
  });

  async function seededRows() {
    const rows = new MemoryRowStore();
    await check(rows);
    return rows;
  }

  it("passes for a refused non-member and writes nothing", async () => {
    const rows = await seededRows();
    const writes = rows.writeCount;
    expect(statusOf(await runSignedInUserCheck(rows, user()))).toEqual({
      "H-07": "pass",
      "H-07-function-start": "skipped",
    });
    expect(rows.writeCount).toBe(writes);
  });

  it("fails on a dead session, an administrator or an allowed read", async () => {
    const rows = await seededRows();
    const reason = async (overrides: Partial<UserProbe>) =>
      (await runSignedInUserCheck(rows, user(overrides)))[0]!.reason;
    expect(await reason({ identity: throwing(401) })).toBe("session_not_valid");
    expect(
      await reason({
        identity: async () => ({ userId: "syn-user", teamIds: ["arthaveda-admins"] }),
      }),
    ).toBe("user_is_admin");
    expect(await reason({ listRows: async () => ({}) })).toBe("not_refused:list:settings");
  });

  it("needs a session in the environment", async () => {
    const project = await appliedProject();
    await project.run("apply", await project.planHash());
    const res = await project.run("check-user", await project.planHash());
    expect(res.exitCode).toBe(1);
    expect(res.output.code).toBe("invalid");
  });
});

describe("anonymous client", () => {
  it("sends no API key, while the migration client does", async () => {
    const keys: unknown[] = [];
    vi.spyOn(Client.prototype, "call").mockImplementation(async function (this: Client) {
      keys.push(this.headers["X-Appwrite-Key"]);
      return {};
    });
    const clients = await createGatedHostedClients({
      command: "plan",
      target: "hosted",
      project: ENV.ARTHAVEDA_INFRA_PROJECT_ID,
      env: ENV,
    });
    const { anonymous } = clients;
    await anonymous.getRow("products", "row");
    await anonymous.listRows("products");
    await anonymous.createRow("products", "row", { slug: "x" });
    await anonymous.listFiles();
    await anonymous.getFile("file");
    await anonymous.createFile("file");
    await anonymous.startFunction("report-engine");
    expect(keys.length).toBe(7);
    expect(keys.filter(Boolean)).toEqual([]);

    keys.length = 0;
    const sessions: unknown[] = [];
    vi.mocked(Client.prototype.call).mockImplementation(async function (this: Client) {
      keys.push(this.headers["X-Appwrite-Key"]);
      sessions.push(this.headers["X-Appwrite-Session"]);
      return { $id: "syn-user", teams: [] };
    });
    await clients.signedIn("stub-session").identity();
    expect(keys.filter(Boolean)).toEqual([]);
    expect(sessions).toEqual(["stub-session", "stub-session"]);

    await clients.tablesDb.listRows({ databaseId: "db", tableId: "products" });
    expect(keys.at(-1)).toBe(ENV.ARTHAVEDA_INFRA_API_KEY);
  });
});
