/**
 * From findings, one content release and the definition of the report to its chapters, each
 * statement with its full trail. It never calculates and never writes.
 * See docs/phase-09/implementation-plan.md sections 5, 6, 13 and docs/phase-11 sections 4 and 9.
 */
import { mayTouch, type CalculationResult } from "@arthaveda/astrology";
import {
  OPENED_CHAPTERS,
  SUMMARY_VERSION,
  blanksOf,
  blockedIn,
  commonShare,
  contentProblem,
  contentRef,
  countAreas,
  countPeriod,
  headlineOf,
  isRuleOf,
  leanOf,
  opposedMatters,
  periodOf,
  placesOf,
  RULE_LIMITS,
  subPeriodOf,
  textsNeededBy,
  textsOf,
  undeclaredOpposites,
  type ContentLanguage,
  type ContentPlanet,
  type ContentRelease,
  type FrameKey,
  type LaterFrameKey,
  type ReleasedRule,
  type ReleasedText,
  type ReportChapter,
  type ReportDefinition,
  type ReportFrameKey,
  type Chapter,
  type Counted,
  type Evidence,
  type Interpretation,
  type LeftOut,
  type LeftOutReason,
  type PeriodGroup,
  type PeriodRow,
  type ReleasePin,
  type Statement,
  type Summary,
  type TextRef,
} from "@arthaveda/core";
import { chartRows, factOf, houseRows } from "./chart.ts";
import { ChartReader, type Steps } from "./evaluate.ts";
import { createWords, isNear, type When } from "./words.ts";

/**
 * 3: periods at the edge of the five years count when they may touch them.
 * 4: the chapters come from the definition, periods have headings, and the summary counts.
 */
export const INTERPRETATION_VERSION = 4;
export const MAX_STATEMENTS = 8;

export interface InterpretInput {
  readonly result: CalculationResult;
  readonly content: ContentRelease;
  readonly pin: ReleasePin;
  /** Which chapters the product has, and how its summary counts. */
  readonly report: ReportDefinition;
  /** `contentRef` of every withdrawn version, read just before. */
  readonly withdrawn: ReadonlySet<string>;
  readonly language: string;
  /** The five years after the order, as days. The result does not know them. */
  readonly outlook: { readonly from: string; readonly until: string };
  /** The day that "now" means: the day of the order, so making a report again says the same. */
  readonly today: string;
  /** Which version of the order's report this is, and the day it is made. */
  readonly revision: number;
  readonly madeOn: string;
}

export type ContentHoldCode =
  | "language_missing"
  | "content_missing"
  | "content_withdrawn"
  | "statements_conflict"
  | "blocked_statement"
  | "too_little_to_say";
export type InterpretOutcome =
  | { readonly status: "done"; readonly interpretation: Interpretation }
  | { readonly status: "hold"; readonly code: ContentHoldCode };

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
  const { result, content, pin, withdrawn, outlook, report } = input;
  const order = report.chapters.map((chapter) => chapter.key);
  if (!report.languages.some((language) => language === input.language)) {
    return { status: "hold", code: "language_missing" };
  }
  const problem = contentProblem(content, withdrawn, input.language, textsNeededBy(report));
  if (problem) return { status: "hold", code: problem };
  const language = input.language as ContentLanguage;
  const words = createWords(content, withdrawn, language);
  const { texts, refTo, word, monthOf } = words;
  const frame = (
    key: FrameKey | ReportFrameKey,
    fill: Readonly<Record<string, string | number>> = {},
  ) => refTo(key, fill);
  /** Texts that came with the second set. An older release does without. */
  const laterFrame = (key: LaterFrameKey) => (words.has(key) ? [refTo(key)] : []);
  const range = ({ start, end }: Period) =>
    frame("frame.range", { from: monthOf(start), to: monthOf(end) });

  const evidenceOf = (ids: readonly string[]): Evidence[] =>
    ids.map((finding) => {
      const { value, certainty, source } = result.findings[finding]!;
      return { finding, value, certainty, source, fact: factOf(finding, value, words) };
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

  const ordered = content.rules
    .filter((rule) => isRuleOf(report, rule.definition))
    .sort(
      (a, b) =>
        order.indexOf(a.definition.chapter) - order.indexOf(b.definition.chapter) ||
        a.definition.priority - b.definition.priority ||
        a.key.localeCompare(b.key),
    );
  /** The periods that stand above a statement as its heading. */
  const headings = new Map<string, readonly Period[]>();
  /** Shorter periods that at least one rule spoke about, and those that no rule could check. */
  const toldSubs = new Set<string>();
  const openSubs = new Set<string>();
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
      about: definition.about,
      rule: { key: rule.key, version: rule.version, checksum: rule.checksum },
      text: refTo(definition.text, fill),
      note: isCertain ? null : frame("frame.border"),
      sources: definition.sources,
      sourcesDiffer: definition.sourcesDiffer,
      release: pin,
      evidence: evidenceOf(findings),
    });
    const released = texts.get(definition.text)!.definition;
    /** Older texts name their months themselves. */
    const isDated = released.kind === "interpretation" && blanksOf(released.text).includes("from");
    const shorter = subPeriodOf(definition.when);
    if (shorter) {
      // One statement for each shorter period that fits. Never from a border.
      const missing = [...unknownSubPeriods];
      const told: { readonly period: Period; readonly statement: Statement }[] = [];
      const all = periods.filter(({ level }) => level === "sub");
      // Five years hold about ten. Beyond the limit nothing is said, and the trail names them.
      missing.push(...all.slice(RULE_LIMITS.subPeriods).map((period) => period.finding));
      for (const period of all.slice(0, RULE_LIMITS.subPeriods)) {
        const main = mainOf(period, periods);
        if (!main || !isNear(period.start) || !isNear(period.end)) {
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
          const statement = make(`${rule.key}:${period.finding}`, fill, findings);
          told.push({ period, statement });
          toldSubs.add(period.finding);
        }
      }
      missing.forEach((finding) => openSubs.add(finding));
      const isKnown = missing.length === 0;
      if (told.length > 0 && isDated) {
        hits.push({ rule, isCertain: true, statements: told.map((entry) => entry.statement) });
      } else if (told.length > 0) {
        // Said once, below the names of all its periods.
        const findings = told.flatMap(({ statement }) => statement.evidence.map((e) => e.finding));
        hits.push({
          rule,
          isCertain: true,
          statements: [make(rule.key, {}, [...new Set(findings)])],
        });
        headings.set(
          rule.key,
          told.map((entry) => entry.period),
        );
      }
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
    const told = own.filter(({ start, end }) => isNear(start) && isNear(end));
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
    if (!isDated) {
      told.forEach((period) => headings.set(`${rule.key}:${period.finding}`, [period]));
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

  const certain = hits.filter((hit) => hit.isCertain).map((hit) => hit.rule);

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
      const start = ({ id }: Statement) =>
        (headings.get(id)?.[0] ?? periods.find((period) => id.endsWith(`:${period.finding}`)))!
          .start.date;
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
  const said = new Map(order.map((key) => [key, inChapter(key)]));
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
    order.find((key) => chapters.has(key) && said.get(key)!.length > 0);
  // The sentence names the chapter that counts.
  const saysMixed = order.includes("summary") ? once(mixedIn) : undefined;
  // When nothing is left in those chapters, the sentence stands below the table of houses.
  const saysCancelled =
    once(cancelledIn) ?? (cancelledIn.size > 0 ? ("chart_overview" as const) : undefined);
  const chapterOf = new Map(ordered.map((rule) => [rule.key, rule.definition.chapter]));
  const outIn = (key: ReportChapter) => leftOut.filter((out) => chapterOf.get(out.rule) === key);
  const isOpenIn = (key: ReportChapter) =>
    outIn(key).some(({ reason }) => reason === "unknown" || reason === "border");

  // Which combinations of the list are there. One whose place a more exact statement took was
  // found too, unless that statement is void.
  const inPlaceOf = (key: string) =>
    certain.filter((rule) => rule.definition.replaces.includes(key)).map((rule) => rule.key);
  const isFound = (key: string): boolean =>
    hits.some((hit) => hit.isCertain && hit.rule.key === key) || inPlaceOf(key).some(isFound);
  const saidRules = new Set(statements.map((s) => s.rule.key));
  /** What took its place can be read somewhere in this report. */
  const isCovered = (key: string): boolean =>
    inPlaceOf(key).some((other) => saidRules.has(other) || isCovered(other));
  const listed = ordered.filter(
    (rule) =>
      rule.definition.chapter === "wealth_combinations" &&
      !leftOut.some((out) => out.rule === rule.key && out.reason === "withdrawn"),
  );
  const found = listed
    .map((rule) => rule.key)
    .filter((key) => certain.some((rule) => rule.key === key) && isFound(key));
  const isListOpen =
    isOpenIn("wealth_combinations") ||
    (said.get("wealth_combinations") ?? []).some((s) => s.certainty === "border");

  const summaryOf = (): Summary => {
    const rules = report.summary!;
    // In the order of the reader, so that a place counted once is counted where it is first said.
    const inOrder = order.flatMap((key) => said.get(key)!);
    const counts = countAreas(rules, inOrder);
    const isExact = result.time.precision === "exact";
    const areas = rules.areas.map(({ key: area }) => {
      const counted = counts.get(area)!;
      const lean = leanOf(rules, counted);
      const share = commonShare(report, area, lean, isExact);
      const ids = new Set([...counted.helps, ...counted.limits]);
      return {
        area,
        lean,
        ...counted,
        name: words.label(`area.${area}`),
        says: frame(`frame.lean_${lean}`),
        common: share === null ? null : frame("frame.common", { share }),
        chapters: order.filter((key) => said.get(key)!.some((s) => ids.has(s.id))),
      };
    });
    const leanIn = (area: "earning" | "keeping") => areas.find((a) => a.area === area)!.lean;
    const headline = headlineOf(leanIn("earning"), leanIn("keeping"));
    return {
      headline,
      says: frame(`frame.short_${headline}`),
      areas,
      now: order.includes("dasha_periods") ? nowOf() : null,
      combinations: order.includes("wealth_combinations")
        ? {
            found,
            total: listed.length,
            says: isListOpen
              ? frame("frame.yogas_open", { count: found.length, total: listed.length })
              : found.length > 0
                ? frame("frame.yogas_some", { count: found.length, total: listed.length })
                : frame("frame.yogas_none", { total: listed.length }),
          }
        : null,
      how: frame("frame.how_we_count"),
    };
  };
  /** The main period of today. When a date is not sure, that is what it says. */
  const nowOf = (): NonNullable<Summary["now"]> => {
    const { today } = input;
    const current = periods.find(
      ({ level, start, end }) => level === "main" && start.latest <= today && today < end.earliest,
    );
    const none: Counted = { helps: [], limits: [], neutral: [] };
    if (!current || !isNear(current.start) || !isNear(current.end)) {
      return { ...none, period: null, says: [frame("frame.now_unknown")] };
    }
    const own = said.get("dasha_periods")!;
    const counted = countPeriod(own, current.finding);
    const fill = {
      planet: word(`planet.${current.planet}`),
      from: monthOf(current.start),
      to: monthOf(current.end),
    };
    const [helps, limits, neutral] = [counted.helps, counted.limits, counted.neutral].map(
      (ids) => ids.length,
    ) as [number, number, number];
    if (helps + limits + neutral === 0 && !isOpenIn("dasha_periods")) {
      return { ...none, period: current.finding, says: [frame("frame.now_quiet", fill)] };
    }
    const ids = new Set([...counted.helps, ...counted.limits, ...counted.neutral]);
    const differs = (helps > 0 && limits > 0) || own.some((s) => ids.has(s.id) && s.sourcesDiffer);
    return {
      ...counted,
      period: current.finding,
      says: [
        frame("frame.now_period", { ...fill, helps, limits, neutral }),
        ...(differs ? [frame("frame.now_differ")] : []),
      ],
    };
  };

  /** The statements of a chapter about periods, each below its heading, no heading twice. */
  const groupsOf = (own: readonly Statement[]): PeriodGroup[] => {
    const groups = new Map<string, { periods: readonly Period[]; statements: string[] }>();
    for (const { id } of own) {
      const above = headings.get(id) ?? [];
      const key = above.length > 0 ? above.map((period) => period.finding).join() : id;
      const group = groups.get(key) ?? { periods: above, statements: [] };
      group.statements.push(id);
      groups.set(key, group);
    }
    return [...groups.values()].map((group) => ({
      statements: group.statements,
      periods: group.periods.map((period) => ({
        finding: period.finding,
        planet: words.start(word(`planet.${period.planet}`)),
        period: word(`period.${period.level}`),
        range: range(period),
      })),
    }));
  };
  /** Shorter periods that every rule was asked about, and none speaks of. */
  const quietPeriods = (): string[] => {
    const subs = periods.filter(({ level }) => level === "sub");
    if (!ordered.some((rule) => rule.definition.chapter === "outlook")) return [];
    const isQuiet = ({ finding }: Period) => !toldSubs.has(finding) && !openSubs.has(finding);
    return subs.filter(isQuiet).map((period) => {
      const name = word(`planet.${period.planet}`);
      const isAlone = subs.every((other) => other.planet !== period.planet || isQuiet(other));
      return isAlone ? name : `${name} (${range(period).text})`;
    });
  };
  const usesFindings = (prefix: string) =>
    statements.some((s) => s.evidence.some((e) => e.finding.startsWith(prefix)));

  const build = (key: ReportChapter, others: readonly Chapter[]): Chapter => {
    const own = said.get(key)!;
    const outHere = outIn(key);
    const isOpen = isOpenIn(key);
    const notes: TextRef[] = [];
    const after: TextRef[] = [];
    let practices: Chapter["practices"] = [];
    let chart: Chapter["chart"] = [];
    let houses: Chapter["houses"] = [];
    let terms: Chapter["terms"] = [];
    let rows: readonly PeriodRow[] = [];
    let summary: Summary | null = null;
    let isEmpty = false;
    switch (key) {
      case "introduction":
        notes.push(frame("frame.about"), frame("frame.made_by"));
        if (result.time.precision !== "exact") notes.push(frame("frame.rough_time"));
        break;
      case "summary":
        summary = summaryOf();
        break;
      case "chart_overview":
        chart = chartRows(result, words);
        houses = houseRows(result, words);
        terms = [
          ...(usesFindings("points.") ? [frame("frame.term_points")] : []),
          ...(usesFindings("d9.") ? [frame("frame.term_d9")] : []),
        ];
        break;
      case "outlook": {
        if (isOpen) notes.push(frame("frame.not_all_checked"));
        rows = periods.map((period) => ({
          finding: period.finding,
          level: period.level,
          planet: words.start(word(`planet.${period.planet}`)),
          period: word(`period.${period.level}`),
          from: monthOf(period.start),
          to: monthOf(period.end),
        }));
        isEmpty = rows.length === 0;
        const quiet = quietPeriods();
        if (quiet.length > 0) {
          after.push(frame("frame.quiet_periods", { planets: words.joined([...new Set(quiet)]) }));
        }
        break;
      }
      case "practices":
        practices = [...texts.values()]
          .sort((a, b) => a.key.localeCompare(b.key))
          .flatMap(({ key: name, definition }) =>
            definition.kind === "remedy"
              ? [{ text: refTo(name), sources: definition.sources }]
              : [],
          );
        isEmpty = practices.length === 0;
        if (!isEmpty) notes.push(frame("frame.practices"));
        break;
      case "wealth_combinations": {
        const isSure = outHere.every(({ reason }) => reason === "no" || reason === "withdrawn");
        if (isOpen) notes.push(frame("frame.not_all_checked"));
        else if (own.length === 0 && isSure) notes.push(frame("frame.none_found"));
        else if (!isListOpen) notes.push(frame("frame.yogas_checked", { total: listed.length }));
        const isElsewhere = (key: string) => !saidRules.has(key) && isCovered(key);
        if (found.some(isElsewhere)) notes.push(frame("frame.told_elsewhere"));
        break;
      }
      case "dasha_periods":
        // "None applies" would be wrong while something could not be checked.
        if (isOpen) notes.push(frame("frame.not_all_checked"));
        else if (own.length === 0) notes.push(frame("frame.no_period"));
        break;
      case "not_told": {
        notes.push(frame("frame.not_money"), frame("frame.not_work"), frame("frame.not_home"));
        const gone = others.filter((c) => c.state === "left_out" && c.key !== "practices");
        if (gone.length > 0) {
          const names = gone.map((chapter) => chapter.title.text).join(", ");
          notes.push(frame("frame.not_chapters", { chapters: names }));
        }
        break;
      }
      case "how_made":
        notes.push(
          frame("frame.how_made", { version: input.revision, date: words.day(input.madeOn) }),
        );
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
      groups: key === "dasha_periods" || key === "outlook" ? groupsOf(own) : [],
      after,
      practices,
      chart,
      houses,
      terms,
      periods: rows,
      summary,
    };
  };
  const others = order.filter((key) => key !== "not_told").map((key) => build(key, []));
  const chapters = order.map(
    (key) => others.find((chapter) => chapter.key === key) ?? build(key, others),
  );
  const interpretation: Interpretation = {
    schemaVersion: 2,
    interpretationVersion: INTERPRETATION_VERSION,
    summaryVersion: SUMMARY_VERSION,
    language,
    mode: result.mode,
    release: pin,
    title: frame("title.report"),
    opening: frame("frame.what_is"),
    labels: labelsOf(texts.get("words.report")!),
    chapters,
    leftOut,
  };

  // 5. Once more over the finished sentences, with the blanks filled.
  if (sentencesOf(interpretation).some((text) => blockedIn(text).length > 0)) {
    return { status: "hold", code: "blocked_statement" };
  }
  return { status: "done", interpretation };
}

function labelsOf({ key, version, checksum, definition }: ReleasedText): Interpretation["labels"] {
  return {
    key,
    version,
    checksum,
    words: definition.kind === "glossary" ? definition.words : {},
  };
}

const sentencesOf = (report: Interpretation) => textsOf(report).map(({ text }) => text);
