/**
 * Phase 07 on the hosted project, in one go: looks, adds the four calculation tables, runs made-up
 * reports with simulated answers against them, removes the made-up rows, and compares with the
 * first look. It cannot call AstrologyAPI. An operator tool: the product never imports it. Only
 * for runs the owner has approved.
 *
 * node --env-file=.env.local scripts/astrology-hosted.ts --hosted --from-env
 *
 * It takes APPWRITE_PROJECT_ID and APPWRITE_API_KEY, and never shows, saves or logs them.
 */
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { readContentFiles } from "@arthaveda/infrastructure";
import { Refusal } from "./admin-hosted-local-server.ts";
import {
  CALCULATION_TABLES,
  isCalculationTable,
  runCalculationChecks,
} from "./astrology-hosted-checks.ts";
import { openHostedSession, patiently, reportFailure } from "./hosted-session.ts";

const DIST = resolve(import.meta.dirname, "../dist");
const ROWS = resolve(DIST, "astrology-hosted-rows.jsonl");
const RESULTS = resolve(DIST, "astrology-hosted-results.json");
async function main(): Promise<void> {
  if (process.argv.slice(2).join(" ") !== "--hosted --from-env") {
    throw new Refusal("Use exactly: node scripts/astrology-hosted.ts --hosted --from-env");
  }
  mkdirSync(DIST, { recursive: true });
  const { cli, clients, rows, look, cleanUp } = await openHostedSession(ROWS);

  console.log("A1. Looking, without changing anything ...");
  const plan = await cli("read", "plan");
  const creates = (plan.actions as { kind: string; resourceKey: string }[])
    .filter((action) => action.kind === "create")
    .map((action) => action.resourceKey);
  if (!creates.every(isCalculationTable)) {
    throw new Refusal("Stopped: more is missing on the project than the four new tables.");
  }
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

  console.log("A4 and A5. Strangers, and made-up reports (a few minutes) ...");
  const startedAt = new Date().toISOString();
  let report: Awaited<ReturnType<typeof runCalculationChecks>>;
  let cleaned: { removed: number; left: number };
  try {
    report = await runCalculationChecks({
      rows,
      content: readContentFiles(),
      outsider: clients.anonymous,
      onRow: (row) => appendFileSync(ROWS, `${JSON.stringify(row)}\n`),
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
    CALCULATION_TABLES.map(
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

main().catch(reportFailure);
