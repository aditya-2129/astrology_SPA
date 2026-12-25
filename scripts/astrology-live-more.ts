/**
 * REAL, PAID CALLS to AstrologyAPI: at most 24 requests and 3 rupees, once. NOT APPROVED YET. The
 * approval of the Phase 08 plan does not cover it: the owner has to approve exactly this amount in
 * words first. See docs/phase-08/implementation-plan.md section 16.
 *
 * node --env-file=.env.local scripts/astrology-live-more.ts --second-paid-test-approved-up-to-inr=3
 *
 * It takes ASTROLOGY_API_KEY and never shows, saves or logs it. Raw answers stay in dist/, which
 * is not in Git. A second run is refused by a mark in the user's own folder.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { createLiveSender } from "@arthaveda/astrology/live";
import { runMoreLiveChecks } from "./astrology-live-more-checks.ts";

const DIST = resolve(import.meta.dirname, "../dist");
const HOME = resolve(homedir(), ".arthaveda");
const MARK = resolve(HOME, "astrology-live-more-started.txt");
const ANSWERS = resolve(DIST, "astrology-live-more-answers.jsonl");
const RESULTS = resolve(DIST, "astrology-live-more-results.json");

async function main(): Promise<void> {
  if (process.argv.slice(2).join(" ") !== "--second-paid-test-approved-up-to-inr=3") {
    console.error("Refused: these calls cost money and need the owner's separate approval.");
    process.exitCode = 1;
    return;
  }
  const nowIso = new Date().toISOString();
  const sender = createLiveSender({ token: process.env.ASTROLOGY_API_KEY ?? "" });
  mkdirSync(DIST, { recursive: true });
  mkdirSync(HOME, { recursive: true });
  // "wx" fails when the file exists, also for two runs at the same moment.
  writeFileSync(MARK, `${nowIso}\n`, { flag: "wx" });
  const report = await runMoreLiveChecks({
    sender,
    nowIso,
    onRequest: (no, path) => appendFileSync(MARK, `${no} ${path}\n`),
    onReply: (no, path, reply) =>
      appendFileSync(ANSWERS, `${JSON.stringify({ no, path, ...reply })}\n`),
  });
  writeFileSync(RESULTS, `${JSON.stringify({ startedAt: nowIso, ...report }, null, 2)}\n`);
  for (const r of report.results) console.log(JSON.stringify(r));
  console.log(
    `${report.requests} requests, at most INR ${(report.highestMicros / 1e6).toFixed(2)}. ` +
      (report.stopped ? `Stopped early: ${report.stopped}.` : "Complete."),
  );
  if (report.stopped) process.exitCode = 1;
}

main().catch((error: unknown) => {
  const again = (error as { code?: unknown } | null)?.code === "EEXIST";
  // Any other error could hold a request, and so the key.
  console.error(again ? "Refused: it already ran once." : "It stopped with an error.");
  process.exitCode = 1;
});
