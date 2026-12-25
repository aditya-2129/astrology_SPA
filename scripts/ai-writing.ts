/**
 * The workshop: asks free AI models about our general texts, never about an order. At most 55
 * requests, once, as approved by the owner on 25 December 2026. Without --live every answer is
 * made up. See docs/phase-10/implementation-plan.md section 18.
 *
 * node scripts/ai-writing.ts --steps=L1,L2
 * node --env-file=.env.local scripts/ai-writing.ts --live --steps=L1 --account-shown-free=gemini
 * node --env-file=.env.local scripts/ai-writing.ts --live --steps=L2,L3,L4,L5 \
 *   --account-shown-free=gemini --requests-seen-there=gemini
 *
 * --account-shown-free: this account's own page was looked at today and shows no billing.
 * --requests-seen-there: the first request (L1) appeared on that same account's page.
 *
 * The keys are never shown, saved or logged. The places stand in the user's own folder, so neither
 * cleaning the project nor a second copy of it gives more requests.
 */
import { homedir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { AI_PROVIDERS, type AiProvider, type AiSender } from "@arthaveda/writing";
import { createGeminiSender, createGroqSender } from "@arthaveda/writing/live";
import { readWorkshop } from "./ai-writing-files.ts";
import { STEPS, approvedList, type Step } from "./ai-writing-list.ts";
import { runList } from "./ai-writing-runs.ts";
import { copyingSender } from "./ai-writing-simulated.ts";

/** Google changes its use policy on this day. Read the terms of both again, then move it. */
const TERMS_READ_UNTIL = "2027-01-05T00:00:00.000Z";
const DIST = resolve(import.meta.dirname, "../dist");

function named<T extends string>(value: string, allowed: readonly T[]): T[] {
  const names = value.split(",").filter((n) => n !== "");
  if (!names.every((n) => (allowed as readonly string[]).includes(n))) throw new Error("name");
  return names as T[];
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      live: { type: "boolean", default: false },
      steps: { type: "string", default: STEPS.join(",") },
      "account-shown-free": { type: "string", default: "" },
      "requests-seen-there": { type: "string", default: "" },
    },
  });
  const steps: readonly Step[] = named(values.steps, STEPS);
  const shownFree = named(values["account-shown-free"], AI_PROVIDERS);
  const seenThere = named(values["requests-seen-there"], AI_PROVIDERS);
  const { library, keys, settings, planted, prompts } = readWorkshop();
  const list = approvedList(prompts, library, keys, planted);

  const senders: Partial<Record<AiProvider, AiSender>> = {};
  if (values.live) {
    if (Date.now() >= Date.parse(TERMS_READ_UNTIL)) {
      throw new Error("Refused: read the terms of both providers again first");
    }
    if (shownFree.length === 0) throw new Error("Refused: no account was shown to be free");
    if (steps.some((s) => s !== "L1") && shownFree.some((p) => !seenThere.includes(p))) {
      throw new Error("Refused: the first request was not seen on the same account");
    }
    if (shownFree.includes("gemini")) {
      senders.gemini = createGeminiSender({ key: process.env.GEMINI_API_KEY ?? "" });
    }
    if (shownFree.includes("groq")) {
      senders.groq = createGroqSender({ key: process.env.GROQ_API_KEY ?? "" });
    }
  } else {
    for (const provider of AI_PROVIDERS) senders[provider] = copyingSender(provider);
  }
  const end = await runList({
    list,
    settings,
    steps,
    senders,
    places: values.live
      ? resolve(homedir(), ".arthaveda", "ai-writing-phase-10")
      : resolve(DIST, "ai-writing-simulated", "places"),
    answers: resolve(DIST, values.live ? "ai-writing" : "ai-writing-simulated"),
    otherPlaces: values.live ? [resolve(homedir(), ".arthaveda", "second-set-reading")] : [],
    now: Date.now,
    sleep: values.live ? (ms) => sleep(ms) : async () => undefined,
    say: (line) => console.log(line),
    isFirstSeparate: values.live,
  });
  console.log(`${values.live ? "Real" : "Made-up"} answers: ${end}.`);
  if (end === "stopped") {
    console.error("STOPPED: a sign of billing. Nothing more is sent until the owner decides.");
  }
  if (end !== "complete") process.exitCode = 1;
}

main().catch((error: unknown) => {
  // Only our own short sentences. Any other error could hold a request, and so the key.
  const message = error instanceof Error ? error.message : "";
  const isOurs = /^(?:Refused: [a-z ]+|[A-Z_]+ is missing or has the wrong form)$/i;
  console.error(isOurs.test(message) ? message : "It stopped with an error.");
  process.exitCode = 1;
});
