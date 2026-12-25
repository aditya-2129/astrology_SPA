/**
 * The second set of rules on the hosted project, steps S1 to S4 of its plan: looks and counts,
 * tries the full size under a made-up name, removes exactly those rows, compares, and then adds
 * the new and corrected rules and texts as "checked by AI". It approves and publishes nothing of
 * the real set. An operator tool: the product never imports it. Only for runs the owner approved.
 *
 * node --env-file=.env.local scripts/second-set-hosted.ts --look
 * node --env-file=.env.local scripts/second-set-hosted.ts --hosted --from-env
 * node --env-file=.env.local scripts/second-set-hosted.ts --clean-up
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
  readContentHead,
  scopedStore,
} from "@arthaveda/database";
import { readContentFiles } from "@arthaveda/infrastructure";
import { Refusal } from "./admin-hosted-local-server.ts";
import { CALCULATION_TABLES } from "./astrology-hosted-checks.ts";
import { CONTENT_TABLES, runFullSizeChecks } from "./content-hosted-checks.ts";
import { openHostedSession, patiently, reportFailure } from "./hosted-session.ts";
import { readRecord, readSecondSet, unreadKeys } from "./ai-writing-second-set.ts";

const DIST = resolve(import.meta.dirname, "../dist");
const ROWS = resolve(DIST, "second-set-hosted-rows.jsonl");
const RESULTS = resolve(DIST, "second-set-hosted-results.json");

async function main(): Promise<void> {
  const flags = process.argv.slice(2).join(" ");
  if (!["--look", "--hosted --from-env", "--clean-up"].includes(flags)) {
    throw new Refusal(
      "Use exactly: node scripts/second-set-hosted.ts --look, --hosted --from-env, or --clean-up",
    );
  }
  const content = readContentFiles();
  mkdirSync(DIST, { recursive: true });
  const { cli, clients, rows, look, cleanUp } = await openHostedSession(ROWS, CALCULATION_TABLES);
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

  console.log("S1. Looking, without changing anything ...");
  const plan = await cli("read", "plan");
  const parts = plan.actions as { kind: string; resourceKey: string }[];
  const kinds: Record<string, number> = {};
  for (const { kind } of parts) kinds[kind] = (kinds[kind] ?? 0) + 1;
  console.log(`   Parts of the project: ${JSON.stringify(kinds)}`);
  const isOther = ({ kind }: { kind: string }) => kind === "create" || kind === "drift";
  if (parts.some(isOther)) {
    const names = parts.filter(isOther).map(({ kind, resourceKey }) => `${kind} ${resourceKey}`);
    console.log(`   ${names.slice(0, 20).join(", ")}`);
    throw new Refusal("Stopped: the project differs from the plan. This run changes no structure.");
  }
  const before = await look(CONTENT_TABLES);
  const statesBefore = await states();
  console.log(`   ${JSON.stringify(before)}`);
  console.log(`   Our set now: ${JSON.stringify(statesBefore)}`);
  if (flags === "--look") return;
  if (content.some((item) => !item.check)) {
    throw new Refusal("Stopped: some content has no record of its check.");
  }
  if (unreadKeys(readSecondSet(), readRecord()).length > 0) {
    throw new Refusal("Stopped: some texts were not read by the second company in these words.");
  }
  if (existsSync(ROWS)) {
    throw new Refusal("Stopped: rows of an earlier run are left. Use --clean-up first.");
  }

  console.log("S2. The full size under a made-up name ...");
  const startedAt = new Date().toISOString();
  let report: Awaited<ReturnType<typeof runFullSizeChecks>>;
  let cleaned: { removed: number; left: number };
  try {
    report = await runFullSizeChecks({
      rows,
      outsider: clients.anonymous,
      onRow: (row) => appendFileSync(ROWS, `${JSON.stringify(row)}\n`),
      content,
    });
  } finally {
    console.log("S3. Removing exactly the noted rows ...");
    cleaned = await cleanUp();
    console.log(`   Removed ${cleaned.removed}, left ${cleaned.left}.`);
  }
  const { results, measured } = report;
  for (const r of results) {
    console.log(
      `   ${r.ok ? "PASS" : "FAIL"} ${r.id} ${r.what}${r.reason ? ` (${r.reason})` : ""}`,
    );
  }
  const after = await look(CONTENT_TABLES);
  const same = JSON.stringify(after) === JSON.stringify(before);
  console.log(`   Same as before: ${same}. Measured: ${JSON.stringify(measured)}`);
  if (!same) console.log(`   Now: ${JSON.stringify(after)}`);
  const isGood = results.length === 5 && results.every((r) => r.ok) && cleaned.left === 0 && same;

  let second: Record<string, unknown> | null = null;
  if (isGood) {
    console.log("S4. Adding the new and corrected content as checked by AI ...");
    const { added } = await importer.importItems(content);
    const again = await importer.importItems(content);
    const head = await readContentHead(scopedStore(rows, "content_reader"), DHAN_YOG_CONTENT);
    second = {
      added: added.length,
      addedAgain: again.added.length,
      statesBefore,
      states: await states(),
      published: head !== null,
      now: await look(CONTENT_TABLES),
    };
    console.log(`   ${JSON.stringify(second)}`);
  } else {
    console.log("S4 left out, because something above did not pass.");
  }
  writeFileSync(
    RESULTS,
    `${JSON.stringify({ startedAt, results, measured, cleaned, before, after, second }, null, 2)}\n`,
  );
  if (!isGood) process.exitCode = 1;
}

main().catch(reportFailure);
