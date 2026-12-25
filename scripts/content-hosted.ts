/**
 * Phase 09 on the hosted project, in one go: adds the two empty content tables, checks them with
 * made-up content and orders, removes exactly those rows, compares with the first look, and then
 * adds the real first set as "checked by AI". It approves and publishes nothing of the real set,
 * and cannot call AstrologyAPI. An operator tool: the product never imports it. Only for runs the
 * owner has approved.
 *
 * node --env-file=.env.local scripts/content-hosted.ts --hosted --from-env
 *
 * It takes APPWRITE_PROJECT_ID and APPWRITE_API_KEY, and never shows, saves or logs them.
 */
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  DHAN_YOG_CONTENT,
  createContentRepository,
  readContentHead,
  scopedStore,
} from "@arthaveda/database";
import { readContentFiles } from "@arthaveda/infrastructure";
import { Refusal } from "./admin-hosted-local-server.ts";
import { CALCULATION_TABLES } from "./astrology-hosted-checks.ts";
import { outcomeOf } from "./checkout-hosted-checks.ts";
import {
  CLOSED_TABLES,
  CONTENT_TABLES,
  isContentTable,
  runContentChecks,
} from "./content-hosted-checks.ts";
import { openHostedSession, patiently, reportFailure } from "./hosted-session.ts";

const DIST = resolve(import.meta.dirname, "../dist");
const ROWS = resolve(DIST, "content-hosted-rows.jsonl");
const RESULTS = resolve(DIST, "content-hosted-results.json");

async function main(): Promise<void> {
  if (process.argv.slice(2).join(" ") !== "--hosted --from-env") {
    throw new Refusal("Use exactly: node scripts/content-hosted.ts --hosted --from-env");
  }
  const content = readContentFiles();
  if (content.some((item) => !item.check)) {
    throw new Refusal("Stopped: some content has no record of its check.");
  }
  mkdirSync(DIST, { recursive: true });
  const { cli, clients, rows, look, cleanUp } = await openHostedSession(ROWS, CALCULATION_TABLES);

  console.log("A1. Looking, without changing anything ...");
  const plan = await cli("read", "plan");
  const creates = (plan.actions as { kind: string; resourceKey: string }[])
    .filter((action) => action.kind === "create")
    .map((action) => action.resourceKey);
  if (!creates.every(isContentTable)) {
    throw new Refusal("Stopped: more is missing on the project than the two new tables.");
  }
  if (existsSync(ROWS)) {
    console.log(`   Left from an earlier run: ${JSON.stringify(await cleanUp())}`);
  }
  const untouched = await look();
  console.log(`   ${JSON.stringify(untouched)}`);
  console.log(`   To add: ${creates.length} parts`);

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
  for (const table of CLOSED_TABLES) {
    const read = await outcomeOf(() => clients.anonymous.getRow(table, "none"));
    const list = await outcomeOf(() => clients.anonymous.listRows(table));
    strangers[table] = `${read}, ${list}`;
    if (!["refused", "hidden"].includes(read) || list !== "refused") {
      throw new Refusal(`Stopped: a stranger was not refused at ${table}.`);
    }
  }
  console.log(`   ${JSON.stringify(strangers)}`);

  const before = await look(CONTENT_TABLES);
  console.log("A4 and A5. Made-up content and made-up reports (a few minutes) ...");
  const startedAt = new Date().toISOString();
  let report: Awaited<ReturnType<typeof runContentChecks>>;
  let cleaned: { removed: number; left: number };
  try {
    report = await runContentChecks({
      rows,
      outsider: clients.anonymous,
      onRow: (row) => appendFileSync(ROWS, `${JSON.stringify(row)}\n`),
      content,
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
  console.log("A7. Comparing ...");
  const after = await look(CONTENT_TABLES);
  const same = JSON.stringify(after) === JSON.stringify(before);
  console.log(`   Same as before: ${same}. Measured: ${JSON.stringify(measured)}`);
  if (!same) console.log(`   Now: ${JSON.stringify(after)}`);
  const passed = results.filter((r) => r.ok).length;
  console.log(`   ${passed} of ${results.length} passed.`);
  const isGood = passed === results.length && cleaned.left === 0 && same;

  let first: Record<string, unknown> | null = null;
  if (isGood) {
    console.log("A8. Adding the first set as checked by AI ...");
    const importer = createContentRepository({
      store: scopedStore(rows, "content_import"),
      set: DHAN_YOG_CONTENT,
    });
    const { added } = await importer.importItems(content);
    const repeated = await importer.importItems(content);
    const saved = await patiently(() => importer.listItems());
    const states = Object.fromEntries(
      [...new Set(saved.map((item) => item.status))].map((status) => [
        status,
        saved.filter((item) => item.status === status).length,
      ]),
    );
    const head = await readContentHead(scopedStore(rows, "content_reader"), DHAN_YOG_CONTENT);
    first = {
      added: added.length,
      addedAgain: repeated.added.length,
      states,
      published: head !== null,
    };
    console.log(`   ${JSON.stringify(first)}`);
  } else {
    console.log("A8 left out, because something above did not pass.");
  }
  const tables = { created: creates, repeat, matching: verified.matchCount };
  writeFileSync(
    RESULTS,
    `${JSON.stringify({ startedAt, tables, strangers, results, measured, cleaned, untouched, before, after, first }, null, 2)}\n`,
  );
  if (!isGood) process.exitCode = 1;
}

main().catch(reportFailure);
