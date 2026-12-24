/**
 * Phase 05 on the hosted project, in one go: adds the three customer tables, places made-up orders
 * against them, and removes the made-up rows. An operator tool: the product never imports it.
 *
 * node scripts/checkout-hosted.ts --hosted
 *
 * It asks for the project ID and a short-lived key. The key is never shown, saved or logged.
 * With --from-env as well, it takes both from APPWRITE_PROJECT_ID and APPWRITE_API_KEY and asks
 * nothing. Only for runs the owner has approved.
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
import { createInterface } from "node:readline/promises";
import { DATABASE_ID } from "@arthaveda/database";
import { createAppwriteRowStore } from "@arthaveda/database/appwrite";
import { createGatedHostedClients, runCli } from "@arthaveda/infrastructure/operator";
import { Refusal, checkTypedKey, readTarget } from "./admin-hosted-local-server.ts";
import { askForKey } from "./ask-key.ts";
import {
  isNewTable,
  orderingProblem,
  removeRows,
  runCheckoutChecks,
  type MadeRow,
} from "./checkout-hosted-checks.ts";

const ENDPOINT = "https://sgp.cloud.appwrite.io/v1";
const DIST = resolve(import.meta.dirname, "../dist");
const ROWS = resolve(DIST, "checkout-hosted-rows.jsonl");
const RESULTS = resolve(DIST, "checkout-hosted-results.json");

async function ask(question: string): Promise<string> {
  const reader = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await reader.question(question)).trim();
  } finally {
    reader.close();
  }
}

const notedRows = (): MadeRow[] =>
  existsSync(ROWS)
    ? readFileSync(ROWS, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as MadeRow)
    : [];

async function main(): Promise<void> {
  const [first, second, ...rest] = process.argv.slice(2);
  const fromEnv = second === "--from-env";
  if (first !== "--hosted" || (second && !fromEnv) || rest.length > 0) {
    throw new Refusal("Use exactly: node scripts/checkout-hosted.ts --hosted [--from-env]");
  }
  if (!fromEnv && !process.stdin.isTTY) throw new Refusal("Run this in a terminal window.");
  mkdirSync(DIST, { recursive: true });

  const projectId = fromEnv
    ? (process.env.APPWRITE_PROJECT_ID ?? "")
    : await ask("Project ID (Appwrite Console, Overview): ");
  const target = readTarget(["--hosted", "--project", projectId], {
    ARTHAVEDA_INFRA_ENDPOINT: ENDPOINT,
    ARTHAVEDA_INFRA_PROJECT_ID: projectId,
  });
  const key = checkTypedKey(
    fromEnv ? (process.env.APPWRITE_API_KEY ?? "") : await askForKey(),
    undefined,
  );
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
      const hint =
        command === "plan"
          ? " Check the project ID, the key and its permissions, then try again."
          : "";
      throw new Refusal(`Stopped at "${command}": ${String(output.code ?? "drift")}.${hint}`);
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
  const cleanUp = async () => {
    const { removed, left } = await removeRows(notedRows().reverse(), ({ table, rowId }) =>
      clients.tablesDb.deleteRow({ databaseId: DATABASE_ID, tableId: table, rowId }),
    );
    if (left.length === 0) rmSync(ROWS, { force: true });
    else writeFileSync(ROWS, left.map((row) => `${JSON.stringify(row)}\n`).join(""));
    return { removed, left: left.length };
  };

  console.log("\n1. Looking, without changing anything ...");
  const plan = await cli("read", "plan");
  const creates = (plan.actions as { kind: string; resourceKey: string }[])
    .filter((action) => action.kind === "create")
    .map((action) => action.resourceKey);
  if (!creates.every(isNewTable)) {
    throw new Refusal("Stopped: more is missing on the project than the three new tables.");
  }
  const problem = await orderingProblem(rows);
  if (problem) throw new Refusal(`Stopped: the test report cannot be ordered there (${problem}).`);
  console.log(creates.length ? `   To add: ${creates.join(", ")}` : "   The tables are there.");
  if (!fromEnv) {
    const yes = await ask(
      "   Add what is missing, test with made-up orders, remove them? Type yes: ",
    );
    if (yes.toLowerCase() !== "yes") throw new Refusal("Stopped. Nothing was changed.");
  }

  if (creates.length > 0) {
    console.log("2. Adding the tables ...");
    await cli("apply", "apply", "--plan-hash", String(plan.planHash));
  }
  const verified = await cli("read", "verify");
  console.log(`   Checked: ${String(verified.matchCount)} parts match, nothing is missing.`);

  if (existsSync(ROWS)) {
    console.log(`   Left from an earlier run: ${JSON.stringify(await cleanUp())}`);
  }
  console.log("3. Placing made-up orders (a few minutes) ...");
  const startedAt = new Date().toISOString();
  let report: Awaited<ReturnType<typeof runCheckoutChecks>>;
  let cleaned: { removed: number; left: number };
  try {
    report = await runCheckoutChecks({
      rows,
      outsider: clients.anonymous,
      onRow: (row) => appendFileSync(ROWS, `${JSON.stringify(row)}\n`),
      site: { ...target, key },
    });
  } finally {
    console.log("4. Removing the made-up rows ...");
    cleaned = await cleanUp();
    console.log(`   Removed ${cleaned.removed}, left ${cleaned.left}.`);
  }
  const { results, measured } = report;
  for (const r of results) {
    console.log(
      `   ${r.ok ? "PASS" : "FAIL"} ${r.id} ${r.what}${r.reason ? ` (${r.reason})` : ""}`,
    );
  }
  const tables = { created: creates, matching: verified.matchCount };
  writeFileSync(
    RESULTS,
    `${JSON.stringify({ startedAt, tables, results, measured, cleaned }, null, 2)}\n`,
  );
  const passed = results.filter((r) => r.ok).length;
  console.log(
    `\n${passed} of ${results.length} passed. Saved in dist/checkout-hosted-results.json.`,
  );
  if (!fromEnv) console.log("Now delete the short-lived key in the Appwrite Console.");
  if (passed !== results.length || cleaned.left > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  // Any other error could carry a request, and so the key.
  console.error(error instanceof Refusal ? error.message : "It stopped with an unexpected error.");
  console.error("It is safe to run again. Delete the short-lived key when you are done.");
  process.exitCode = 1;
});
