/**
 * What the hosted checks of the calculation engine share: the target, one key that is never shown,
 * a look at the project without names, and removing exactly the rows that a run wrote down.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { ADMIN_TEAM_ID, digest } from "@arthaveda/core";
import { DATABASE_ID, type TableId } from "@arthaveda/database";
import { createAppwriteRowStore } from "@arthaveda/database/appwrite";
import { createGatedHostedClients, runCli } from "@arthaveda/infrastructure/operator";
import { ACCOUNT_TABLES } from "./accounts-hosted-checks.ts";
import { Refusal, checkTypedKey, readTarget } from "./admin-hosted-local-server.ts";
import { PERSONAL_TABLES, removeRows, type MadeRow } from "./checkout-hosted-checks.ts";

const ENDPOINT = "https://sgp.cloud.appwrite.io/v1";
const COUNTED: readonly TableId[] = [
  ...PERSONAL_TABLES,
  ...ACCOUNT_TABLES,
  "orders",
  "jobs",
  "access_tokens",
  "usage_counters",
  "settings",
  "feature_flags",
  "languages",
  "products",
];

const notedIn = (file: string): MadeRow[] =>
  existsSync(file)
    ? readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as MadeRow)
    : [];

/** Reads only. One lost connection must not cost the results of a whole run. */
export async function patiently<T>(read: () => Promise<T>): Promise<T> {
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

/** Any other error could carry a request, and so the key. */
export function reportFailure(error: unknown): void {
  console.error(
    error instanceof Refusal ? error.message : `It stopped with an error (${kindOf(error)}).`,
  );
  console.error("It is safe to run again.");
  process.exitCode = 1;
}

/** `rowsFile` holds the rows of a run until they are removed. */
export async function openHostedSession(rowsFile: string, alsoCounted: readonly TableId[] = []) {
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
  const look = async (more: readonly TableId[] = []) => {
    const counts = await Promise.all(
      [...COUNTED, ...alsoCounted, ...more].map(async (tableId) => {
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
    const { removed, left } = await removeRows(notedIn(rowsFile).reverse(), ({ table, rowId }) =>
      clients.tablesDb.deleteRow({ databaseId: DATABASE_ID, tableId: table, rowId }),
    );
    if (left.length === 0) rmSync(rowsFile, { force: true });
    else writeFileSync(rowsFile, left.map((row) => `${JSON.stringify(row)}\n`).join(""));
    return { removed, left: left.length };
  };

  return { cli, clients, rows, look, cleanUp };
}
