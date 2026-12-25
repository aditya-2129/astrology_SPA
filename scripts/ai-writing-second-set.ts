/**
 * The list of the second set's reading and the record of what was read. Nothing here can send:
 * only second-set-reading.ts does. See docs/second-set/implementation-plan.md section 11.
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
export const MOST_SECOND_SET = 40;
const MOST_READINGS = 20;
const MOST_PLANTED = 4;
const IN_A_GROUP = 8;
const ROOT = resolve(import.meta.dirname, "..");
const json = (file: string): unknown =>
  JSON.parse(readFileSync(resolve(ROOT, "content/writing", file), "utf8"));

export function readSecondSet() {
  const workshop = readWorkshop();
  // The texts of Phase 11 came later and have their own list.
  const newKeys = workshop.newKeys.filter((key) => !REPORT_TEXT_KEYS.includes(key));
  const planted = json("second-set-planted.json") as PlantedFile;
  // Groups of texts that were corrected and are read once more. Only ever added to.
  const again = json("second-set-again.json") as readonly (readonly string[])[];
  const prompts = createPrompts(workshop.library, workshop.files, planted.mistakes);
  return { ...workshop, newKeys, planted, again, prompts };
}

export type SecondSet = ReturnType<typeof readSecondSet>;
export const READ_FILE = resolve(ROOT, "content/writing/second-set-read.json");
export const readRecord = (): Record<string, string> =>
  json("second-set-read.json") as Record<string, string>;

/** Every text that the second company reads, in groups of eight. */
function groupsOf({ newKeys }: SecondSet): string[][] {
  // Changed in the second set, so they are read again as well.
  const all = [...newKeys, "title.strengths_weaknesses", "period.second", "period.eleventh"];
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
  const keysOf = new Map<string, readonly string[]>([
    ...groupsOf(files).map((keys, at) => [`second set L5 group ${at + 1}`, keys] as const),
    ...files.again.map((keys, at) => [`second set L6 group ${at + 1}`, keys] as const),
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
  const groups = groupsOf(files);
  if (groups.length > MOST_READINGS || planted.groups.length > MOST_PLANTED) {
    throw new Error("More lines than approved");
  }
  const reading = (step: Step) => (keys: readonly string[], at: number) => {
    const { request, given } = prompts.secondReading({
      model: MODEL,
      keys,
      isPlanted: step === "L4",
    });
    return {
      id: `second set ${step} group ${at + 1}`,
      step,
      task: "second_reading" as const,
      about: `group ${at + 1}`,
      request,
      read: (raw: string) => readFindings(raw, given),
    };
  };
  const drafts = [
    {
      id: "second set L1",
      step: "L1" as const,
      task: "hello" as const,
      about: "one general sentence",
      request: prompts.hello(MODEL),
      read: (raw: string) => (readHello(raw) ? true : null),
    },
    ...planted.groups.map(reading("L4")),
    ...groups.map(reading("L5")),
    ...again.map(reading("L6")),
  ];
  if (drafts.length > MOST_SECOND_SET) throw new Error("More lines than approved");
  const lines = drafts.map((draft, at): Line => ({
    ...draft,
    no: at + 1,
    provider: "groq",
    model: MODEL,
    language: null,
  }));
  // From the end, so that a place never belongs to a line and to the reserve in turn.
  const free = MOST_SECOND_SET - lines.length;
  const reserve = Array.from({ length: free }, (_, at) => MOST_SECOND_SET - at);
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
    const step = list.lines.find((l) => l.id === answer.line)?.step;
    // What was made of it on the day, because corrected texts no longer fit its quotes.
    const result = answer.result as { findings?: readonly ReadingFinding[] } | true | null;
    if (result === null || result === true) {
      console.log(`${answer.line}: ${result ? "answered" : "wrong form"}`);
      continue;
    }
    const findings = result.findings ?? [];
    if (step === "L4") {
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
