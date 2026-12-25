/**
 * Writes content/dhan-yog/checks.json from the verdicts of the separate AI check. It refuses
 * anything that did not pass every point that applies. The record belongs to the exact words: after any
 * change they count as a draft again. Words that were not changed keep the record they have.
 *
 * node scripts/record-content-checks.ts <verdicts.json> <notes.json> <yyyy-mm-dd>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHECK_POINTS, digestCanonical, parseCheckRecord } from "@arthaveda/core";
import { DHAN_YOG_FILES, checkName, readContentFiles } from "@arthaveda/infrastructure";

type Verdict = Record<string, string>;
const [verdictFile, noteFile, checkedOn] = process.argv.slice(2);
if (!verdictFile || !noteFile || !checkedOn) throw new Error("Three arguments are needed");
const read = <T>(file: string) => JSON.parse(readFileSync(file, "utf8")) as T;
const verdicts = read<Record<string, Verdict>>(verdictFile);
const notes = read<Record<string, string>>(noteFile);
const shares = read<Record<string, number | null>>(join(DHAN_YOG_FILES, "shares.json"));

/**
 * A point may be left out only where it cannot apply: a rule has a source but no sentences, an
 * English text has no Hindi, and titles, names and sentences about the report have no verse.
 */
function isLeftOut(name: string, point: string): boolean {
  const [key, language] = name.split("/") as [string, string?];
  if (!language) return point !== "source";
  if (point === "hindi") return language === "en";
  return point === "source" && /^(frame|title|words)\./.test(key);
}
const failed: string[] = [];
const checks: Record<string, unknown> = {};
for (const item of readContentFiles()) {
  const name = item.kind === "rule" ? checkName(item.key) : checkName(item.key, item.language);
  if (item.check) {
    checks[name] = { words: digestCanonical(item.definition), check: item.check };
    continue;
  }
  const verdict = verdicts[name];
  const isPassed = (point: string) =>
    verdict?.[point] === "pass" || (verdict?.[point] === "n/a" && isLeftOut(name, point));
  if (!CHECK_POINTS.every(isPassed)) {
    failed.push(name);
    continue;
  }
  checks[name] = {
    words: digestCanonical(item.definition),
    check: parseCheckRecord({
      schema: 1,
      by: "ai",
      checkedOn,
      passed: [...CHECK_POINTS],
      note: notes[name] ?? "Passed every point that applies.",
      share: item.kind === "rule" ? (shares[item.key] ?? null) : null,
    }),
  };
}
if (failed.length > 0) throw new Error(`Not passed: ${failed.join(", ")}`);
writeFileSync(join(DHAN_YOG_FILES, "checks.json"), `${JSON.stringify(checks, null, 2)}\n`);
console.log(`${Object.keys(checks).length} checks recorded`);
