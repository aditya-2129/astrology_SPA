/**
 * The lists of what a second company's AI reads, and the record of what was read. Nothing here can
 * send: only second-set-reading.ts does. See docs/second-set/implementation-plan.md section 11 and
 * docs/phase-11/implementation-plan.md section 17.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { REPORT_TEXT_KEYS, digest } from "@arthaveda/core";
import {
  createPrompts,
  readFindings,
  readHello,
  type FreeModel,
  type ReadingFinding,
} from "@arthaveda/writing";
import { readWorkshop } from "./ai-writing-files.ts";
import {
  scoreReading,
  type ApprovedList,
  type Line,
  type PlantedFile,
  type Step,
} from "./ai-writing-list.ts";
import type { SavedAnswer } from "./ai-writing-runs.ts";

export const MODEL = "openai/gpt-oss-120b" satisfies FreeModel;
/** Approved. More needs a new approval. */
export const READINGS = {
  "second-set": { name: "second set", most: 40, mostReadings: 20, mostPlanted: 4 },
  // No greeting: the first pairs with planted mistakes also test the connection.
  "phase-11": { name: "phase 11", most: 20, mostReadings: 10, mostPlanted: 2 },
} as const;
export type Reading = keyof typeof READINGS;
export const isReading = (value: string): value is Reading => Object.hasOwn(READINGS, value);
const IN_A_GROUP = 8;
const ROOT = resolve(import.meta.dirname, "..");
const json = (file: string): unknown =>
  JSON.parse(readFileSync(resolve(ROOT, "content/writing", file), "utf8"));

export function readSecondSet(reading: Reading = "second-set") {
  const workshop = readWorkshop();
  // The texts of Phase 11 came later and have their own list, which also names the changed ones.
  const newKeys =
    reading === "phase-11"
      ? (json("phase-11-texts.json") as readonly string[])
      : workshop.newKeys.filter((key) => !REPORT_TEXT_KEYS.includes(key));
  const planted = json(`${reading}-planted.json`) as PlantedFile;
  // Groups of texts that were corrected and are read once more. Only ever added to.
  const again = json(`${reading}-again.json`) as readonly (readonly string[])[];
  const prompts = createPrompts(workshop.library, workshop.files, planted.mistakes);
  return { ...workshop, reading, newKeys, planted, again, prompts };
}

export type SecondSet = ReturnType<typeof readSecondSet>;
export const readFileOf = (reading: Reading) =>
  resolve(ROOT, `content/writing/${reading}-read.json`);
export const readRecord = (reading: Reading = "second-set"): Record<string, string> =>
  json(`${reading}-read.json`) as Record<string, string>;

/** Every text that the second company reads, in groups of eight. */
function groupsOf({ reading, newKeys }: SecondSet): string[][] {
  // Changed in the second set, so they are read again as well.
  const changed = ["title.strengths_weaknesses", "period.second", "period.eleventh"];
  const all = reading === "second-set" ? [...newKeys, ...changed] : newKeys;
  const groups: string[][] = [];
  for (let at = 0; at < all.length; at += IN_A_GROUP) groups.push(all.slice(at, at + IN_A_GROUP));
  return groups;
}
const wordsOf = ({ library }: SecondSet, key: string) =>
  digest(JSON.stringify([library.texts[key]!.en, library.texts[key]!.hi]));

/** Texts whose present words the second company has not seen. */
export const unreadKeys = (files: SecondSet, record: Readonly<Record<string, string>>) =>
  groupsOf(files)
    .flat()
    .filter((key) => record[key] !== wordsOf(files, key));

/** Adds the texts of every saved answer that was given to exactly the present request. */
export function addReadTexts(
  files: SecondSet,
  answers: readonly Pick<SavedAnswer, "line" | "inputChecksum" | "result">[],
  record: Readonly<Record<string, string>>,
): Record<string, string> {
  const added = { ...record };
  const { name } = READINGS[files.reading];
  const keysOf = new Map<string, readonly string[]>([
    ...groupsOf(files).map((keys, at) => [`${name} L5 group ${at + 1}`, keys] as const),
    ...files.again.map((keys, at) => [`${name} L6 group ${at + 1}`, keys] as const),
  ]);
  const { lines } = secondSetList(files);
  for (const { line, inputChecksum, result } of answers) {
    const request = lines.find((l) => l.id === line)?.request;
    if (!request || result === null || digest(request.input) !== inputChecksum) continue;
    for (const key of keysOf.get(line) ?? []) added[key] = wordsOf(files, key);
  }
  return added;
}

export const savedAnswers = (folder: string): SavedAnswer[] =>
  existsSync(folder)
    ? readdirSync(folder)
        .filter((f) => /^\d\d\.json$/.test(f))
        .map((f) => JSON.parse(readFileSync(resolve(folder, f), "utf8")) as SavedAnswer)
    : [];

/** Place 1 is the greeting, then planted mistakes, then the texts, then corrected ones. */
export function secondSetList(files: SecondSet): ApprovedList {
  const { prompts, planted, again } = files;
  const { name, most, mostReadings, mostPlanted } = READINGS[files.reading];
  const groups = groupsOf(files);
  if (groups.length > mostReadings || planted.groups.length > mostPlanted) {
    throw new Error("More lines than approved");
  }
  const hasHello = files.reading === "second-set";
  const reading = (wanted: Step) => (keys: readonly string[], at: number) => {
    const step = wanted === "L4" && at === 0 && !hasHello ? "L1" : wanted;
    const { request, given } = prompts.secondReading({
      model: MODEL,
      keys,
      isPlanted: wanted === "L4",
    });
    return {
      id: `${name} ${step} group ${at + 1}`,
      step,
      task: "second_reading" as const,
      about: `group ${at + 1}`,
      request,
      read: (raw: string) => readFindings(raw, given),
    };
  };
  const drafts = [
    ...(hasHello
      ? [
          {
            id: `${name} L1`,
            step: "L1" as const,
            task: "hello" as const,
            about: "one general sentence",
            request: prompts.hello(MODEL),
            read: (raw: string) => (readHello(raw) ? true : null),
          },
        ]
      : []),
    ...planted.groups.map(reading("L4")),
    ...groups.map(reading("L5")),
    ...again.map(reading("L6")),
  ];
  if (drafts.length > most) throw new Error("More lines than approved");
  const lines = drafts.map((draft, at): Line => ({
    ...draft,
    no: at + 1,
    provider: "groq",
    model: MODEL,
    language: null,
  }));
  // From the end, so that a place never belongs to a line and to the reserve in turn.
  const reserve = Array.from({ length: most - lines.length }, (_, at) => most - at);
  return {
    lines,
    reserve: {
      "gemini-3.8-flash": [],
      "gemini-helium": [],
      "gemini-3.5-flash-lite": [],
      [MODEL]: reserve,
    },
  };
}

export function showResults(folder: string, files: SecondSet, list: ApprovedList) {
  const { planted, library } = files;
  const textOf = (key: string, language: "en" | "hi") => library.texts[key]![language];
  for (const answer of savedAnswers(folder)) {
    const line = list.lines.find((l) => l.id === answer.line);
    // What was made of it on the day, because corrected texts no longer fit its quotes.
    const result = answer.result as { findings?: readonly ReadingFinding[] } | true | null;
    if (result === null || result === true) {
      console.log(`${answer.line}: ${result ? "answered" : "wrong form"}`);
      continue;
    }
    const findings = result.findings ?? [];
    if (line?.step === "L4" || line?.step === "L1") {
      const at = Number(/group (\d+)$/.exec(answer.line)![1]) - 1;
      const mistakes = planted.mistakes.filter((m) => planted.groups[at]!.includes(m.key));
      const score = scoreReading(findings, mistakes, textOf);
      console.log(`${answer.line}: found ${score.found.length} of ${mistakes.length}`);
      continue;
    }
    console.log(`${answer.line}: ${findings.length} findings`);
    for (const f of findings) console.log(`  ${f.key} ${f.kind}: ${f.why}\n    ${f.hindi}`);
  }
}
