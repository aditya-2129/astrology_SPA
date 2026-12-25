/**
 * Reads the saved answers and sends nothing: what the checks said, how many planted mistakes were
 * found, and the samples without names for a judge. The key to the names is a file of its own.
 *
 * node scripts/ai-writing-results.ts [--simulated]
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { CONTENT_LANGUAGES, digest } from "@arthaveda/core";
import type { ReadingFinding, Verdict, WrittenSentence } from "@arthaveda/writing";
import { readWorkshop } from "./ai-writing-files.ts";
import { SAMPLES, approvedList, scoreReading } from "./ai-writing-list.ts";
import type { SavedAnswer } from "./ai-writing-runs.ts";

const DIST = resolve(import.meta.dirname, "../dist");
const folder = process.argv.includes("--simulated") ? "ai-writing-simulated" : "ai-writing";
const { library, keys, planted, prompts } = readWorkshop();
const { lines } = approvedList(prompts, library, keys, planted);
const textOf = (key: string, language: "en" | "hi") => library.texts[key]![language];

const saved = readdirSync(resolve(DIST, folder))
  .filter((file) => /^\d\d\.json$/.test(file))
  .map((file) => JSON.parse(readFileSync(resolve(DIST, folder, file), "utf8")) as SavedAnswer);
/** Read again with today's checks, not with those of the day of the request. */
const answers = saved.flatMap((answer) => {
  const line = lines.find((l) => l.id === answer.line);
  if (!line) return [];
  if (digest(line.request.input) !== answer.inputChecksum) {
    console.log(`${answer.line}: our texts have changed since then`);
  }
  return [{ ...answer, planned: line, result: line.read(answer.text) }];
});

interface Chapter {
  readonly sentences: readonly WrittenSentence[];
  readonly verdict: Verdict;
}
interface Reading {
  readonly findings: readonly ReadingFinding[];
  readonly dropped: number;
}
const samples: { chapter: string; language: string; by: string; text: string }[] = [];
const report: unknown[] = [];
for (const { planned, model, result, tokensIn, tokensOut } of answers) {
  const base = { line: planned.id, tokensIn, tokensOut };
  if (result === null) {
    report.push({ ...base, outcome: "wrong form" });
  } else if (planned.task === "chapter") {
    const { sentences, verdict } = result as Chapter;
    const text = sentences.map((s) => s.text).join(" ");
    report.push({ ...base, outcome: verdict.passed ? "passed" : verdict.problems });
    if (planned.step === "L2") {
      samples.push({ chapter: planned.about, language: planned.language!, by: model, text });
    }
  } else if (planned.step === "L4") {
    const { findings, dropped } = result as Reading;
    const group = planted.groups.findIndex((_, at) => planned.about === `group ${at + 1}`);
    const mistakes = planted.mistakes.filter((m) => planted.groups[group]!.includes(m.key));
    const score = scoreReading(findings, mistakes, textOf);
    const missed = mistakes.map((m) => m.key).filter((key) => !score.found.includes(key));
    report.push({ ...base, ...score, missed, dropped, findings });
  } else if (planned.step === "L5") {
    report.push({ ...base, ...(result as Reading) });
  } else {
    report.push({ ...base, outcome: "answered" });
  }
}
for (const { birth, chapter, keys: used } of SAMPLES) {
  for (const language of CONTENT_LANGUAGES) {
    const text = used.map((key) => textOf(key, language)).join(" ");
    samples.push({ chapter: `${birth} ${chapter}`, language, by: "approved", text });
  }
}

const names: Record<string, string> = {};
const pack = SAMPLES.flatMap(({ birth, chapter, keys: used }, at) =>
  CONTENT_LANGUAGES.map((language) => {
    const id = `${at + 1}-${language}`;
    const own = samples
      .filter((s) => s.chapter === `${birth} ${chapter}` && s.language === language)
      // An order that nobody chose, and the same one each time.
      .sort((a, b) => digest(`${id}${a.by}`).localeCompare(digest(`${id}${b.by}`)));
    return {
      id,
      title: textOf(`title.${chapter}`, language),
      statements: used.map((key) => ({ english: textOf(key, "en"), hindi: textOf(key, "hi") })),
      versions: own.map(({ by, text }, place) => {
        const label = String.fromCharCode(65 + place);
        names[`${id} ${label}`] = by;
        return { label, text };
      }),
    };
  }),
);
const write = (name: string, value: unknown) =>
  writeFileSync(resolve(DIST, name), `${JSON.stringify(value, null, 2)}\n`);
write(`${folder}-report.json`, report);
write(`${folder}-judge.json`, pack);
write(`${folder}-judge-names.json`, names);
for (const entry of report) console.log(JSON.stringify(entry));
