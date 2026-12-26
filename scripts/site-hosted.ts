/**
 * Phase 14 on the hosted project, steps A1 to A5 of its plan: adds the two tables for pages and
 * categories, brings in the drafts, publishes them marked as a test, opens every page as a
 * visitor's server would, goes back, publishes again, and measures. It approves no words and no
 * definition, deploys nothing, and cannot call AstrologyAPI. An operator tool: the product never
 * imports it. Only for runs the owner has approved.
 *
 * node --env-file=.env.local scripts/site-hosted.ts --look
 * node --env-file=.env.local scripts/site-hosted.ts --hosted --from-env
 *
 * It takes APPWRITE_PROJECT_ID and APPWRITE_API_KEY, and never shows, saves or logs them.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Refusal } from "./admin-hosted-local-server.ts";
import { CALCULATION_TABLES } from "./astrology-hosted-checks.ts";
import { outcomeOf } from "./checkout-hosted-checks.ts";
import { CONTENT_TABLES } from "./content-hosted-checks.ts";
import { openHostedSession, reportFailure } from "./hosted-session.ts";
import { REPORT_TABLES } from "./report-hosted-checks.ts";
import { SITE_TABLES, siteSteps } from "./site-hosted-checks.ts";

const DIST = resolve(import.meta.dirname, "../dist");
const isOurPart = (key: string) =>
  /^(table|column|index):(product_categories|page_content)(\.|$)/.test(key);
/** Only these may have more rows afterwards. */
const MAY_GROW = ["settings", "products"];

async function main(): Promise<void> {
  const flags = process.argv.slice(2).join(" ");
  if (!["--look", "--hosted --from-env"].includes(flags)) {
    throw new Refusal("Use exactly: node scripts/site-hosted.ts --look, or --hosted --from-env");
  }
  mkdirSync(DIST, { recursive: true });
  // No row is made that would have to be removed, so the file of noted rows is never written.
  const { cli, clients, rows, look } = await openHostedSession(
    resolve(DIST, "site-hosted-rows.jsonl"),
    [...CALCULATION_TABLES, ...CONTENT_TABLES, ...REPORT_TABLES],
  );

  console.log("A1. Looking, without changing anything ...");
  const plan = await cli("read", "plan");
  const parts = plan.actions as { kind: string; resourceKey: string }[];
  const creates = parts.filter(({ kind }) => kind === "create").map((part) => part.resourceKey);
  const others = creates.filter((key) => !isOurPart(key));
  if (parts.some(({ kind }) => kind === "drift") || others.length > 0) {
    throw new Refusal(
      `Stopped: the project differs from the plan by more than the new tables (${others.slice(0, 5).join(", ")}).`,
    );
  }
  const before = await look();
  console.log(`   ${JSON.stringify(before)}`);
  console.log(`   To add: ${creates.length} parts. Matching: ${String(plan.matchCount)}.`);
  if (flags === "--look") return;

  if (creates.length > 0) {
    console.log("A2. Adding the tables ...");
    await cli("apply", "apply", "--plan-hash", String(plan.planHash));
  }
  const second = await cli("read", "plan");
  const again = await cli("apply", "apply", "--plan-hash", String(second.planHash));
  const verified = await cli("read", "verify");
  const repeat = { created: again.createdCount, ledgerWrites: again.ledgerWrites };
  console.log(
    `   Second time: ${JSON.stringify(repeat)}. Matching: ${String(verified.matchCount)}.`,
  );
  const strangers: Record<string, string> = {};
  for (const table of SITE_TABLES) {
    const read = await outcomeOf(() => clients.anonymous.getRow(table, "none"));
    const list = await outcomeOf(() => clients.anonymous.listRows(table));
    strangers[table] = `${read}, ${list}`;
    if (!["refused", "hidden"].includes(read) || list !== "refused") {
      throw new Refusal(`Stopped: a stranger was not refused at ${table}.`);
    }
  }
  console.log(`   Strangers: ${JSON.stringify(strangers)}`);

  const steps = siteSteps(rows);
  const startedAt = new Date().toISOString();
  console.log("A3. Bringing in the drafts ...");
  const drafts = await steps.bringIn();
  console.log(`   ${drafts.pages.length} pages in two languages, 1 category, 2 products.`);
  console.log(`   ${drafts.definitions.join("; ")}`);

  console.log("A4. Publishing as a test, opening, going back, publishing again ...");
  let tried: Awaited<ReturnType<typeof steps.tryOut>> | null = null;
  try {
    tried = await steps.tryOut(drafts);
  } finally {
    for (const { what, ok } of steps.lines) console.log(`   ${ok ? "PASS" : "FAIL"} ${what}`);
  }
  console.log("A5. Counting and measuring ...");
  const measured = await steps.measure();
  const after = await look([...SITE_TABLES]);
  const grown = Object.entries(before.rows).filter(([t, total]) => after.rows[t] !== total);
  const isSame =
    grown.every(([table]) => MAY_GROW.includes(table)) &&
    after.users === before.users &&
    after.adminsDigest === before.adminsDigest;
  const { first, last, opened, orders } = tried;
  console.log(`   ${JSON.stringify({ measured, first, last, orders })}`);
  console.log(`   ${JSON.stringify(opened)}`);
  console.log(`   Only the expected tables grew: ${isSame}. ${JSON.stringify(after.rows)}`);
  writeFileSync(
    resolve(DIST, "site-hosted-results.json"),
    `${JSON.stringify({ startedAt, created: creates, repeat, strangers, before, after, drafts, tried, lines: steps.lines, measured }, null, 2)}\n`,
  );
  if (!isSame || steps.lines.some(({ ok }) => !ok)) process.exitCode = 1;
}

main().catch(reportFailure);
