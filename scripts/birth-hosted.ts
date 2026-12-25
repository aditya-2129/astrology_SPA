/**
 * Phase 08 on the hosted project, in one go: looks, runs made-up reports with encrypted birth
 * details and simulated answers, removes exactly those rows, and compares with the first look.
 * It changes no structure and cannot call AstrologyAPI. An operator tool: the product never
 * imports it. Only for runs the owner has approved.
 *
 * node --env-file=.env.local scripts/birth-hosted.ts --hosted --from-env
 *
 * It takes APPWRITE_PROJECT_ID and APPWRITE_API_KEY, and never shows, saves or logs them.
 */
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Refusal } from "./admin-hosted-local-server.ts";
import { CALCULATION_TABLES } from "./astrology-hosted-checks.ts";
import { PRIVATE_TABLES, runBirthChecks } from "./birth-hosted-checks.ts";
import { outcomeOf } from "./checkout-hosted-checks.ts";
import { readContentFiles } from "@arthaveda/infrastructure";
import { openHostedSession, reportFailure } from "./hosted-session.ts";

const DIST = resolve(import.meta.dirname, "../dist");
const ROWS = resolve(DIST, "birth-hosted-rows.jsonl");
const RESULTS = resolve(DIST, "birth-hosted-results.json");

async function main(): Promise<void> {
  if (process.argv.slice(2).join(" ") !== "--hosted --from-env") {
    throw new Refusal("Use exactly: node scripts/birth-hosted.ts --hosted --from-env");
  }
  mkdirSync(DIST, { recursive: true });
  const { cli, clients, rows, look, cleanUp } = await openHostedSession(ROWS, CALCULATION_TABLES);

  console.log("A1. Looking, without changing anything ...");
  // Stops here at any difference in the structure.
  const { matchCount } = await cli("read", "verify");
  if (existsSync(ROWS)) {
    console.log(`   Left from an earlier run: ${JSON.stringify(await cleanUp())}`);
  }
  const before = await look();
  console.log(`   ${JSON.stringify(before)}. Matching parts: ${matchCount}.`);

  console.log("A2. Strangers ...");
  const strangers: Record<string, string> = {};
  for (const table of PRIVATE_TABLES) {
    const read = await outcomeOf(() => clients.anonymous.getRow(table, "none"));
    const list = await outcomeOf(() => clients.anonymous.listRows(table));
    strangers[table] = `${read}, ${list}`;
    if (!["refused", "hidden"].includes(read) || list !== "refused") {
      throw new Refusal(`Stopped: a stranger was not refused at ${table}.`);
    }
  }
  console.log(`   ${JSON.stringify(strangers)}`);

  console.log("A3. Made-up reports (a few minutes) ...");
  const startedAt = new Date().toISOString();
  let report: Awaited<ReturnType<typeof runBirthChecks>>;
  let cleaned: { removed: number; left: number };
  try {
    report = await runBirthChecks({
      rows,
      content: readContentFiles(),
      outsider: clients.anonymous,
      onRow: (row) => appendFileSync(ROWS, `${JSON.stringify(row)}\n`),
    });
  } finally {
    console.log("A4. Removing exactly the noted rows ...");
    cleaned = await cleanUp();
    console.log(`   Removed ${cleaned.removed}, left ${cleaned.left}.`);
  }
  const { results, measured } = report;
  for (const r of results) {
    console.log(
      `   ${r.ok ? "PASS" : "FAIL"} ${r.id} ${r.what}${r.reason ? ` (${r.reason})` : ""}`,
    );
  }
  console.log("A5. Comparing ...");
  const after = await look();
  const same = JSON.stringify(after) === JSON.stringify(before);
  console.log(`   Same as before: ${same}. Measured: ${JSON.stringify(measured)}`);
  if (!same) console.log(`   Now: ${JSON.stringify(after)}`);
  writeFileSync(
    RESULTS,
    `${JSON.stringify({ startedAt, matchCount, strangers, results, measured, cleaned, before, after }, null, 2)}\n`,
  );
  const passed = results.filter((r) => r.ok).length;
  console.log(`${passed} of ${results.length} passed.`);
  if (passed !== results.length || cleaned.left > 0 || !same) process.exitCode = 1;
}

main().catch(reportFailure);
