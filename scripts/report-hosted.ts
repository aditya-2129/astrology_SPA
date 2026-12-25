/**
 * Phase 11 on the hosted project, steps A1 to A8 of its plan: adds the four report tables, checks
 * them with made-up orders and reports, removes exactly those rows, compares with the first look,
 * and then adds the new texts as "checked by AI" and the definitions as "in review". It approves
 * and publishes nothing, and cannot call AstrologyAPI. An operator tool: the product never imports
 * it. Only for runs the owner has approved.
 *
 * node --env-file=.env.local scripts/report-hosted.ts --look
 * node --env-file=.env.local scripts/report-hosted.ts --hosted --from-env
 * node --env-file=.env.local scripts/report-hosted.ts --clean-up
 *
 * --clean-up only removes made-up rows that a broken run noted and left.
 *
 * It takes APPWRITE_PROJECT_ID and APPWRITE_API_KEY, and never shows, saves or logs them.
 */
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DHAN_YOG_CONTENT,
  createContentRepository,
  importDefinitions,
  readContentHead,
  scopedStore,
} from "@arthaveda/database";
import { readContentFiles, readDefinitionFile } from "@arthaveda/infrastructure";
import { Refusal } from "./admin-hosted-local-server.ts";
import { readRecord, readSecondSet, unreadKeys } from "./ai-writing-second-set.ts";
import { CALCULATION_TABLES } from "./astrology-hosted-checks.ts";
import { outcomeOf } from "./checkout-hosted-checks.ts";
import { CONTENT_TABLES } from "./content-hosted-checks.ts";
import { openHostedSession, patiently, reportFailure } from "./hosted-session.ts";
import { confirmed } from "./report-hosted-shared.ts";
import { REPORT_TABLES, isReportTable, runReportChecks } from "./report-hosted-checks.ts";

const DIST = resolve(import.meta.dirname, "../dist");
const ROWS = resolve(DIST, "report-hosted-rows.jsonl");
const RESULTS = resolve(DIST, "report-hosted-results.json");

async function main(): Promise<void> {
  const flags = process.argv.slice(2).join(" ");
  if (!["--look", "--hosted --from-env", "--clean-up"].includes(flags)) {
    throw new Refusal(
      "Use exactly: node scripts/report-hosted.ts --look, --hosted --from-env, or --clean-up",
    );
  }
  const content = readContentFiles();
  mkdirSync(DIST, { recursive: true });
  const { cli, clients, rows, look, cleanUp } = await openHostedSession(ROWS, [
    ...CALCULATION_TABLES,
    ...CONTENT_TABLES,
  ]);
  if (flags === "--clean-up") {
    const { removed, left } = await cleanUp();
    console.log(`Noted rows removed: ${removed}, left: ${left}`);
    if (left > 0) process.exitCode = 1;
    return;
  }
  const importer = createContentRepository({
    store: scopedStore(rows, "content_import"),
    set: DHAN_YOG_CONTENT,
  });
  const states = async () => {
    const saved = await patiently(() => importer.listItems());
    const count: Record<string, number> = {};
    for (const { status } of saved) count[status] = (count[status] ?? 0) + 1;
    return count;
  };

  console.log("A1. Looking, without changing anything ...");
  const plan = await cli("read", "plan");
  const parts = plan.actions as { kind: string; resourceKey: string }[];
  const creates = parts.filter(({ kind }) => kind === "create").map((part) => part.resourceKey);
  if (parts.some(({ kind }) => kind === "drift") || !creates.every(isReportTable)) {
    throw new Refusal("Stopped: the project differs from the plan by more than the new tables.");
  }
  const untouched = await look();
  const statesBefore = await states();
  console.log(`   ${JSON.stringify(untouched)}`);
  console.log(`   Our texts and rules now: ${JSON.stringify(statesBefore)}`);
  console.log(`   To add: ${creates.length} parts`);
  if (flags === "--look") return;
  if (content.some((item) => !item.check)) {
    throw new Refusal("Stopped: some content has no record of its check.");
  }
  if (unreadKeys(readSecondSet("phase-11"), readRecord("phase-11")).length > 0) {
    throw new Refusal("Stopped: some texts were not read by the second company in these words.");
  }
  if (existsSync(ROWS)) {
    throw new Refusal("Stopped: rows of an earlier run are left. Use --clean-up first.");
  }

  if (creates.length > 0) {
    console.log("A2. Adding the tables ...");
    await cli("apply", "apply", "--plan-hash", String(plan.planHash));
  }
  const second = await cli("read", "plan");
  const again = await cli("apply", "apply", "--plan-hash", String(second.planHash));
  const verified = await cli("read", "verify");
  const repeat = { created: again.createdCount, ledgerWrites: again.ledgerWrites };
  console.log(`   Second time: ${JSON.stringify(repeat)}. Matching parts: ${verified.matchCount}.`);

  console.log("A3. Strangers ...");
  const strangers: Record<string, string> = {};
  for (const table of REPORT_TABLES) {
    const read = await outcomeOf(() => clients.anonymous.getRow(table, "none"));
    const list = await outcomeOf(() => clients.anonymous.listRows(table));
    strangers[table] = `${read}, ${list}`;
    if (!["refused", "hidden"].includes(read) || list !== "refused") {
      throw new Refusal(`Stopped: a stranger was not refused at ${table}.`);
    }
  }
  console.log(`   ${JSON.stringify(strangers)}`);

  const before = await look(REPORT_TABLES);
  console.log("A4. Made-up definitions, orders and reports (a few minutes) ...");
  const startedAt = new Date().toISOString();
  let report: Awaited<ReturnType<typeof runReportChecks>>;
  let cleaned: { removed: number; left: number };
  try {
    report = await runReportChecks({
      rows,
      outsider: clients.anonymous,
      onRow: (row) => appendFileSync(ROWS, `${JSON.stringify(row)}\n`),
      content,
    });
  } finally {
    console.log("A5. Removing exactly the noted rows ...");
    cleaned = await cleanUp();
    // One dropped connection must not leave a row behind.
    for (let more = 1; cleaned.left > 0 && more <= 3; more += 1) {
      const { removed, left } = await cleanUp();
      cleaned = { removed: cleaned.removed + removed, left };
    }
    console.log(`   Removed ${cleaned.removed}, left ${cleaned.left}.`);
  }
  const { results, measured } = report;
  for (const r of results) {
    console.log(
      `   ${r.ok ? "PASS" : "FAIL"} ${r.id} ${r.what}${r.reason ? ` (${r.reason})` : ""}`,
    );
  }
  console.log("A6. Comparing ...");
  const after = await look(REPORT_TABLES);
  // The list of migrations is kept in the settings and gets one line when tables were added.
  const isExpected = ([table, total]: [string, number]) =>
    after.rows[table] === total + (table === "settings" && creates.length > 0 ? 1 : 0);
  const same =
    JSON.stringify(after) === JSON.stringify(before) &&
    Object.entries(untouched.rows).every(isExpected);
  console.log(`   Same as before: ${same}. Measured: ${JSON.stringify(measured)}`);
  if (!same) console.log(`   Now: ${JSON.stringify(after)}`);
  const passed = results.filter((r) => r.ok).length;
  console.log(`   ${passed} of ${results.length} passed.`);
  const isGood = passed === results.length && cleaned.left === 0 && same;

  let added: Record<string, unknown> | null = null;
  if (isGood) {
    console.log("A7. Adding the new and changed texts as checked by AI ...");
    const texts = await confirmed(() => importer.importItems(content));
    const textsAgain = await confirmed(() => importer.importItems(content));
    console.log("A8. Adding the form, the call plan and the report as in review ...");
    const store = scopedStore(rows, "definition_import");
    const definitions = await confirmed(() => importDefinitions(store, readDefinitionFile()));
    const definitionsAgain = await confirmed(() => importDefinitions(store, readDefinitionFile()));
    const head = await readContentHead(scopedStore(rows, "content_reader"), DHAN_YOG_CONTENT);
    added = {
      texts: texts.added.length,
      textsAgain: textsAgain.added.length,
      statesBefore,
      states: await states(),
      definitions: definitions.created.length,
      definitionsAgain: definitionsAgain.created.length,
      published: head !== null,
      now: await look(REPORT_TABLES),
    };
    console.log(`   ${JSON.stringify(added)}`);
  } else {
    console.log("A7 and A8 left out, because something above did not pass.");
  }
  const tables = { created: creates, repeat, matching: verified.matchCount };
  writeFileSync(
    RESULTS,
    `${JSON.stringify({ startedAt, tables, strangers, results, measured, cleaned, untouched, before, after, added }, null, 2)}\n`,
  );
  if (!isGood) process.exitCode = 1;
}

main().catch(reportFailure);
