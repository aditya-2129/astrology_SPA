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
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { createGroqSender } from "@arthaveda/writing/live";
import type { Step } from "./ai-writing-list.ts";
import { runList } from "./ai-writing-runs.ts";
import {
  MODEL,
  MOST_SECOND_SET,
  READ_FILE,
  addReadTexts,
  readRecord,
  readSecondSet,
  savedAnswers,
  secondSetList,
  showResults,
  unreadKeys,
  type SecondSet,
} from "./ai-writing-second-set.ts";
import { copyingSender } from "./ai-writing-simulated.ts";

const STEPS = ["L1", "L4", "L5", "L6"] as const satisfies readonly Step[];
const TERMS_READ_UNTIL = "2027-01-05T00:00:00.000Z";
const ROOT = resolve(import.meta.dirname, "..");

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

main().catch((error: unknown) => {
  // Only our own short sentences. Any other error could hold a request, and so the key.
  const message = error instanceof Error ? error.message : "";
  const isOurs =
    /^(?:Refused: [a-z ]+|More lines than approved|[A-Z_]+ is missing or has the wrong form)$/i;
  console.error(isOurs.test(message) ? message : "It stopped with an error.");
  process.exitCode = 1;
});
