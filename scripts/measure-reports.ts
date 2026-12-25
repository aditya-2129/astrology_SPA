/**
 * Do reports really differ, and how often does each side of the summary appear? Makes reports for
 * made-up births and counts. It fails when two different charts get the same report, or when a
 * typical pair shares too much. Everything stays in memory, no network, nothing is saved.
 *
 * node scripts/measure-reports.ts [--births 3000] [--margin 15] [--seed 20261226]
 */
import { parseArgs } from "node:util";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import {
  SUMMARY_AREAS,
  isTimeMargin,
  textsOf,
  type SummaryArea,
  type TimeMargin,
} from "@arthaveda/core";
import { madeUpReport, randomBirth, report, type MadeUpBirth } from "./made-up-report.ts";

/** Few enough for a small computer that does something else at the same time. */
const WORKERS = 3;
const MOST_SHARED_BY_A_TYPICAL_PAIR = 0.35;
/** The next five years begin here, so that two runs count the same. */
const NOW = Date.parse("2026-12-26T06:00:00.000Z");

interface Counted {
  readonly keys: readonly string[];
  /** The signs of the chart, and everything the reader sees. */
  readonly signs: string;
  readonly said: string;
  readonly leans: Readonly<Partial<Record<SummaryArea, string>>>;
  readonly headline: string;
  readonly born: string;
  readonly border: number;
  readonly characters: number;
}

async function count(birth: MadeUpBirth, marginMinutes?: TimeMargin): Promise<Counted | string> {
  const made = await madeUpReport(birth, {
    now: NOW,
    ...(marginMinutes ? { marginMinutes } : {}),
  });
  if (made.status !== "done") return made.code;
  const outcome = made.tell("en");
  if (outcome.status !== "done") return outcome.code;
  const { chapters } = outcome.interpretation;
  const statements = chapters.flatMap((chapter) => chapter.statements);
  const { areas, headline } = chapters.find((c) => c.key === "summary")!.summary!;
  return {
    keys: [...new Set(statements.map((s) => s.rule.key))],
    signs: JSON.stringify(chapters.map((c) => c.chart)),
    said: JSON.stringify([
      textsOf(outcome.interpretation).map((ref) => ref.text),
      chapters.map((c) => [c.chart, c.houses, c.periods]),
    ]),
    leans: Object.fromEntries(areas.map((area) => [area.area, area.lean])),
    headline,
    born: birth.date,
    border: statements.filter((s) => s.certainty === "border").length,
    characters: JSON.stringify(outcome.interpretation).length,
  };
}

interface Part {
  readonly seed: number;
  readonly births: number;
  readonly part: number;
  readonly margin?: TimeMargin;
}
async function work({ seed, births, part, margin }: Part) {
  const found: (Counted | string)[] = [];
  for (let at = part; at < births; at += WORKERS) {
    found.push(await count(randomBirth(seed, at), margin));
  }
  parentPort!.postMessage(found);
}

const percent = (n: number, of: number) => Math.round((100 * n) / of);
function tally(values: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([value, n]) => `${value} ${percent(n, values.length)}%`)
    .join(", ");
}
/** How much of one report also stands in the other, on average of the two. */
function shared(a: Counted, b: Counted): number {
  const both = a.keys.filter((key) => b.keys.includes(key)).length;
  return (2 * both) / (a.keys.length + b.keys.length || 1);
}

const sameRules = (a: Counted, b: Counted) => a.keys.join() === b.keys.join();

function show(all: readonly (Counted | string)[], margin?: number): boolean {
  const waits = all.filter((entry) => typeof entry === "string");
  const reports = all.filter((entry) => typeof entry !== "string");
  const total = reports.length;
  console.log(`${margin ? `${margin} minutes either way` : "Exact time"}: ${total} reports`);
  if (waits.length) console.log(`  wait instead: ${tally(waits)} of ${waits.length}`);
  const sizes = reports.map((r) => r.keys.length).sort((a, b) => a - b);
  const largest = Math.max(...reports.map((r) => r.characters));
  console.log(`  rules in a report: ${sizes[0]} to ${sizes.at(-1)}, middle ${sizes[total >> 1]}`);
  console.log(`  characters of the largest: ${largest}`);
  for (const area of SUMMARY_AREAS) {
    const leans = reports.map((r) => r.leans[area] ?? "none");
    const good = leans.filter((lean) => lean === "clear" || lean === "slight").length;
    console.log(`  ${area}: helpful side ${percent(good, total)}% (${tally(leans)})`);
  }
  console.log(`  first sentence: ${tally(reports.map((r) => r.headline))}`);
  const near = reports.filter((r) => r.border > report.mostOnBorder).length;
  console.log(`  a person looks first, too much near a border: ${percent(near, total)}%`);

  const pairs = reports.slice(1).map((r, at) => shared(reports[at]!, r));
  pairs.sort((a, b) => a - b);
  const [typical, most] = [pairs[pairs.length >> 1]!, pairs[Math.floor(pairs.length * 0.95)]!];
  console.log(
    `  a typical pair shares ${percent(typical, 1)}%, 95 of 100 at most ${percent(most, 1)}%`,
  );
  // Born on one day within the hour, with a rough time: then it is the same chart.
  const readers = new Map<string, Set<string>>();
  for (const { said, born } of reports) {
    readers.set(said, (readers.get(said) ?? new Set()).add(born));
  }
  const wrong = [...readers.values()].filter((days) => days.size > 1).length;
  const twins = reports.filter((r, at) => reports.findIndex((o) => sameRules(o, r)) !== at);
  const strangers = twins.filter((r) => {
    return reports.some((o) => o !== r && sameRules(o, r) && o.signs !== r.signs);
  });
  console.log(
    `  read the same from start to end: ${total - readers.size}, of other days: ${wrong}`,
  );
  console.log(
    `  the same statements: ${twins.length}, of these with other signs: ${strangers.length}`,
  );
  return wrong === 0 && typical <= MOST_SHARED_BY_A_TYPICAL_PAIR;
}

if (!isMainThread) await work(workerData as Part);
else {
  const { values } = parseArgs({
    options: {
      births: { type: "string", default: "3000" },
      margin: { type: "string" },
      seed: { type: "string", default: "20261226" },
    },
  });
  const numbers = [values.births, values.seed, values.margin ?? "1"].map(Number);
  if (numbers.some((n) => !Number.isSafeInteger(n) || n < 1)) throw new Error("Whole numbers only");
  const margin = values.margin ? Number(values.margin) : undefined;
  if (margin !== undefined && !isTimeMargin(margin)) throw new Error("--margin: 5, 15, 30 or 60");
  const parts = await Promise.all(
    Array.from({ length: WORKERS }, (_, part) => {
      const workerData: Part = {
        seed: Number(values.seed),
        births: Number(values.births),
        part,
        ...(margin ? { margin } : {}),
      };
      return new Promise<(Counted | string)[]>((done, failed) => {
        const worker = new Worker(import.meta.filename, { workerData });
        worker.once("message", done);
        worker.once("error", failed);
      });
    }),
  );
  if (!show(parts.flat(), margin)) {
    console.error("Reports are too much alike");
    process.exitCode = 1;
  }
}
