/**
 * From findings and one content release to the statements of a report, each with its full trail.
 * It never calculates and never writes. See docs/phase-09/implementation-plan.md sections 5, 6, 13.
 */
import type {
  CalculationResult,
  Certainty,
  FindingSource,
  FindingValue,
} from "@arthaveda/astrology";
import {
  AppError,
  CONTENT_LANGUAGES,
  FRAME_KEYS,
  REPORT_CHAPTERS,
  blockedIn,
  contentRef,
  kindOfKey,
  periodOf,
  undeclaredOpposites,
  type ClassicalSource,
  type ContentLanguage,
  type ContentRelease,
  type FrameKey,
  type ReleasedRule,
  type ReleasedText,
  type ReportChapter,
  type Topic,
} from "@arthaveda/core";
import { ChartReader, type Steps } from "./evaluate.ts";

export const INTERPRETATION_VERSION = 1;
export const MAX_STATEMENTS = 6;
const MAX_SUMMARY = 5;

export interface ContentPin {
  /** The number and checksum of the release that the order was placed with. */
  readonly release: number;
  readonly checksum: string;
}

export interface InterpretInput {
  readonly result: CalculationResult;
  readonly content: ContentRelease;
  readonly pin: ContentPin;
  /** `contentRef` of every withdrawn version, read just before. */
  readonly withdrawn: ReadonlySet<string>;
  readonly language: string;
  /** The five years after the order, as days. The result does not know them. */
  readonly outlook: { readonly from: string; readonly until: string };
}

export interface TextRef {
  readonly key: string;
  readonly language: ContentLanguage;
  readonly version: number;
  readonly checksum: string;
  readonly text: string;
}

export interface Evidence {
  readonly finding: string;
  readonly value: FindingValue;
  readonly certainty: Certainty;
  readonly source: FindingSource;
}

export interface Statement {
  readonly id: string;
  readonly chapter: ReportChapter;
  readonly certainty: "certain" | "border";
  readonly topic: Topic;
  readonly stance: "helps" | "limits" | "neutral";
  readonly rule: { readonly key: string; readonly version: number; readonly checksum: string };
  readonly text: TextRef;
  /** Only for something on a border. */
  readonly note: TextRef | null;
  readonly sources: readonly ClassicalSource[];
  readonly sourcesDiffer: boolean;
  readonly release: ContentPin;
  readonly evidence: readonly Evidence[];
}

export type LeftOutReason = "no" | "unknown" | "border" | "replaced" | "withdrawn" | "limit";
export interface LeftOut {
  readonly rule: string;
  readonly version: number;
  readonly reason: LeftOutReason;
  /** The findings that were missing. */
  readonly missing: readonly string[];
}

export interface ChartRow {
  readonly finding: string;
  readonly label: string;
  readonly sign: string;
  readonly house: number | null;
  readonly isOnBorder: boolean;
}
export interface PeriodRow {
  readonly finding: string;
  readonly planet: string;
  readonly period: string;
  /** Months, never days: the earliest and the latest it can be. */
  readonly from: readonly [string, string];
  readonly to: readonly [string, string];
}

export interface Chapter {
  readonly key: ReportChapter;
  readonly title: TextRef;
  readonly state: "shown" | "shortened" | "left_out";
  readonly reason: "nothing_to_say" | "not_checked" | null;
  readonly notes: readonly TextRef[];
  readonly statements: readonly Statement[];
  readonly practices: readonly TextRef[];
  readonly chart: readonly ChartRow[];
  readonly periods: readonly PeriodRow[];
  /** IDs of statements said before. The summary says nothing new. */
  readonly repeats: readonly string[];
}

export interface Interpretation {
  readonly schemaVersion: 1;
  readonly interpretationVersion: number;
  readonly language: ContentLanguage;
  readonly mode: CalculationResult["mode"];
  readonly release: ContentPin;
  readonly chapters: readonly Chapter[];
  readonly leftOut: readonly LeftOut[];
}

export type ContentHoldCode =
  | "language_missing"
  | "content_withdrawn"
  | "statements_conflict"
  | "blocked_statement"
  | "too_little_to_say";
export type InterpretOutcome =
  | { readonly status: "done"; readonly interpretation: Interpretation }
  | { readonly status: "hold"; readonly code: ContentHoldCode };

const isLanguage = (code: string): code is ContentLanguage =>
  (CONTENT_LANGUAGES as readonly string[]).includes(code);

const refOfText = (text: ReleasedText) => contentRef(text.key, text.language, text.version);

/** What can be known before anything is paid: is there everything that every report needs? */
export function contentProblem(
  content: ContentRelease,
  withdrawn: ReadonlySet<string>,
  language: string,
): ContentHoldCode | null {
  if (!isLanguage(language)) return "language_missing";
  const own = content.texts.filter((text) => text.language === language);
  for (const key of [...FRAME_KEYS, "words.names"]) {
    const text = own.find((t) => t.key === key);
    if (!text) return "language_missing";
    if (withdrawn.has(refOfText(text))) return "content_withdrawn";
  }
  return null;
}

interface When {
  readonly date: string;
  readonly earliest: string;
  readonly latest: string;
}
interface Period {
  readonly finding: string;
  readonly planet: string;
  readonly level: "main" | "sub";
  readonly start: When;
  readonly end: When;
}

/** The known periods that touch the five years. */
function periodsIn(result: CalculationResult, outlook: InterpretInput["outlook"]): Period[] {
  const found: Period[] = [];
  for (const [finding, { value, certainty }] of Object.entries(result.findings)) {
    const level = /^dasha\.(main|sub)\./.exec(finding)?.[1] as Period["level"] | undefined;
    // On a border nobody can say where a period ends.
    if (!level || certainty !== "range") continue;
    const { planet, start, end } = value as unknown as Omit<Period, "finding" | "level">;
    if (end.date > outlook.from && start.date < outlook.until) {
      found.push({ finding, planet, level, start, end });
    }
  }
  return found.sort(
    (a, b) => a.start.date.localeCompare(b.start.date) || a.finding.localeCompare(b.finding),
  );
}

export function interpret(input: InterpretInput): InterpretOutcome {
  const { result, content, pin, withdrawn, outlook } = input;
  const problem = contentProblem(content, withdrawn, input.language);
  if (problem) return { status: "hold", code: problem };
  const language = input.language as ContentLanguage;

  const texts = new Map(
    content.texts
      .filter((text) => text.language === language && !withdrawn.has(refOfText(text)))
      .map((text) => [text.key, text]),
  );
  const refTo = (key: string, fill: Readonly<Record<string, string>> = {}): TextRef => {
    const { version, checksum, definition } = texts.get(key)!;
    if (definition.kind === "glossary") throw new AppError("invalid", "Not a sentence");
    const text = definition.text.replace(/\{([a-z]+)\}/gu, (_, blank: string) => {
      const word = Object.hasOwn(fill, blank) ? fill[blank] : undefined;
      if (word === undefined) throw new AppError("invalid", "A blank was not filled");
      return word;
    });
    return { key, language, version, checksum, text };
  };
  const frame = (key: FrameKey) => refTo(key);
  const glossary = texts.get("words.names")!.definition;
  const word = (key: string): string => {
    const found = glossary.kind === "glossary" ? glossary.words[key] : undefined;
    if (found === undefined) throw new AppError("invalid", "A word is missing in the glossary");
    return found;
  };
  const month = (day: string) => `${word(`month.${Number(day.slice(5, 7))}`)} ${day.slice(0, 4)}`;

  const evidenceOf = (ids: readonly string[]): Evidence[] =>
    ids.map((finding) => {
      const { value, certainty, source } = result.findings[finding]!;
      return { finding, value, certainty, source };
    });

  // 1. Every rule, once with what is certain and once with what stands on a border.
  const steps: Steps = { taken: 0 };
  const strict = new ChartReader(result, true, steps);
  const leaning = new ChartReader(result, false, steps);
  const periods = periodsIn(result, outlook);
  /** No main period is missing or stands on a border. */
  const allPeriodsKnown =
    !Object.entries(result.omitted).some(
      ([id, reason]) => id.startsWith("dasha.main.") && reason !== "periods_ended",
    ) &&
    !Object.entries(result.findings).some(
      ([id, { certainty }]) => id.startsWith("dasha.main.") && certainty !== "range",
    );
  const leftOut: LeftOut[] = [];
  const skip = (rule: ReleasedRule, reason: LeftOutReason, missing: readonly string[] = []) =>
    leftOut.push({ rule: rule.key, version: rule.version, reason, missing });
  interface Hit {
    readonly rule: ReleasedRule;
    readonly isCertain: boolean;
    readonly statements: readonly Statement[];
  }
  let hits: Hit[] = [];

  const ordered = [...content.rules].sort(
    (a, b) =>
      REPORT_CHAPTERS.indexOf(a.definition.chapter) -
        REPORT_CHAPTERS.indexOf(b.definition.chapter) ||
      a.definition.priority - b.definition.priority ||
      a.key.localeCompare(b.key),
  );
  for (const rule of ordered) {
    const { definition } = rule;
    if (withdrawn.has(contentRef(rule.key, "-", rule.version)) || !texts.has(definition.text)) {
      skip(rule, "withdrawn");
      continue;
    }
    const sure = strict.check(definition.when);
    if (sure.answer === "no") {
      skip(rule, "no");
      continue;
    }
    let found = sure;
    if (sure.answer === "unknown") {
      const likely = leaning.check(definition.when);
      if (likely.answer !== "yes" || definition.onBorder === "leave_out") {
        skip(rule, likely.answer === "yes" ? "border" : "unknown", sure.findings);
        continue;
      }
      found = likely;
    }
    const isCertain = sure.answer === "yes";
    const make = (
      id: string,
      fill: Readonly<Record<string, string>>,
      findings: readonly string[],
    ): Statement => ({
      id,
      chapter: definition.chapter,
      certainty: isCertain ? "certain" : "border",
      topic: definition.topic,
      stance: definition.stance,
      rule: { key: rule.key, version: rule.version, checksum: rule.checksum },
      text: refTo(definition.text, fill),
      note: isCertain ? null : frame("frame.border"),
      sources: definition.sources,
      sourcesDiffer: definition.sourcesDiffer,
      release: pin,
      evidence: evidenceOf(findings),
    });
    const whose = periodOf(definition.when);
    if (whose === null) {
      hits.push({ rule, isCertain, statements: [make(rule.key, {}, found.findings)] });
      continue;
    }
    // 2. One statement for each main period of that planet. The verses speak of no shorter ones.
    const { planet } = strict.planetOf(whose);
    const own = periods.filter((period) => period.level === "main" && period.planet === planet);
    const nextMonth = (day: string) => {
      const [year, at] = [Number(day.slice(0, 4)), Number(day.slice(5, 7))];
      return year * 12 + at;
    };
    const near = ({ earliest, latest }: When) => nextMonth(latest) - nextMonth(earliest) <= 1;
    const told = own.filter(({ start, end }) => near(start) && near(end));
    if (told.length === 0) {
      if (own.length === 0 && allPeriodsKnown) skip(rule, "no");
      else
        skip(
          rule,
          "unknown",
          own.map((period) => period.finding),
        );
      continue;
    }
    const monthOf = ({ earliest, latest }: When) =>
      month(earliest) === month(latest)
        ? month(earliest)
        : `${month(earliest)} ${word("word.or")} ${month(latest)}`;
    hits.push({
      rule,
      isCertain,
      statements: told.map((period) =>
        make(
          `${rule.key}:${period.finding}`,
          {
            planet: word(`planet.${period.planet}`),
            period: word(`period.${period.level}`),
            from: monthOf(period.start),
            to: monthOf(period.end),
          },
          [...found.findings, period.finding],
        ),
      ),
    });
  }

  // 3. A special rule takes the place of a general one, only when it is certain itself.
  const replaced = new Set(
    hits.filter((hit) => hit.isCertain).flatMap((hit) => hit.rule.definition.replaces),
  );
  hits = hits.filter((hit) => {
    if (!replaced.has(hit.rule.key)) return true;
    skip(hit.rule, "replaced");
    return false;
  });
  // The release was checked for this. A second look costs nothing.
  if (undeclaredOpposites(hits.map((hit) => hit.rule)).length > 0) {
    return { status: "hold", code: "statements_conflict" };
  }

  // 4. Chapters.
  const inChapter = (key: ReportChapter): readonly Statement[] => {
    const own = hits.filter((hit) => hit.rule.definition.chapter === key);
    if (key === "dasha_periods") {
      const start = (statement: Statement) =>
        periods.find((period) => statement.id.endsWith(`:${period.finding}`))!.start.date;
      return own
        .flatMap((hit) => hit.statements)
        .sort((a, b) => start(a).localeCompare(start(b)) || a.id.localeCompare(b.id));
    }
    own.slice(MAX_STATEMENTS).forEach((hit) => skip(hit.rule, "limit"));
    return own.slice(0, MAX_STATEMENTS).flatMap((hit) => hit.statements);
  };
  const said = new Map(REPORT_CHAPTERS.map((key) => [key, inChapter(key)]));
  const statements = [...said.values()].flat();
  if (statements.length === 0) return { status: "hold", code: "too_little_to_say" };

  /** Where the sentence about both kinds of signs stands: after the last difficult one. */
  const mixedIn = new Set(
    [...new Set(statements.map((s) => s.topic))].flatMap((topic) => {
      const own = statements.filter((s) => s.topic === topic);
      const last = own.filter((s) => s.stance === "limits").at(-1);
      return last && own.some((s) => s.stance === "helps") ? [last.chapter] : [];
    }),
  );
  const chapterOf = new Map(content.rules.map((rule) => [rule.key, rule.definition.chapter]));

  const chapters = REPORT_CHAPTERS.map((key): Chapter => {
    const own = said.get(key)!;
    const outHere = leftOut.filter((entry) => chapterOf.get(entry.rule) === key);
    const isOpen = outHere.some(({ reason }) => reason === "unknown" || reason === "border");
    const notes: TextRef[] = [];
    let practices: readonly TextRef[] = [];
    let chart: readonly ChartRow[] = [];
    let rows: readonly PeriodRow[] = [];
    let repeats: readonly string[] = [];
    let isEmpty = false;
    switch (key) {
      case "introduction":
        notes.push(frame("frame.about"), frame("frame.made_by"));
        if (result.time.precision !== "exact") notes.push(frame("frame.rough_time"));
        break;
      case "chart_overview":
        chart = chartRows(result, word);
        break;
      case "outlook":
        rows = periods.map((period) => ({
          finding: period.finding,
          planet: word(`planet.${period.planet}`),
          period: word(`period.${period.level}`),
          from: [month(period.start.earliest), month(period.start.latest)],
          to: [month(period.end.earliest), month(period.end.latest)],
        }));
        isEmpty = rows.length === 0;
        break;
      case "practices":
        practices = [...texts.values()]
          .filter((text) => kindOfKey(text.key) === "remedy")
          .sort((a, b) => a.key.localeCompare(b.key))
          .map((text) => refTo(text.key));
        isEmpty = practices.length === 0;
        if (!isEmpty) notes.push(frame("frame.practices"));
        break;
      case "summary":
        repeats = REPORT_CHAPTERS.flatMap((chapter) => {
          const first = said.get(chapter)!.find((s) => s.certainty === "certain");
          return first ? [first.id] : [];
        }).slice(0, MAX_SUMMARY);
        isEmpty = repeats.length === 0;
        break;
      case "wealth_combinations": {
        const isSure = outHere.every(({ reason }) => reason === "no" || reason === "withdrawn");
        if (own.length === 0 && isSure) notes.push(frame("frame.none_found"));
        if (isOpen) notes.push(frame("frame.not_all_checked"));
        break;
      }
      case "dasha_periods":
        if (own.length === 0) notes.push(frame("frame.no_period"));
        else if (isOpen) notes.push(frame("frame.not_all_checked"));
        break;
      default:
        isEmpty = own.length === 0;
        if (!isEmpty && isOpen) notes.push(frame("frame.not_all_checked"));
    }
    if (mixedIn.has(key)) notes.push(frame("frame.both_signs"));
    return {
      key,
      title: frame(`title.${key}`),
      state: isEmpty ? "left_out" : isOpen ? "shortened" : "shown",
      reason: isEmpty ? (isOpen ? "not_checked" : "nothing_to_say") : null,
      notes,
      statements: own,
      practices,
      chart,
      periods: rows,
      repeats,
    };
  });

  // 5. Once more over the finished sentences, with the blanks filled.
  const finished = chapters.flatMap((chapter) => [
    chapter.title,
    ...chapter.notes,
    ...chapter.practices,
    ...chapter.statements.flatMap((s) => (s.note ? [s.text, s.note] : [s.text])),
  ]);
  if (finished.some(({ text }) => blockedIn(text).length > 0)) {
    return { status: "hold", code: "blocked_statement" };
  }
  return {
    status: "done",
    interpretation: {
      schemaVersion: 1,
      interpretationVersion: INTERPRETATION_VERSION,
      language,
      mode: result.mode,
      release: pin,
      chapters,
      leftOut,
    },
  };
}

function chartRows(result: CalculationResult, word: (key: string) => string): ChartRow[] {
  return Object.entries(result.findings).flatMap(([finding, { value, certainty }]) => {
    const planet = /^d1\.planet\.([a-z]+)$/.exec(finding)?.[1];
    if (!planet && finding !== "d1.ascendant") return [];
    const { sign, house } = value as { sign: string; house?: number | null };
    return [
      {
        finding,
        label: word(planet ? `planet.${planet}` : "word.ascendant"),
        sign: word(`sign.${sign}`),
        house: planet ? (house ?? null) : 1,
        isOnBorder: certainty !== "certain",
      },
    ];
  });
}
