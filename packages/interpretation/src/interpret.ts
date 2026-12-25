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
  MONEY_HOUSES,
  OPENED_CHAPTERS,
  REPORT_CHAPTERS,
  blockedIn,
  contentProblem,
  contentRef,
  kindOfKey,
  opposedMatters,
  periodOf,
  placesOf,
  RULE_LIMITS,
  subPeriodOf,
  undeclaredOpposites,
  type ClassicalSource,
  type ContentLanguage,
  type ContentPlanet,
  type ContentRelease,
  type FrameKey,
  type LaterFrameKey,
  type ReleasedRule,
  type ReleasedText,
  type ReportChapter,
  type TextDefinition,
  type Topic,
} from "@arthaveda/core";
import { SIGNS, SIGN_LORDS, mayTouch, type Sign } from "@arthaveda/astrology";
import { ChartReader, type Steps } from "./evaluate.ts";

/** 3: periods at the edge of the five years count when they may touch them. */
export const INTERPRETATION_VERSION = 3;
export const MAX_STATEMENTS = 8;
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

export type LeftOutReason =
  | "no"
  | "unknown"
  | "border"
  | "replaced"
  /** Two verses about one planet say opposite things and are void, BPHS 24.146. */
  | "cancelled"
  | "withdrawn"
  | "limit";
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
/** One of the houses that speak of money: facts of the chart, no meaning. */
export interface HouseRow {
  readonly house: number;
  readonly name: string;
  readonly sign: string;
  readonly lord: string;
  readonly standsIn: number;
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
  readonly reason: "nothing_to_say" | "not_checked" | "cancelled" | null;
  readonly notes: readonly TextRef[];
  readonly statements: readonly Statement[];
  readonly practices: readonly TextRef[];
  readonly chart: readonly ChartRow[];
  readonly houses: readonly HouseRow[];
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

const refOfText = (text: ReleasedText) => contentRef(text.key, text.language, text.version);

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

/** The known periods that may touch the five years, by the same rule as the lists we asked for. */
function periodsIn(result: CalculationResult, outlook: InterpretInput["outlook"]): Period[] {
  const found: Period[] = [];
  for (const [finding, { value, certainty }] of Object.entries(result.findings)) {
    const level = /^dasha\.(main|sub)\./.exec(finding)?.[1] as Period["level"] | undefined;
    // On a border nobody can say where a period ends.
    if (!level || certainty !== "range") continue;
    const { planet, start, end } = value as unknown as Omit<Period, "finding" | "level">;
    if (mayTouch(outlook, start.earliest, end.latest)) {
      found.push({ finding, planet, level, start, end });
    }
  }
  return found.sort(
    (a, b) => a.start.date.localeCompare(b.start.date) || a.finding.localeCompare(b.finding),
  );
}

/** The main period in which a shorter one lies, judged by its middle. */
function mainOf(sub: Period, periods: readonly Period[]): Period | undefined {
  const middle = (Date.parse(sub.start.date) + Date.parse(sub.end.date)) / 2;
  return periods.find(
    ({ level, start, end }) =>
      level === "main" && Date.parse(start.date) <= middle && middle < Date.parse(end.date),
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
  /** Texts that came with the second set. An older release does without. */
  const laterFrame = (key: LaterFrameKey) => (texts.has(key) ? [refTo(key)] : []);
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
  /** Periods that are missing or stand on a border. */
  const unknownPeriods = (start: string): readonly string[] => [
    ...Object.entries(result.omitted)
      .filter(([id, reason]) => id.startsWith(start) && reason !== "periods_ended")
      .map(([id]) => id),
    ...Object.entries(result.findings)
      .filter(([id, { certainty }]) => id.startsWith(start) && certainty !== "range")
      .map(([id]) => id),
  ];
  const allPeriodsKnown = unknownPeriods("dasha.main.").length === 0;
  const unknownSubPeriods = unknownPeriods("dasha.sub.");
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
    const nextMonth = (day: string) => {
      const [year, at] = [Number(day.slice(0, 4)), Number(day.slice(5, 7))];
      return year * 12 + at;
    };
    const near = ({ earliest, latest }: When) => nextMonth(latest) - nextMonth(earliest) <= 1;
    const monthOf = ({ earliest, latest }: When) =>
      month(earliest) === month(latest)
        ? month(earliest)
        : `${month(earliest)} ${word("word.or")} ${month(latest)}`;
    const shorter = subPeriodOf(definition.when);
    if (shorter) {
      // One statement for each shorter period that fits. Never from a border.
      const missing = [...unknownSubPeriods];
      const told: Statement[] = [];
      const all = periods.filter(({ level }) => level === "sub");
      // Five years hold about ten. Beyond the limit nothing is said, and the trail names them.
      missing.push(...all.slice(RULE_LIMITS.subPeriods).map((period) => period.finding));
      for (const period of all.slice(0, RULE_LIMITS.subPeriods)) {
        const main = mainOf(period, periods);
        if (!main || !near(period.start) || !near(period.end)) {
          missing.push(period.finding);
          continue;
        }
        // PD 20.43: a planet does not give its own result in its own shorter period.
        if (main.planet === period.planet) continue;
        const counted = strict.fromMain(
          period.planet as ContentPlanet,
          main.planet as ContentPlanet,
        );
        if (counted.place === undefined) missing.push(...counted.findings);
        else if (shorter.houses.includes(counted.place) && !(shorter.friendly && counted.foe)) {
          const fill = {
            planet: word(`planet.${period.planet}`),
            main: word(`planet.${main.planet}`),
            from: monthOf(period.start),
            to: monthOf(period.end),
          };
          const findings = [...counted.findings, main.finding, period.finding];
          told.push(make(`${rule.key}:${period.finding}`, fill, findings));
        }
      }
      const isKnown = missing.length === 0;
      if (told.length > 0) hits.push({ rule, isCertain: true, statements: told });
      // One that could not be checked stands in the trail, also when others are told.
      if (told.length === 0 || !isKnown) {
        skip(rule, isKnown ? "no" : "unknown", [...new Set(missing)]);
      }
      continue;
    }
    const whose = periodOf(definition.when);
    if (whose === null) {
      hits.push({ rule, isCertain, statements: [make(rule.key, {}, found.findings)] });
      continue;
    }
    // 2. One statement for each main period of that planet. The verses speak of no shorter ones.
    const { planet } = strict.planetOf(whose);
    const own = periods.filter((period) => period.level === "main" && period.planet === planet);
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
  // On a border it takes no place. If it says the opposite, it steps back, or both would be said.
  hits = hits.filter((hit) => {
    const { about, stance, replaces, together } = hit.rule.definition;
    const isOpposed = hits.some(({ rule: { key, definition: other } }) => {
      const stances = [stance, other.stance].sort().join();
      const isApart = !together.includes(key) && !other.together.includes(hit.rule.key);
      return (
        replaces.includes(key) && other.about === about && stances === "helps,limits" && isApart
      );
    });
    if (hit.isCertain || !isOpposed) return true;
    skip(hit.rule, "border");
    return false;
  });
  // BPHS 24.146-147: one planet rules two houses, and its two verses say opposite things about the
  // same matter. Then both are void. What was replaced above does not come back.
  const cancelledIn = new Set<ReportChapter>();
  hits = hits.filter((hit) => {
    const isVoid = placesOf(hit.rule.definition).some(({ lord, house }) => {
      const place = leaning.lordPlace(lord);
      return (
        place !== null &&
        place.other !== null &&
        place.house === house &&
        opposedMatters(lord, place.other, house).length > 0
      );
    });
    if (!isVoid) return true;
    cancelledIn.add(hit.rule.definition.chapter);
    skip(hit.rule, "cancelled");
    return false;
  });
  // The release was checked for this. A second look costs nothing.
  if (undeclaredOpposites(hits.map((hit) => hit.rule)).length > 0) {
    return { status: "hold", code: "statements_conflict" };
  }

  // 4. Chapters.
  const inChapter = (key: ReportChapter): readonly Statement[] => {
    const own = hits.filter((hit) => hit.rule.definition.chapter === key);
    if (key === "dasha_periods" || key === "outlook") {
      const start = (statement: Statement) =>
        periods.find((period) => statement.id.endsWith(`:${period.finding}`))!.start.date;
      return own
        .flatMap((hit) => hit.statements)
        .sort((a, b) => start(a).localeCompare(start(b)) || a.id.localeCompare(b.id));
    }
    // Points say the least about a person, so they go first when a chapter is full.
    const isPoints = ({ rule }: Hit) => {
      const { when } = rule.definition;
      return "test" in when && when.test === "points_total";
    };
    const dropped = new Set(
      [...own.filter((hit) => !isPoints(hit)), ...own.filter(isPoints)].slice(MAX_STATEMENTS),
    );
    dropped.forEach((hit) => skip(hit.rule, "limit"));
    return own.filter((hit) => !dropped.has(hit)).flatMap((hit) => hit.statements);
  };
  const said = new Map(REPORT_CHAPTERS.map((key) => [key, inChapter(key)]));
  const statements = [...said.values()].flat();
  if (statements.length === 0) return { status: "hold", code: "too_little_to_say" };

  /** Chapters with the last difficult sign of a topic that also has a helpful one. */
  const mixedIn = new Set(
    [...new Set(statements.map((s) => s.topic))].flatMap((topic) => {
      const own = statements.filter((s) => s.topic === topic);
      const last = own.filter((s) => s.stance === "limits").at(-1);
      return last && own.some((s) => s.stance === "helps") ? [last.chapter] : [];
    }),
  );
  // Each of these two sentences is said once, where it applies first. Five times would tire.
  const once = (chapters: ReadonlySet<ReportChapter>) =>
    REPORT_CHAPTERS.find((key) => chapters.has(key) && said.get(key)!.length > 0);
  const saysMixed = once(mixedIn);
  // When nothing is left in those chapters, the sentence stands below the table of houses.
  const saysCancelled =
    once(cancelledIn) ?? (cancelledIn.size > 0 ? ("chart_overview" as const) : undefined);
  const chapterOf = new Map(content.rules.map((rule) => [rule.key, rule.definition.chapter]));

  const chapters = REPORT_CHAPTERS.map((key): Chapter => {
    const own = said.get(key)!;
    const outHere = leftOut.filter((entry) => chapterOf.get(entry.rule) === key);
    const isOpen = outHere.some(({ reason }) => reason === "unknown" || reason === "border");
    const notes: TextRef[] = [];
    let practices: readonly TextRef[] = [];
    let chart: readonly ChartRow[] = [];
    let houses: readonly HouseRow[] = [];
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
        houses = houseRows(result, word, texts.get("words.houses")?.definition);
        break;
      case "outlook":
        if (isOpen) notes.push(frame("frame.not_all_checked"));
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
        // "None applies" would be wrong while something could not be checked.
        if (isOpen) notes.push(frame("frame.not_all_checked"));
        else if (own.length === 0) notes.push(frame("frame.no_period"));
        break;
      default:
        isEmpty = own.length === 0;
        if (!isEmpty && isOpen) notes.push(frame("frame.not_all_checked"));
    }
    if (key === saysMixed) notes.push(frame("frame.both_signs"));
    if (key === saysCancelled) notes.push(...laterFrame("frame.cancelled"));
    const opened = OPENED_CHAPTERS.find((chapter) => chapter === key);
    if (!isEmpty && opened) notes.unshift(...laterFrame(`frame.open_${opened}`));
    return {
      key,
      title: frame(`title.${key}`),
      state: isEmpty ? "left_out" : isOpen ? "shortened" : "shown",
      reason: !isEmpty
        ? null
        : isOpen
          ? "not_checked"
          : cancelledIn.has(key)
            ? "cancelled"
            : "nothing_to_say",
      notes,
      statements: own,
      practices,
      chart,
      houses,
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

/** The houses that speak of money, with their sign, its lord and where that planet stands. */
function houseRows(
  result: CalculationResult,
  word: (key: string) => string,
  names: TextDefinition | undefined,
): HouseRow[] {
  const rising = result.findings["d1.ascendant"];
  if (!rising || names?.kind !== "glossary") return [];
  const low = SIGNS.map((sign) => sign.toLowerCase());
  const first = low.indexOf((rising.value as { sign: string }).sign);
  if (first < 0) return [];
  return MONEY_HOUSES.flatMap((house) => {
    const sign: Sign = SIGNS[(first + house - 1) % 12]!;
    const lord = SIGN_LORDS[sign].toLowerCase();
    const place = result.findings[`d1.planet.${lord}`];
    const standsIn = (place?.value as { house?: number | null } | undefined)?.house;
    if (!place || !standsIn) return [];
    return [
      {
        house,
        name: names.words[`house.${house}`]!,
        sign: word(`sign.${sign.toLowerCase()}`),
        lord: word(`planet.${lord}`),
        standsIn,
        isOnBorder: rising.certainty !== "certain" || place.certainty !== "certain",
      },
    ];
  });
}
