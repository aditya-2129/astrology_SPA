/**
 * The closed language of interpretation rules. A rule is data: a tree of fourteen known tests about
 * the chart. No formulas, patterns, field paths, loops or references to a birth detail.
 * See docs/phase-09/implementation-plan.md section 4 and docs/second-set/implementation-plan.md.
 */
import {
  invalid,
  integer,
  isPlainObject,
  list,
  matching,
  object,
  oneOf,
} from "../config/validate.ts";
import { boolean, fixed, type Parser } from "../config/validate.ts";

export const RULE_LIMITS = {
  rules: 200,
  tests: 40,
  levels: 5,
  ruleCharacters: 8_000,
  textCharacters: 700,
  /** For one report, over both passes. */
  steps: 20_000,
  /** Shorter periods that one rule looks at. Five years hold about ten. */
  subPeriods: 20,
  /** What twenty-eight saved parts can carry. */
  releaseCharacters: 448_000,
} as const;

export const CONTENT_PLANETS = [
  "sun",
  "moon",
  "mars",
  "mercury",
  "jupiter",
  "venus",
  "saturn",
  "rahu",
  "ketu",
] as const;
export type ContentPlanet = (typeof CONTENT_PLANETS)[number];

/**
 * benefic: Jupiter, Venus, and Mercury when no malefic is in its sign.
 * malefic: Sun, Mars, Saturn, Rahu, Ketu. star_planet: Mars, Mercury, Jupiter, Venus, Saturn.
 */
export const PLANET_GROUPS = ["benefic", "malefic", "star_planet"] as const;
export type PlanetGroup = (typeof PLANET_GROUPS)[number];

const TWELVE = Array.from({ length: 12 }, (_, at) => at + 1);
export type Who = ContentPlanet | `lord:${number}`;
const WHO: readonly string[] = [...CONTENT_PLANETS, ...TWELVE.map((n) => `lord:${n}`)];
const ANY_OF: readonly string[] = [...WHO, ...PLANET_GROUPS];

export const DIGNITIES = ["own", "exalted", "debilitated", "enemy", "own_d9"] as const;
export type Dignity = (typeof DIGNITIES)[number];

export type RuleTest =
  | { readonly test: "is_planet"; readonly who: Who; readonly is: readonly ContentPlanet[] }
  | {
      readonly test: "in_house";
      readonly who: Who | PlanetGroup;
      readonly houses: readonly number[];
    }
  | {
      readonly test: "in_house_from";
      readonly who: Who | PlanetGroup;
      readonly from: Who;
      readonly houses: readonly number[];
    }
  | { readonly test: "dignity"; readonly who: Who; readonly in: readonly Dignity[] }
  | { readonly test: "with"; readonly who: Who; readonly other: Who | PlanetGroup }
  | { readonly test: "aspected_by"; readonly who: Who; readonly by: Who | PlanetGroup }
  | { readonly test: "strong"; readonly who: Who }
  | { readonly test: "points_compare"; readonly more: number; readonly than: number }
  | { readonly test: "is_combust"; readonly who: Who }
  | { readonly test: "period_of"; readonly who: Who }
  /** Who rules the sign in which this planet stands in the D9 chart. */
  | { readonly test: "d9_lord_is"; readonly who: Who; readonly is: readonly ContentPlanet[] }
  /** The same sign in both charts. */
  | { readonly test: "same_sign_d9"; readonly who: Who }
  /** BPHS 72.3: many are more than 30, few are fewer than 25. */
  | { readonly test: "points_total"; readonly house: number; readonly is: "many" | "few" }
  /**
   * A shorter period whose planet stands in one of these signs counted from the planet of its main
   * period. `friendly` leaves out natural enemies of that planet and of the ascendant's lord.
   */
  | {
      readonly test: "sub_period";
      readonly houses: readonly number[];
      readonly friendly: boolean;
    };
export type RuleTestName = RuleTest["test"];

export type Condition =
  | RuleTest
  | { readonly all: readonly Condition[] }
  | { readonly any: readonly Condition[] }
  | { readonly not: Condition };

export const TOPICS = ["wealth", "keeping", "home", "work", "periods"] as const;
export type Topic = (typeof TOPICS)[number];
export const STANCES = ["helps", "limits", "neutral"] as const;
export type Stance = (typeof STANCES)[number];

/** In the order of the report. */
export const REPORT_CHAPTERS = [
  "introduction",
  "summary",
  "chart_overview",
  "wealth_combinations",
  "strengths_weaknesses",
  "keeping_money",
  "income_career",
  "property_vehicles",
  "dasha_periods",
  "outlook",
  "practices",
  "not_told",
  "how_made",
] as const;
export type ReportChapter = (typeof REPORT_CHAPTERS)[number];
/** Chapters without rules of their own, added after the first releases of texts. */
export const LATER_CHAPTERS = ["not_told", "how_made"] as const satisfies readonly ReportChapter[];
export const RULE_CHAPTERS = [
  "wealth_combinations",
  "strengths_weaknesses",
  "keeping_money",
  "income_career",
  "property_vehicles",
  "dasha_periods",
  "outlook",
] as const satisfies readonly ReportChapter[];
export type RuleChapter = (typeof RULE_CHAPTERS)[number];

export const SOURCE_WORKS = ["bphs", "brihat_jataka", "phaladeepika", "yajnavalkya"] as const;
export interface ClassicalSource {
  readonly work: (typeof SOURCE_WORKS)[number];
  readonly edition: string;
  readonly verses: readonly string[];
}

export interface RuleDefinition {
  readonly schema: 1;
  readonly topic: Topic;
  /** The one thing the rule speaks of, so that rules about the same thing can be found. */
  readonly about: string;
  readonly priority: number;
  readonly stance: Stance;
  readonly chapter: RuleChapter;
  readonly when: Condition;
  readonly onBorder: "with_note" | "leave_out";
  readonly replaces: readonly string[];
  readonly together: readonly string[];
  readonly sources: readonly ClassicalSource[];
  readonly sourcesDiffer: boolean;
  readonly text: string;
}

/**
 * The most steps this condition can take in one reading of a chart. Of all groups "benefic" takes
 * most: three planets, and five looks at who is with Mercury.
 */
export function mostSteps(condition: Condition): number {
  if ("not" in condition) return mostSteps(condition.not);
  if (!("test" in condition)) {
    const parts = "all" in condition ? condition.all : condition.any;
    return parts.reduce((sum, part) => sum + mostSteps(part), 0);
  }
  if (condition.test === "sub_period") return 2 + RULE_LIMITS.subPeriods;
  if (condition.test === "dignity") return 1 + condition.in.length;
  const isGroup = Object.values(condition).some((value) =>
    (PLANET_GROUPS as readonly unknown[]).includes(value),
  );
  return isGroup ? 9 : 2;
}

export const contentKey = matching(/^[a-z][a-z0-9]{1,15}\.[a-z][a-z0-9_]{1,46}$/, "a content key");
const who = oneOf(WHO as readonly Who[]);
const anyOf = oneOf(ANY_OF as readonly (Who | PlanetGroup)[]);
const house = integer(1, 12);
const houses = list(house, { min: 1, max: 11, unique: true });

const TESTS: Readonly<Record<RuleTestName, Parser<unknown>>> = {
  is_planet: object({
    test: oneOf(["is_planet"]),
    who,
    is: list(oneOf(CONTENT_PLANETS), { min: 1, max: 8, unique: true }),
  }),
  in_house: object({ test: oneOf(["in_house"]), who: anyOf, houses }),
  in_house_from: object({ test: oneOf(["in_house_from"]), who: anyOf, from: who, houses }),
  dignity: object({
    test: oneOf(["dignity"]),
    who,
    in: list(oneOf(DIGNITIES), { min: 1, max: DIGNITIES.length, unique: true }),
  }),
  with: object({ test: oneOf(["with"]), who, other: anyOf }),
  aspected_by: object({ test: oneOf(["aspected_by"]), who, by: anyOf }),
  strong: object({ test: oneOf(["strong"]), who }),
  points_compare: object({ test: oneOf(["points_compare"]), more: house, than: house }),
  is_combust: object({ test: oneOf(["is_combust"]), who }),
  period_of: object({ test: oneOf(["period_of"]), who }),
  d9_lord_is: object({
    test: oneOf(["d9_lord_is"]),
    who,
    is: list(oneOf(CONTENT_PLANETS), { min: 1, max: 8, unique: true }),
  }),
  same_sign_d9: object({ test: oneOf(["same_sign_d9"]), who }),
  points_total: object({
    test: oneOf(["points_total"]),
    house,
    is: oneOf(["many", "few"] as const),
  }),
  sub_period: object({ test: oneOf(["sub_period"]), houses, friendly: boolean }),
};
const testName = oneOf(Object.keys(TESTS) as RuleTestName[]);

interface Count {
  tests: number;
}

function parseCondition(
  value: unknown,
  path: string,
  count: Count,
  level: number,
  isNegated: boolean,
): Condition {
  if (level > RULE_LIMITS.levels) return invalid(path, "too many levels");
  if (!isPlainObject(value)) return invalid(path, "expected a plain object");
  if (Object.hasOwn(value, "test")) {
    count.tests += 1;
    if (count.tests > RULE_LIMITS.tests) return invalid(path, "too many tests");
    const name = testName(value.test, `${path}.test`);
    const parsed = TESTS[name](value, path) as RuleTest;
    // Only AstrologyAPI says what is combust. It may hold a statement back, never cause one.
    if (parsed.test === "is_combust" && !isNegated) return invalid(path, "allowed only under not");
    if (parsed.test === "points_compare" && parsed.more === parsed.than) {
      return invalid(path, "compares a house with itself");
    }
    return parsed;
  }
  const keys = Object.keys(value);
  const [join] = keys;
  if (keys.length !== 1) return invalid(path, "expected one test or one joining word");
  if (join === "not") {
    return { not: parseCondition(value.not, `${path}.not`, count, level + 1, !isNegated) };
  }
  if (join !== "all" && join !== "any") return invalid(path, "unknown joining word");
  const parts = value[join];
  if (!Array.isArray(parts) || parts.length < 1 || parts.length > RULE_LIMITS.tests) {
    return invalid(path, "list size out of range");
  }
  const parsed = parts.map((part, at) =>
    parseCondition(part, `${path}.${join}[${at}]`, count, level + 1, isNegated),
  );
  return join === "all" ? { all: parsed } : { any: parsed };
}

/** Every test of a condition, in order. */
export function testsOf(condition: Condition): readonly RuleTest[] {
  if ("test" in condition) return [condition];
  if ("not" in condition) return testsOf(condition.not);
  return ("all" in condition ? condition.all : condition.any).flatMap(testsOf);
}

/** The period a rule is about, when it is a rule about periods. */
export function periodOf(condition: Condition): Who | null {
  const parts = "all" in condition ? condition.all : [condition];
  const found = parts.find((part) => "test" in part && part.test === "period_of");
  return found && "test" in found && found.test === "period_of" ? found.who : null;
}

export type SubPeriodTest = Extract<RuleTest, { readonly test: "sub_period" }>;
/** The shorter periods a rule is about. Such a rule is this one test and nothing else. */
export const subPeriodOf = (condition: Condition): SubPeriodTest | null =>
  "test" in condition && condition.test === "sub_period" ? condition : null;

/** The blanks that the text of a rule must have, in the order of the alphabet. */
/** Every blank of a dated text. Undated ones leave the dates to the heading above them. */
export function blanksFor(condition: Condition): readonly string[] {
  if (subPeriodOf(condition)) return ["from", "main", "planet", "to"];
  return periodOf(condition) === null ? [] : ["from", "period", "planet", "to"];
}

const DATE_BLANKS: readonly string[] = ["from", "to", "period"];
/** A text for periods names all of its dates, or none and stands below a heading that does. */
export function blanksFit(condition: Condition, blanks: readonly string[]): boolean {
  const all = blanksFor(condition);
  if (blanks.join() === all.join()) return true;
  return blanks.every((blank) => all.includes(blank) && !DATE_BLANKS.includes(blank));
}

const EVERY_HOUSE = new Set(TWELVE);
/** The houses in which `who` can stand when the condition holds. All twelve: it does not say. */
function housesLeft(condition: Condition, who: string): ReadonlySet<number> {
  if ("test" in condition) {
    return condition.test === "in_house" && condition.who === who
      ? new Set(condition.houses)
      : EVERY_HOUSE;
  }
  if ("not" in condition) {
    const inner = condition.not;
    return "test" in inner && inner.test === "in_house" && inner.who === who
      ? new Set(TWELVE.filter((house) => !inner.houses.includes(house)))
      : EVERY_HOUSE;
  }
  const parts = ("all" in condition ? condition.all : condition.any).map((p) => housesLeft(p, who));
  return new Set(
    TWELVE.filter((house) =>
      "all" in condition ? parts.every((p) => p.has(house)) : parts.some((p) => p.has(house)),
    ),
  );
}

/** Certainly never both: one planet or lord cannot stand in two houses, nor points be many and few. */
export function areNeverTogether(a: Condition, b: Condition): boolean {
  const people = new Set(
    testsOf(a).flatMap((t) =>
      t.test === "in_house" && WHO.includes(t.who) ? [t.who as string] : [],
    ),
  );
  const isApart = [...people].some((who) => {
    const left = housesLeft(b, who);
    return [...housesLeft(a, who)].every((house) => !left.has(house));
  });
  const points = (condition: Condition) =>
    "test" in condition && condition.test === "points_total" ? condition : null;
  const [x, y] = [points(a), points(b)];
  return isApart || (x !== null && y !== null && x.house === y.house && x.is !== y.is);
}

const verse = matching(/^\d{1,3}\.\d{1,3}(-\d{1,3})?$/, "a verse");
export const classicalSource = object({
  work: oneOf(SOURCE_WORKS),
  edition: matching(/^[a-z][a-z0-9-]{1,31}$/, "an edition"),
  verses: list(verse, { min: 1, max: 8, unique: true }),
});

const others = list(contentKey, { max: 12, unique: true });
const ruleShape = object({
  schema: fixed(1 as const),
  topic: oneOf(TOPICS),
  about: matching(/^(lord:([1-9]|1[0-2])|[a-z][a-z_]{2,31})$/, "a subject"),
  priority: integer(0, 9_999),
  stance: oneOf(STANCES),
  chapter: oneOf(RULE_CHAPTERS),
  when: (value: unknown, path: string) => parseCondition(value, path, { tests: 0 }, 1, false),
  onBorder: oneOf(["with_note", "leave_out"] as const),
  replaces: others,
  together: others,
  sources: list(classicalSource, { min: 1, max: 4 }),
  sourcesDiffer: boolean,
  text: contentKey,
});

export function parseRule(value: unknown, path = "rule"): RuleDefinition {
  // Before anything is walked through, so a huge or deep one costs nothing.
  let size: number;
  try {
    size = JSON.stringify(value)?.length ?? 0;
  } catch {
    return invalid(path, "cannot be written as JSON");
  }
  if (size > RULE_LIMITS.ruleCharacters) return invalid(path, "too long");
  const rule = ruleShape(value, path);
  const periods = testsOf(rule.when).filter((t) => t.test === "period_of").length;
  // Their sums hold, but nobody could work them out again. So never the only reason.
  if (testsOf(rule.when).every((t) => t.test === "strong")) {
    return invalid(`${path}.when`, "strength may not stand alone");
  }
  const isPeriodRule = rule.chapter === "dasha_periods";
  if (periods !== (isPeriodRule ? 1 : 0) || (isPeriodRule && periodOf(rule.when) === null)) {
    return invalid(`${path}.when`, "a period belongs to a period rule, once and not nested");
  }
  const isShorter = subPeriodOf(rule.when) !== null;
  const hasShorter = testsOf(rule.when).some((t) => t.test === "sub_period");
  if (hasShorter !== isShorter || isShorter !== (rule.chapter === "outlook")) {
    return invalid(`${path}.when`, "a shorter period stands alone, in the outlook");
  }
  if ((isPeriodRule || isShorter) && rule.onBorder !== "leave_out") {
    return invalid(`${path}.onBorder`, "periods are never shown from a border");
  }
  if (
    [...rule.replaces, ...rule.together].some(
      (key) => rule.together.includes(key) && rule.replaces.includes(key),
    )
  ) {
    return invalid(`${path}.together`, "a rule cannot be replaced and shown");
  }
  return rule;
}
