/**
 * Phase 06 on the hosted project, in one go: looks, adds the three account tables, signs made-up
 * customers in against them, removes the made-up rows, and compares with the first look. An
 * operator tool: the product never imports it. Only for runs the owner has approved.
 *
 * node --env-file=.env.local scripts/accounts-hosted.ts --hosted --from-env
 *
 * It takes APPWRITE_PROJECT_ID and APPWRITE_API_KEY, and never shows, saves or logs them.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { ADMIN_TEAM_ID, digest } from "@arthaveda/core";
import { DATABASE_ID, type TableId } from "@arthaveda/database";
import { createAppwriteRowStore } from "@arthaveda/database/appwrite";
import { createGatedHostedClients, runCli } from "@arthaveda/infrastructure/operator";
import { ACCOUNT_TABLES, isAccountTable, runAccountChecks } from "./accounts-hosted-checks.ts";
import { Refusal, checkTypedKey, readTarget } from "./admin-hosted-local-server.ts";
import {
  PERSONAL_TABLES,
  orderingProblem,
  removeRows,
  type MadeRow,
} from "./checkout-hosted-checks.ts";

const ENDPOINT = "https://sgp.cloud.appwrite.io/v1";
const DIST = resolve(import.meta.dirname, "../dist");
const ROWS = resolve(DIST, "accounts-hosted-rows.jsonl");
const RESULTS = resolve(DIST, "accounts-hosted-results.json");
const COUNTED: readonly TableId[] = [
  ...PERSONAL_TABLES,
  "orders",
  "jobs",
  "access_tokens",
  "usage_counters",
  "settings",
  "feature_flags",
  "languages",
  "products",
];

const notedRows = (): MadeRow[] =>
  existsSync(ROWS)
    ? readFileSync(ROWS, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as MadeRow)
    : [];

/** Reads only. One lost connection must not cost the results of a whole run. */
async function patiently<T>(read: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await read();
    } catch (error) {
      if (attempt === 4) throw error;
      await new Promise((done) => setTimeout(done, attempt * 1000));
    }
  }
}

/** A name and a number at most: the message or the request could hold the key. */
function kindOf(error: unknown): string {
  const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown };
  const plain = (value: unknown) => /^[A-Za-z0-9_]{1,40}$/.test(String(value));
  return [name, code].filter((v) => v !== undefined && plain(v)).join(" ") || "unknown";
}

async function main(): Promise<void> {
  if (process.argv.slice(2).join(" ") !== "--hosted --from-env") {
    throw new Refusal("Use exactly: node scripts/accounts-hosted.ts --hosted --from-env");
  }
  mkdirSync(DIST, { recursive: true });
  const projectId = process.env.APPWRITE_PROJECT_ID ?? "";
  const target = readTarget(["--hosted", "--project", projectId], {
    ARTHAVEDA_INFRA_ENDPOINT: ENDPOINT,
    ARTHAVEDA_INFRA_PROJECT_ID: projectId,
  });
  const key = checkTypedKey(process.env.APPWRITE_API_KEY ?? "", undefined);
  const env = (allow: "read" | "apply") => ({
    ARTHAVEDA_INFRA_ENDPOINT: target.endpoint,
    ARTHAVEDA_INFRA_PROJECT_ID: target.projectId,
    ARTHAVEDA_INFRA_API_KEY: key,
    ARTHAVEDA_INFRA_ALLOW: allow,
  });
  const cli = async (allow: "read" | "apply", command: string, ...more: string[]) => {
    const { exitCode, output } = await runCli(
      [command, "--target", "hosted", "--project", projectId, ...more],
      { env: env(allow) },
    );
    if (exitCode !== 0) {
      throw new Refusal(`Stopped at "${command}": ${String(output.code ?? "drift")}.`);
    }
    return output;
  };
  const clients = await createGatedHostedClients({
    command: "plan",
    target: "hosted",
    project: projectId,
    env: env("read"),
  });
  const rows = createAppwriteRowStore(clients.tablesDb, DATABASE_ID);

  /** Counts and one digest, so the result shows a change without naming anyone. */
  const look = async () => {
    const counts = await Promise.all(
      COUNTED.map(async (tableId) => {
        const { total } = await patiently(() =>
          clients.tablesDb.listRows({ databaseId: DATABASE_ID, tableId, total: true }),
        );
        return [tableId, total] as const;
      }),
    );
    const { memberships } = await patiently(() =>
      clients.teams.listMemberships({ teamId: ADMIN_TEAM_ID }),
    );
    const members = memberships.map(
      (m) => `${m.$id}:${m.userId}:${m.roles.join("+")}:${m.confirm}`,
    );
    return {
      rows: Object.fromEntries(counts),
      users: await clients.countUsers().catch(() => "not readable with this key"),
      admins: memberships.length,
      adminsDigest: digest(members.sort().join("\n")).slice(0, 16),
    };
  };
  const cleanUp = async () => {
    const { removed, left } = await removeRows(notedRows().reverse(), ({ table, rowId }) =>
      clients.tablesDb.deleteRow({ databaseId: DATABASE_ID, tableId: table, rowId }),
    );
    if (left.length === 0) rmSync(ROWS, { force: true });
    else writeFileSync(ROWS, left.map((row) => `${JSON.stringify(row)}\n`).join(""));
    return { removed, left: left.length };
  };

  console.log("A1. Looking, without changing anything ...");
  const plan = await cli("read", "plan");
  const creates = (plan.actions as { kind: string; resourceKey: string }[])
    .filter((action) => action.kind === "create")
    .map((action) => action.resourceKey);
  if (!creates.every(isAccountTable)) {
    throw new Refusal("Stopped: more is missing on the project than the three new tables.");
  }
  const problem = await orderingProblem(rows);
  if (problem) throw new Refusal(`Stopped: the test report cannot be ordered there (${problem}).`);
  if (existsSync(ROWS)) {
    console.log(`   Left from an earlier run: ${JSON.stringify(await cleanUp())}`);
  }
  const before = await look();
  console.log(`   ${JSON.stringify(before)}`);
  console.log(`   To add: ${creates.join(", ") || "nothing"}`);

  if (creates.length > 0) {
    console.log("A2. Adding the tables ...");
    await cli("apply", "apply", "--plan-hash", String(plan.planHash));
  }
  console.log("A3. Applying again and verifying ...");
  const second = await cli("read", "plan");
  const again = await cli("apply", "apply", "--plan-hash", String(second.planHash));
  const verified = await cli("read", "verify");
  const repeat = { created: again.createdCount, ledgerWrites: again.ledgerWrites };
  console.log(`   Second time: ${JSON.stringify(repeat)}. Matching parts: ${verified.matchCount}.`);

  console.log("A4 and A5. Strangers, and made-up customers (a few minutes) ...");
  const startedAt = new Date().toISOString();
  let report: Awaited<ReturnType<typeof runAccountChecks>>;
  let cleaned: { removed: number; left: number };
  try {
    report = await runAccountChecks({
      rows,
      outsider: clients.anonymous,
      onRow: (row) => appendFileSync(ROWS, `${JSON.stringify(row)}\n`),
      site: { ...target, key },
    });
  } finally {
    console.log("A6. Removing exactly the noted rows ...");
    cleaned = await cleanUp();
    console.log(`   Removed ${cleaned.removed}, left ${cleaned.left}.`);
  }
  const { results, measured } = report;
  for (const r of results) {
    console.log(
      `   ${r.ok ? "PASS" : "FAIL"} ${r.id} ${r.what}${r.reason ? ` (${r.reason})` : ""}`,
    );
  }
  const after = await look();
  const same = JSON.stringify(after) === JSON.stringify(before);
  const empty = await Promise.all(
    ACCOUNT_TABLES.map(
      async (table) => (await patiently(() => rows.list(table, { limit: 1 }))).length === 0,
    ),
  );
  const clean = same && empty.every(Boolean);
  console.log(`   Same as before: ${same}. New tables empty: ${empty.every(Boolean)}.`);
  if (!same) console.log(`   Now: ${JSON.stringify(after)}`);
  console.log(`   Measured: ${JSON.stringify(measured)}`);
  const tables = { created: creates, repeat, matching: verified.matchCount };
  writeFileSync(
    RESULTS,
    `${JSON.stringify({ startedAt, tables, results, measured, cleaned, before, after }, null, 2)}\n`,
  );
  const passed = results.filter((r) => r.ok).length;
  console.log(`${passed} of ${results.length} passed.`);
  if (passed !== results.length || cleaned.left > 0 || !clean) process.exitCode = 1;
}

main().catch((error: unknown) => {
  // Any other error could carry a request, and so the key.
  console.error(
    error instanceof Refusal ? error.message : `It stopped with an error (${kindOf(error)}).`,
  );
  console.error("It is safe to run again.");
  process.exitCode = 1;
});
