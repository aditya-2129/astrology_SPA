/**
 * A second company's AI reads the texts of the second set: does the Hindi say what the English says?
 * At most 40 free requests to Groq, once, as approved by the owner on 25 December 2026. Without
 * --live every answer is made up. See docs/second-set/implementation-plan.md section 11.
 *
 * node scripts/second-set-reading.ts --steps=L1,L4,L5
 * node --env-file=.env.local scripts/second-set-reading.ts --live --account-shown-free --steps=L1
 * node --env-file=.env.local scripts/second-set-reading.ts --live --account-shown-free --steps=L4,L5
 * node scripts/second-set-reading.ts --results [--live]
 *
 * An answer counts only for the words that were sent. content/writing/second-set-read.json holds
 * the checksum of the words read for each text, and every live run names what is still unread.
 *
 * --account-shown-free: this account's own page was looked at today and shows no billing.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { digest } from "@arthaveda/core";
import {
  createPrompts,
  readFindings,
  readHello,
  type FreeModel,
  type ReadingFinding,
} from "@arthaveda/writing";
import { createGroqSender } from "@arthaveda/writing/live";
import { readWorkshop } from "./ai-writing-files.ts";
import {
  scoreReading,
  type ApprovedList,
  type Line,
  type PlantedFile,
  type Step,
} from "./ai-writing-list.ts";
import { runList, type SavedAnswer } from "./ai-writing-runs.ts";
import { copyingSender } from "./ai-writing-simulated.ts";

const MODEL = "openai/gpt-oss-120b" satisfies FreeModel;
/** Approved. More needs a new approval. */
export const MOST_SECOND_SET = 40;
const MOST_READINGS = 20;
const MOST_PLANTED = 4;
const IN_A_GROUP = 8;
const STEPS = ["L1", "L4", "L5", "L6"] as const satisfies readonly Step[];
const TERMS_READ_UNTIL = "2027-01-05T00:00:00.000Z";
const ROOT = resolve(import.meta.dirname, "..");
const json = (file: string): unknown =>
  JSON.parse(readFileSync(resolve(ROOT, "content/writing", file), "utf8"));

export function readSecondSet() {
  const workshop = readWorkshop();
  const planted = json("second-set-planted.json") as PlantedFile;
  // Groups of texts that were corrected and are read once more. Only ever added to.
  const again = json("second-set-again.json") as readonly (readonly string[])[];
  const prompts = createPrompts(workshop.library, workshop.files, planted.mistakes);
  return { ...workshop, planted, again, prompts };
}

type SecondSet = ReturnType<typeof readSecondSet>;
const READ_FILE = resolve(ROOT, "content/writing/second-set-read.json");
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

const savedAnswers = (folder: string): SavedAnswer[] =>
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

function showResults(folder: string, files: SecondSet, list: ApprovedList) {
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

function sayUnread(files: SecondSet, record: Readonly<Record<string, string>>): void {
  const unread = unreadKeys(files, record);
  if (unread.length === 0) return console.log("Every text was read in its present words.");
  console.log(`Not read in their present words (${unread.length}): ${unread.join(", ")}`);
  process.exitCode = 1;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      live: { type: "boolean", default: false },
      results: { type: "boolean", default: false },
      "account-shown-free": { type: "boolean", default: false },
      steps: { type: "string", default: STEPS.join(",") },
    },
  });
  const steps = values.steps.split(",") as Step[];
  if (!steps.every((s) => (STEPS as readonly Step[]).includes(s))) throw new Error("name");
  const files = readSecondSet();
  const list = secondSetList(files);
  const answers = resolve(ROOT, "dist", `second-set-reading${values.live ? "" : "-simulated"}`);
  if (values.results) {
    showResults(answers, files, list);
    return sayUnread(files, readRecord());
  }
  if (values.live && Date.now() >= Date.parse(TERMS_READ_UNTIL)) {
    throw new Error("Refused: read the terms again first");
  }
  if (values.live && !values["account-shown-free"]) {
    throw new Error("Refused: the account was not shown to be free");
  }
  const end = await runList({
    list,
    settings: {
      ...files.settings,
      requestsAtMost: {
        "gemini-3.8-flash": 0,
        "gemini-helium": 0,
        "gemini-3.5-flash-lite": 0,
        [MODEL]: MOST_SECOND_SET,
      },
    },
    steps,
    senders: {
      groq: values.live
        ? createGroqSender({ key: process.env.GROQ_API_KEY ?? "" })
        : copyingSender("groq"),
    },
    places: values.live
      ? resolve(homedir(), ".arthaveda", "second-set-reading")
      : resolve(answers, "places"),
    answers,
    otherPlaces: values.live ? [resolve(homedir(), ".arthaveda", "ai-writing-phase-10")] : [],
    now: Date.now,
    sleep: values.live ? (ms) => sleep(ms) : async () => undefined,
    say: (line) => console.log(line),
    isFirstSeparate: values.live,
  });
  console.log(`${values.live ? "Real" : "Made-up"} answers: ${end}.`);
  if (end === "stopped") console.error("STOPPED: a sign of billing. Nothing more is sent.");
  if (end !== "complete") process.exitCode = 1;
  if (!values.live) return;
  const record = addReadTexts(files, savedAnswers(answers), readRecord());
  writeFileSync(READ_FILE, `${JSON.stringify(record, null, 2)}\n`);
  sayUnread(files, record);
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  main().catch((error: unknown) => {
    // Only our own short sentences. Any other error could hold a request, and so the key.
    const message = error instanceof Error ? error.message : "";
    const isOurs =
      /^(?:Refused: [a-z ]+|More lines than approved|[A-Z_]+ is missing or has the wrong form)$/i;
    console.error(isOurs.test(message) ? message : "It stopped with an error.");
    process.exitCode = 1;
  });
}
