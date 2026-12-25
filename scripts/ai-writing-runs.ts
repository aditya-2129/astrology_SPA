/**
 * Works through the approved list. Kept apart from ai-writing.ts so that tests can run it with
 * simulated answers and folders of their own. See docs/phase-10/implementation-plan.md section 9.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { digest } from "@arthaveda/core";
import {
  AiFailure,
  AI_PROVIDERS,
  type AiProvider,
  type AiReply,
  type AiRequest,
  type AiSender,
  type WritingSettings,
} from "@arthaveda/writing";
import type { ApprovedList, Line, Step } from "./ai-writing-list.ts";

export interface RunInput {
  readonly list: ApprovedList;
  readonly settings: WritingSettings;
  readonly steps: readonly Step[];
  /** A provider without a connection is not asked. */
  readonly senders: Partial<Record<AiProvider, AiSender>>;
  /** Outside the project, so that cleaning it gives nobody new requests. */
  readonly places: string;
  readonly answers: string;
  /** Places of other lists on the same accounts. A stop or a run there stops this one as well. */
  readonly otherPlaces?: readonly string[];
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly say: (line: string) => void;
  /** Real requests: the first one must be answered in an earlier run, so a person can look. */
  readonly isFirstSeparate?: boolean;
}
export interface Place {
  readonly no: number;
  readonly line: string;
  readonly startedAt: string;
  /** Missing when the run ended before it knew. */
  readonly outcome?: string;
}
export interface SavedAnswer {
  readonly no: number;
  readonly line: string;
  readonly provider: AiProvider;
  readonly model: string;
  readonly mode: string;
  readonly promptVersion: number;
  readonly instructionsChecksum: string;
  readonly inputChecksum: string;
  readonly at: string;
  readonly tokensIn: number | null;
  readonly tokensOut: number | null;
  readonly requestsADay: number | null;
  readonly text: string;
  readonly result: unknown;
}
export type RunEnd = "complete" | "stopped" | "partly";

/** Asked again in the same run. Anything else but billing waits for a later one. */
const TRY_NOW = new Set(["lost", "not_sent", "answer_unusable", "form", "unavailable"]);
const PAUSE_AFTER_DOWN_MS = 60_000;

const name = (no: number) => `${String(no).padStart(2, "0")}.json`;
const isTaken = (error: unknown) => (error as { code?: unknown } | null)?.code === "EEXIST";

/** Google counts days from midnight in California: 08:00 UTC in winter, and earlier in summer. */
function nextDay(nowMs: number): number {
  const day = new Date(nowMs);
  const eight = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 8);
  return eight > nowMs ? eight : eight + 86_400_000;
}

function readPlaces(folder: string, last: number): Place[] {
  const found: Place[] = [];
  for (let no = 1; no <= last; no += 1) {
    const file = join(folder, name(no));
    if (!existsSync(file)) continue;
    try {
      found.push({ ...(JSON.parse(readFileSync(file, "utf8")) as Place), no });
    } catch {
      // Taken, whatever is in it.
      found.push({ no, line: "", startedAt: new Date(0).toISOString() });
    }
  }
  return found;
}

/** One run at a time. A lock that a broken run left behind is for a person to look at. */
function lock(folder: string): () => void {
  const file = join(folder, "running.txt");
  try {
    writeFileSync(file, String(process.pid), { flag: "wx" });
  } catch (error) {
    if (isTaken(error)) throw new Error("Refused: another run is at work or did not end well");
    throw error;
  }
  return () => rmSync(file, { force: true });
}

async function sendWithin(sender: AiSender, request: AiRequest, seconds: number): Promise<AiReply> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new AiFailure("lost", "time_limit"));
      controller.abort();
    }, seconds * 1000);
  });
  try {
    return await Promise.race([sender.send(request, controller.signal), late]);
  } catch (error) {
    // Anything unknown could hold a request, and perhaps it was counted.
    throw error instanceof AiFailure ? error : new AiFailure("lost", "unexpected");
  } finally {
    clearTimeout(timer);
  }
}

export async function runList(input: RunInput): Promise<RunEnd> {
  const { list, settings, places, answers, now, say } = input;
  mkdirSync(places, { recursive: true });
  mkdirSync(answers, { recursive: true });
  const stopFile = join(places, "stopped.txt");
  const unlock = lock(places);
  // After our own lock, so that of two lists starting together at least one sees the other.
  const isBusy = (folder: string) =>
    ["stopped.txt", "running.txt"].some((file) => existsSync(join(folder, file)));
  if (input.otherPlaces?.some(isBusy)) {
    unlock();
    throw new Error("Refused: another list was stopped or is at work");
  }
  const last = Math.max(...list.lines.map((l) => l.no), ...Object.values(list.reserve).flat());
  /** Read once: nobody else writes them while we hold the lock. */
  const known = new Map(readPlaces(places, last).map((p) => [p.no, p]));
  const isAnswered = (line: Line) =>
    [...known.values()].some((p) => p.line === line.id && p.outcome === "answered");
  const testedBefore = new Set(
    list.lines.filter((l) => l.step === "L1" && isAnswered(l)).map((l) => l.model),
  );
  let isPartly = false;
  /** In memory too, so that a file that cannot be written stops us as well. */
  let isBroken = false;
  let isStopSaved = false;
  let isStopped = existsSync(stopFile) || [...known.values()].some((p) => p.outcome === "billing");

  /** False when somebody else took it. Written before the request leaves. */
  function take(no: number, line: Line): boolean {
    const place: Place = { no, line: line.id, startedAt: new Date(now()).toISOString() };
    try {
      writeFileSync(join(places, name(no)), JSON.stringify(place), { flag: "wx" });
      known.set(no, place);
      return true;
    } catch (error) {
      if (isTaken(error)) return false;
      throw error;
    }
  }
  const isAllowed = (no: number, line: Line) => {
    const own = [
      ...list.lines.filter((l) => l.model === line.model).map((l) => l.no),
      ...list.reserve[line.model],
    ];
    const used = own.filter((n) => known.has(n)).length;
    return own.includes(no) && used < settings.requestsAtMost[line.model];
  };

  /** One request. Gives its outcome: "answered", "form" or the code of a failure. */
  async function ask(no: number, line: Line, sender: AiSender): Promise<string> {
    const gap = 60_000 / settings.requestsAMinute[line.provider];
    const last = [...known.values()]
      .filter((p) => list.lines.some((l) => l.id === p.line && l.provider === line.provider))
      .reduce((latest, p) => Math.max(latest, Date.parse(p.startedAt)), 0);
    if (last + gap > now()) await input.sleep(last + gap - now());
    if (isStopped || isBroken || existsSync(stopFile)) return "stopped";
    if (!isAllowed(no, line)) return "limit";
    if (!take(no, line)) return "taken";
    const startedAt = new Date(now()).toISOString();
    let outcome: string;
    try {
      const reply = await sendWithin(sender, line.request, settings.waitSeconds);
      const result = line.read(reply.text);
      outcome = result === null ? "form" : "answered";
      const saved: SavedAnswer = {
        no,
        line: line.id,
        provider: line.provider,
        model: line.model,
        mode: sender.mode,
        promptVersion: settings.prompts[line.task],
        instructionsChecksum: digest(line.request.instructions),
        inputChecksum: digest(line.request.input),
        at: startedAt,
        tokensIn: reply.tokensIn,
        tokensOut: reply.tokensOut,
        requestsADay: reply.requestsADay,
        text: reply.text,
        result,
      };
      writeFileSync(join(answers, name(no)), `${JSON.stringify(saved, null, 2)}\n`);
    } catch (error) {
      if (!(error instanceof AiFailure)) throw error;
      outcome = error.code;
      if (error.code === "billing") {
        isStopped = true;
        isStopSaved = false;
      }
      say(`  ${error.code}${error.detail ? ` (${error.detail})` : ""}`);
    }
    if (outcome === "billing") {
      // First and on its own, so that no other file error can lose the stop.
      try {
        const note = `${startedAt} place ${no}, ${line.provider}: a sign of billing\n`;
        writeFileSync(stopFile, note);
        isStopSaved = true;
      } catch {
        say("  the stop could not be written down");
      }
    }
    const place: Place = { no, line: line.id, startedAt, outcome };
    writeFileSync(join(places, name(no)), JSON.stringify(place));
    if (outcome === "billing") isStopSaved = true;
    known.set(no, place);
    if (outcome === "quota") {
      const until = new Date(nextDay(now())).toISOString();
      writeFileSync(join(places, `paused-${line.provider}.txt`), until);
    }
    return outcome;
  }

  /** What the places say about a line: done, never asked, or asked in vain. */
  const historyOf = (line: Line) =>
    [...known.values()].filter((p) => p.line === line.id).sort((a, b) => a.no - b.no);

  async function work(provider: AiProvider): Promise<void> {
    const sender = input.senders[provider];
    if (!sender) return;
    const pause = join(places, `paused-${provider}.txt`);
    // Not readable counts as paused.
    if (existsSync(pause) && !(Date.parse(readFileSync(pause, "utf8")) <= now())) {
      say(`${provider}: the free quota is used up for today`);
      isPartly = true;
      return;
    }
    for (const line of list.lines) {
      if (line.provider !== provider || !input.steps.includes(line.step)) continue;
      let history = historyOf(line);
      if (isAnswered(line)) continue;
      if (isStopped || isBroken) return;
      // Nothing else is asked before the first harmless request of this model was answered.
      const first = list.lines.find((l) => l.model === line.model && l.step === "L1")!;
      const isTested = input.isFirstSeparate ? testedBefore.has(line.model) : isAnswered(first);
      if (line !== first && !isTested) {
        say(`${line.id}: not asked, the connection was not tested`);
        isPartly = true;
        continue;
      }
      for (;;) {
        const isAgain = history.length > 0;
        const no = isAgain ? list.reserve[line.model].find((n) => !known.has(n)) : line.no;
        const before = history.at(-1)?.outcome ?? "lost";
        // A provider that was down did not work on it. A later run may ask, from the reserve only.
        const tries = history.filter((p) => p.outcome !== "unavailable").length;
        if (tries > 1 || no === undefined || before === "billing") {
          say(`${line.id}: left without a usable answer`);
          isPartly = true;
          break;
        }
        if (before === "unavailable") await input.sleep(PAUSE_AFTER_DOWN_MS);
        say(`${String(no).padStart(2, "0")} ${line.id}`);
        const outcome = await ask(no, line, sender);
        if (outcome === "answered") break;
        history = historyOf(line);
        const isLast = history.length > 1;
        if (!TRY_NOW.has(outcome) || (outcome === "unavailable" && isLast)) {
          say(`${provider}: stops here (${outcome})`);
          isPartly = true;
          return;
        }
      }
    }
  }

  try {
    if (isStopped) {
      isStopSaved = true;
      return "stopped";
    }
    // Whatever breaks in one stops the other, and the lock stays until both have ended.
    const ends = await Promise.allSettled(
      AI_PROVIDERS.map((provider) =>
        work(provider).catch((error: unknown) => {
          isBroken = true;
          throw error;
        }),
      ),
    );
    if (isStopped) return "stopped";
    for (const end of ends) if (end.status === "rejected") throw end.reason;
    return isPartly ? "partly" : "complete";
  } finally {
    // A stop that stands in no file is kept by the lock: no later run gets past it.
    if (!isStopped || isStopSaved) unlock();
  }
}
