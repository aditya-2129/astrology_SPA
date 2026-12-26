/**
 * Phase 12 on the hosted project, steps B1 to B8 of its plan: adds the table for PDF templates,
 * measures the PDF program in one temporary Function and deletes it, checks saving, reading and
 * deleting with made-up orders and files, removes exactly those, compares with the first look, and
 * adds the PDF template and its report definition as "in review". It publishes nothing, touches
 * neither of the two Functions, and cannot call AstrologyAPI. An operator tool: the product never
 * imports it. Only for runs the owner has approved.
 *
 * node --env-file=.env.local scripts/pdf-hosted.ts --look
 * node --env-file=.env.local scripts/pdf-hosted.ts --render
 * node --env-file=.env.local scripts/pdf-hosted.ts --hosted --from-env
 * node --env-file=.env.local scripts/pdf-hosted.ts --clean-up
 *
 * --clean-up only removes made-up rows, files and the test Function that a broken run left.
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
import { Client, Functions, Proxy, Sites } from "node-appwrite";
import { digest } from "@arthaveda/core";
import { importDefinitions, scopedStore } from "@arthaveda/database";
import {
  PRIVATE_FILES_BUCKET_ID,
  createAppwriteFileStore,
  type StorageLike,
} from "@arthaveda/database/appwrite";
import { readContentFiles, readDefinitionFile } from "@arthaveda/infrastructure";
import { Refusal } from "./admin-hosted-local-server.ts";
import { CALCULATION_TABLES } from "./astrology-hosted-checks.ts";
import { outcomeOf } from "./checkout-hosted-checks.ts";
import { CONTENT_TABLES } from "./content-hosted-checks.ts";
import { openHostedSession, patiently, reportFailure } from "./hosted-session.ts";
import { runPdfChecks } from "./pdf-hosted-checks.ts";
import {
  TEST_FUNCTION_ID,
  measureOnAppwrite,
  measureOnSite,
  removeTestFunction,
  removeTestSite,
} from "./pdf-hosted-render.ts";
import { REPORT_TABLES } from "./report-hosted-checks.ts";
import { confirmed } from "./report-hosted-shared.ts";

const DIST = resolve(import.meta.dirname, "../dist");
const ROWS = resolve(DIST, "pdf-hosted-rows.jsonl");
const FILES = resolve(DIST, "pdf-hosted-files.txt");
const saveResult = (name: string, result: object) =>
  writeFileSync(resolve(DIST, name), `${JSON.stringify(result, null, 2)}\n`);
const isOurPart = (key: string) => /^(table|column|index):pdf_templates(\.|$)/.test(key);
const outsideOf = (error: unknown) => {
  const { code, type } = (error ?? {}) as { code?: unknown; type?: unknown };
  return `${Number(code) || "?"} ${/^[a-z_]{1,60}$/.test(String(type)) ? String(type) : ""}`.trim();
};

async function main(): Promise<void> {
  const flags = process.argv.slice(2).join(" ");
  if (!["--look", "--render", "--hosted --from-env", "--clean-up"].includes(flags)) {
    throw new Refusal(
      "Use exactly: node scripts/pdf-hosted.ts --look, --render, --hosted --from-env, or --clean-up",
    );
  }
  mkdirSync(DIST, { recursive: true });
  const { cli, clients, rows, look, cleanUp } = await openHostedSession(ROWS, [
    ...CALCULATION_TABLES,
    ...CONTENT_TABLES,
    ...REPORT_TABLES.filter((table) => table !== "pdf_templates"),
  ]);
  const { endpoint, projectId, apiKey } = clients.config;
  const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
  const functions = new Functions(client);
  const sites = new Sites(client);
  const proxy = new Proxy(client);
  const files = createAppwriteFileStore(clients.storage as unknown as StorageLike);

  /** Names, dates and one digest. A Function that somebody changed meanwhile is noticed. */
  const lookOutside = async () => {
    const { functions: found } = await patiently(() => functions.list());
    const about = found.map((f) => [f.$id, f.$updatedAt, f.deploymentId, f.enabled].join(":"));
    const { total } = await patiently(() =>
      clients.storage.listFiles({ bucketId: PRIVATE_FILES_BUCKET_ID, total: true }),
    );
    return {
      functions: found.map(({ $id }) => $id).sort(),
      functionsDigest: digest(about.sort().join("\n")).slice(0, 16),
      sites: await patiently(async () => (await sites.list()).total).catch(() => "not readable"),
      files: total,
    };
  };
  const removeFiles = async () => {
    const noted = existsSync(FILES) ? readFileSync(FILES, "utf8").split("\n").filter(Boolean) : [];
    const left: string[] = [];
    for (const id of new Set(noted)) await files.remove(id).catch(() => left.push(id));
    if (left.length === 0) rmSync(FILES, { force: true });
    else writeFileSync(FILES, `${left.join("\n")}\n`);
    return { removed: new Set(noted).size - left.length, left: left.length };
  };

  /** Both, whatever becomes of the first. */
  const removeTest = async () => {
    const isFunctionGone = await removeTestFunction(functions).catch(() => false);
    const isSiteGone = await removeTestSite(sites, proxy).catch(() => false);
    return isFunctionGone && isSiteGone;
  };

  if (flags === "--clean-up") {
    const made = { files: await removeFiles(), rows: await cleanUp() };
    const isGone = await removeTest();
    console.log(`Noted and removed: ${JSON.stringify(made)}. Test gone: ${isGone}`);
    if (!isGone || made.files.left + made.rows.left > 0) process.exitCode = 1;
    return;
  }

  console.log("B1. Looking, without changing anything ...");
  const plan = await cli("read", "plan");
  const parts = plan.actions as { kind: string; resourceKey: string }[];
  const creates = parts.filter(({ kind }) => kind === "create").map((part) => part.resourceKey);
  const untouched = await look();
  const outside = await lookOutside();
  console.log(`   ${JSON.stringify(untouched)}`);
  console.log(`   ${JSON.stringify(outside)}`);
  console.log(`   To add: ${JSON.stringify(creates)}`);
  if (parts.some(({ kind }) => kind === "drift") || !creates.every(isOurPart)) {
    throw new Refusal("Stopped: the project differs from the plan by more than the new table.");
  }
  if (outside.functions.join() !== "delivery-engine,report-engine" || outside.files !== 0) {
    throw new Refusal("Stopped: the Functions or files are not as expected.");
  }
  if (flags === "--look") return;

  if (flags === "--render") {
    console.log("B3. One temporary Function with made-up reports ...");
    const measured: Record<string, object> = {};
    try {
      measured.function = await measureOnAppwrite(functions);
    } catch (error) {
      measured.function = { refused: outsideOf(error) };
      // Only this answer was the condition for a Site.
      if (outsideOf(error) !== "403 additional_resource_not_allowed") throw error;
      console.log(`   Refused (${outsideOf(error)}). The same as a temporary Site ...`);
      measured.site = await measureOnSite(sites, proxy).catch((problem: unknown) => ({
        refused: outsideOf(problem),
      }));
      console.log(JSON.stringify(measured, null, 1));
    } finally {
      console.log(`B4. Deleting ${TEST_FUNCTION_ID} ...`);
      const isGone = await removeTest();
      console.log(`   Gone: ${isGone}`);
      if (!isGone) process.exitCode = 1;
    }
    const after = await lookOutside();
    const isSame = JSON.stringify(after) === JSON.stringify(outside);
    console.log(`   The two Functions are unchanged: ${isSame}`);
    if (!isSame) process.exitCode = 1;
    saveResult("pdf-hosted-render.json", { measured, before: outside, after });
    return;
  }

  if (existsSync(ROWS) || existsSync(FILES)) {
    throw new Refusal("Stopped: rows or files of an earlier run are left. Use --clean-up first.");
  }
  if (creates.length > 0) {
    console.log("B2. Adding the table ...");
    await cli("apply", "apply", "--plan-hash", String(plan.planHash));
  }
  const second = await cli("read", "plan");
  const again = await cli("apply", "apply", "--plan-hash", String(second.planHash));
  const verified = await cli("read", "verify");
  const repeat = { created: again.createdCount, ledgerWrites: again.ledgerWrites };
  console.log(`   Second time: ${JSON.stringify(repeat)}. Matching parts: ${verified.matchCount}.`);

  const before = await look(["pdf_templates"]);
  const startedAt = new Date().toISOString();
  /** A store without any rights may also say that there is nothing. */
  const closedFor = async (action: () => Promise<unknown>) => {
    const answer = await outcomeOf(action);
    if (answer !== "other") return answer;
    const said = await action().then(() => "allowed", outsideOf);
    return /^404 storage_(file|bucket)_not_found$/.test(said) ? "hidden" : said;
  };
  const stranger = (fileId: string) => closedFor(() => clients.anonymous.getFile(fileId));
  console.log("B5. Made-up orders and their PDFs (a few minutes) ...");
  let report: Awaited<ReturnType<typeof runPdfChecks>>;
  let cleaned: {
    files: { removed: number; left: number };
    rows: { removed: number; left: number };
  };
  const strangers: Record<string, string> = {};
  try {
    report = await runPdfChecks({
      rows,
      files,
      stranger,
      outsider: clients.anonymous,
      onRow: (row) => appendFileSync(ROWS, `${JSON.stringify(row)}\n`),
      onFile: (id) => appendFileSync(FILES, `${id}\n`),
      content: readContentFiles(),
    });
    strangers.listFiles = await closedFor(() => clients.anonymous.listFiles());
    strangers.createFile = await closedFor(() => clients.anonymous.createFile("pdf_stranger"));
    strangers.templates = await closedFor(() => clients.anonymous.listRows("pdf_templates"));
  } finally {
    console.log("B6. Removing exactly the noted files and rows ...");
    cleaned = { files: await removeFiles(), rows: await cleanUp() };
    // One dropped connection must not leave anything behind.
    for (let more = 1; cleaned.files.left + cleaned.rows.left > 0 && more <= 3; more += 1) {
      const next = { files: await removeFiles(), rows: await cleanUp() };
      cleaned = {
        files: { removed: cleaned.files.removed + next.files.removed, left: next.files.left },
        rows: { removed: cleaned.rows.removed + next.rows.removed, left: next.rows.left },
      };
    }
    console.log(`   ${JSON.stringify(cleaned)}`);
  }
  const { results, measured } = report;
  for (const r of results) {
    const reason = r.reason ? ` (${r.reason})` : "";
    console.log(`   ${r.ok ? "PASS" : "FAIL"} ${r.id} ${r.what}${reason}`);
  }

  console.log("B7. Comparing ...");
  const after = await look(["pdf_templates"]);
  const outsideAfter = await lookOutside();
  const isClosed = Object.values(strangers).every((answer) =>
    ["refused", "hidden"].includes(answer),
  );
  // The list of migrations is kept in the settings and gets one line when a table was added.
  const isExpected = ([table, total]: [string, number]) =>
    after.rows[table] === total + (table === "settings" && creates.length > 0 ? 1 : 0);
  const same =
    JSON.stringify(after) === JSON.stringify(before) &&
    JSON.stringify(outsideAfter) === JSON.stringify(outside) &&
    Object.entries(untouched.rows).every(isExpected);
  console.log(`   Same as before: ${same}. Strangers: ${JSON.stringify(strangers)}`);
  console.log(`   Measured: ${JSON.stringify(measured)}`);
  if (!same) console.log(`   Now: ${JSON.stringify({ after, outsideAfter })}`);
  const passed = results.filter((r) => r.ok).length;
  console.log(`   ${passed} of ${results.length} passed.`);
  const left = cleaned.files.left + cleaned.rows.left;
  const isGood = passed === results.length && left === 0 && same && isClosed;

  let added: Record<string, unknown> | null = null;
  if (isGood) {
    console.log("B8. Adding the PDF template and the report that names it, as in review ...");
    const store = scopedStore(rows, "definition_import");
    const first = await confirmed(() => importDefinitions(store, readDefinitionFile()));
    const repeated = await confirmed(() => importDefinitions(store, readDefinitionFile()));
    added = {
      definitions: first.created,
      again: repeated.created.length,
      now: await look(["pdf_templates"]),
    };
    console.log(`   ${JSON.stringify(added)}`);
  } else {
    console.log("B8 left out, because something above did not pass.");
    process.exitCode = 1;
  }
  const table = { created: creates, repeat, matching: verified.matchCount };
  saveResult("pdf-hosted-results.json", {
    ...{ startedAt, table, strangers, results, measured, cleaned },
    ...{ untouched, before, after, outside, outsideAfter, added },
  });
}

main().catch(reportFailure);
