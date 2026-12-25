/**
 * One common format for everything a report may use. Built from the saved answers, always the same
 * for the same answers. What cannot be said is listed with a reason, never left out silently.
 * See docs/phase-08/implementation-plan.md sections 4 to 7.
 */
import type { TimePrecision } from "@arthaveda/core";
import type {
  AstroFacts,
  BirthFacts,
  DivisionalChart,
  HouseStrength,
  PlanetStrength,
  Positions,
  SignPoints,
} from "./answers.ts";
import { dayOf, momentMs } from "./answers.ts";
import type { CallMode, OperationKey } from "./catalogue.ts";
import type { DashaPeriod } from "./input.ts";
import {
  KARANAS,
  NAKSHATRAS,
  TITHIS,
  YOGAS,
  karanaIndex,
  mustNotNameAnother,
  tithiIndex,
  yogaIndex,
} from "./names.ts";
import type { CallPlan } from "./plan.ts";
import { must } from "./reading.ts";
import { DAY_MS, dividedSign, signIndex } from "./rules.ts";
import { ayanamshaOf, wayTo } from "./sky.ts";
import {
  DIVIDED_CHARTS,
  SKY_TOLERANCE,
  nakshatraIndex,
  quarterIndex,
  type BirthWindow,
  type Point,
} from "./window.ts";
import {
  DASHA_YEAR_DAYS,
  PLANETS,
  SIGNS,
  SIGN_LORDS,
  VISIBLE_PLANETS,
  nakshatraLordOf,
  type Planet,
  type Sign,
} from "./zodiac.ts";

/** Raised when the same answers would give other findings. */
export const MAPPING_VERSION = 1;

export type Omission =
  | "time_unknown"
  | "changes_in_margin"
  | "needs_exact_time"
  /** The call plan leaves the call out, because no rule or table uses it. */
  | "not_bought"
  /** AstrologyAPI has it, and we decided not to use it. */
  | "not_supported"
  /** For a very old person: the known periods do not reach that far. */
  | "periods_ended"
  /** Nobody could show that it is what it seems to be. */
  | "not_verified";

export type Certainty =
  | "certain"
  /** One minute more or less would change it. */
  | "near_border"
  /** A date, with the earliest and the latest day it can be. */
  | "range";

export interface FindingSource {
  readonly operation: OperationKey;
  readonly calculatedAt: string;
  /** Their documentation, as we read it. They publish no version. */
  readonly providerVersion: string;
  readonly checkVersion: number;
  readonly mappingVersion: number;
  readonly mode: CallMode;
  /**
   * recalculated: we worked it out ourselves and got the same. consistent: its sums and relations
   * hold. provider_only: we have nothing to compare it with.
   */
  readonly checked: "recalculated" | "consistent" | "provider_only";
}

export type FindingValue =
  | string
  | number
  | boolean
  | null
  | readonly FindingValue[]
  | { readonly [key: string]: FindingValue };

export interface Finding {
  readonly value: FindingValue;
  readonly certainty: Certainty;
  readonly source: FindingSource;
}

export interface CalculationResult {
  /** 2: parts that the call plan leaves out are listed as not bought. */
  readonly schemaVersion: 2;
  readonly plan: { readonly key: string; readonly version: number };
  readonly mode: CallMode;
  readonly conventions: {
    readonly zodiac: "sidereal";
    readonly ayanamsha: { readonly name: "lahiri"; readonly degrees: number };
    readonly houses: "whole_sign";
    readonly nodes: "mean";
    readonly dashaYearDays: number;
  };
  readonly time: {
    readonly precision: TimePrecision;
    readonly marginMinutes: number;
    /** A person chose the time offset, because the records are weak. */
    readonly offsetConfirmed: boolean;
  };
  readonly findings: Readonly<Record<string, Finding>>;
  readonly omitted: Readonly<Record<string, Omission>>;
}

export interface SavedAnswer {
  readonly value: unknown;
  readonly calculatedAt: string;
  readonly sourceVersion: string;
}

export interface ResultInput {
  /** The whole plan of the order, before a rough birth time takes calls away. */
  readonly plan: CallPlan;
  readonly answers: ReadonlyMap<string, SavedAnswer>;
  readonly window: BirthWindow;
  readonly isExact: boolean;
  readonly offsetConfirmed: boolean;
  readonly mode: CallMode;
  readonly birthMs: number;
  /** False for a very old person: the known periods end before the five years do. */
  readonly coversOutlook: boolean;
}

const low = <T extends string>(text: T) => text.toLowerCase() as Lowercase<T>;
const POINTS = ["Ascendant", ...PLANETS] as const;
const TWELVE = Array.from({ length: 12 }, (_, at) => at + 1);
const NINE = TWELVE.slice(0, 9);
/** The Sun is never combust, and the nodes have no light. */
const CAN_BE_COMBUST = VISIBLE_PLANETS.filter((planet) => planet !== "Sun");
const chartName = (key: (typeof DIVIDED_CHARTS)[number]) => key.replace("horo_chart_", "");

/** Never offered, whatever the birth time is. */
const NEVER: Readonly<Record<string, Omission>> = {
  annual_charts: "not_supported",
  doshas: "not_supported",
  remedies: "not_supported",
  transits: "not_verified",
};

const chartFindings = (chart: string): readonly string[] => [
  `${chart}.ascendant`,
  ...TWELVE.map((house) => `${chart}.house.${house}`),
  ...PLANETS.map((planet) => `${chart}.planet.${low(planet)}`),
];

/** Every result a complete report has. `subLists` is 1 when the years touch one main period only. */
export function expectedFindings(subLists: number): readonly string[] {
  return [
    ...["d1", ...DIVIDED_CHARTS.map(chartName)].flatMap(chartFindings),
    ...POINTS.map((point) => `d1.nakshatra.${low(point)}`),
    ...CAN_BE_COMBUST.map((planet) => `d1.combust.${low(planet)}`),
    ...NINE.map((at) => `dasha.main.${at}`),
    ...NINE.slice(0, subLists).flatMap((list) => NINE.map((at) => `dasha.sub.${list}.${at}`)),
    ...VISIBLE_PLANETS.map((planet) => `strength.planet.${low(planet)}`),
    ...TWELVE.map((house) => `strength.house.${house}`),
    ...SIGNS.map((sign) => `points.sign.${low(sign)}`),
    "panchang.tithi",
    "panchang.yoga",
    "panchang.karana",
  ];
}

/** Without a birth time nothing of this report is left. No call is made for it. */
export const omittedWithoutTime = (): Readonly<Record<string, Omission>> => ({
  ...Object.fromEntries(expectedFindings(2).map((id) => [id, "time_unknown" as const])),
  ...NEVER,
});

/** Present or left out with a reason. Never both, never neither, and nothing unexpected. */
export function mustBeComplete(
  result: Pick<CalculationResult, "findings" | "omitted">,
  expected: readonly string[],
): void {
  const all = [...expected, ...Object.keys(NEVER)];
  const known = new Set(all);
  must(
    all.every((id) => Object.hasOwn(result.findings, id) !== Object.hasOwn(result.omitted, id)),
    "result_incomplete",
  );
  must(
    [...Object.keys(result.findings), ...Object.keys(result.omitted)].every((id) => known.has(id)),
    "result_unknown_part",
  );
}

export function buildResult(input: ResultInput): CalculationResult {
  const { answers, window, isExact, mode } = input;
  const findings: Record<string, Finding> = {};
  const omitted: Record<string, Omission> = { ...NEVER };
  const valueOf = <T>(slot: string) => answers.get(slot)?.value as T;
  const isBought = (key: OperationKey) => input.plan.slots.some((s) => s.operation === key);

  const sourceOf = (slot: string, checked: FindingSource["checked"]): FindingSource => {
    const { calculatedAt, sourceVersion } = answers.get(slot)!;
    const [, providerVersion, checkVersion] = /^(.+)\/c(\d+)$/.exec(sourceVersion) ?? [];
    must(providerVersion !== undefined && calculatedAt !== "", "result_source");
    return {
      operation: slot.replace(/\.\d$/, "") as OperationKey,
      calculatedAt,
      providerVersion,
      checkVersion: Number(checkVersion),
      mappingVersion: MAPPING_VERSION,
      mode,
      checked,
    };
  };
  const add = (id: string, value: FindingValue, certainty: Certainty, source: FindingSource) => {
    must(!Object.hasOwn(findings, id) && !Object.hasOwn(omitted, id), "result_twice");
    findings[id] = { value, certainty, source };
  };
  /** An exact time keeps what stands on a border and says so. A rough one leaves it out. */
  const addIf = (stays: boolean, id: string, value: FindingValue, source: FindingSource) => {
    if (stays) add(id, value, "certain", source);
    else if (isExact) add(id, value, "near_border", source);
    else omitted[id] = "changes_in_margin";
  };
  const degreeOf = (point: Point, degree: number) => ({
    degree: Math.round(degree * 10_000) / 10_000,
    /** How far it may be from there, for the time that was given. */
    within: Math.ceil(window.reach(point) * 100) / 100,
  });

  const positions = valueOf<Positions>("planets");
  const planetSource = sourceOf("planets", "recalculated");
  const { ascendant, planets } = positions;

  // Birth chart. A rough time comes this far only when the ascendant is certain.
  must(isExact || window.sign.Ascendant, "result_ascendant");
  const chart = (
    name: string,
    source: FindingSource,
    rising: Sign,
    risingStays: boolean,
    indexOf: (degree: number) => number,
    placed: readonly { planet: Planet; sign: Sign; more?: object }[],
    risingMore: object = {},
  ) => {
    const all = placed.map((p) => {
      const possible = window.resultsOf(p.planet, indexOf);
      return { ...p, possible, stays: possible.size === 1 };
    });
    const from = SIGNS.indexOf(rising);
    const houseOf = (sign: Sign) => ((SIGNS.indexOf(sign) - from + 12) % 12) + 1;
    addIf(risingStays, `${name}.ascendant`, { sign: low(rising), ...risingMore }, source);
    const known = all.filter((p) => p.stays || isExact);
    for (const house of TWELVE) {
      const index = (from + house - 1) % 12;
      const sign = SIGNS[index]!;
      /** A planet on a border may stand here or next door. */
      const isOpen = all.some((p) => !p.stays && (p.sign === sign || p.possible.has(index)));
      const value = {
        sign: low(sign),
        lord: low(SIGN_LORDS[sign]),
        planets: known.filter((p) => p.sign === sign).map((p) => low(p.planet)),
        // False: a planet whose sign is not certain may stand here as well.
        isComplete: isExact || !isOpen,
      };
      addIf(risingStays && !(isExact && isOpen), `${name}.house.${house}`, value, source);
    }
    for (const { planet, sign, stays, more } of all) {
      const house = risingStays || isExact ? houseOf(sign) : null;
      const isSure = stays && (risingStays || !isExact);
      const value = { sign: low(sign), house, ...more } as FindingValue;
      addIf(isExact ? isSure : stays, `${name}.planet.${low(planet)}`, value, source);
    }
  };
  chart(
    "d1",
    planetSource,
    ascendant.sign,
    window.sign.Ascendant,
    signIndex,
    planets.map(({ planet, sign, degree, retrograde }) => ({
      planet,
      sign,
      more: {
        ...degreeOf(planet, degree),
        // Null: it was turning around.
        isRetrograde: window.direction(planet) ? retrograde : null,
      },
    })),
    degreeOf("Ascendant", ascendant.degree),
  );
  for (const point of [{ planet: "Ascendant" as const, ...ascendant }, ...planets]) {
    const index = nakshatraIndex(point.degree);
    mustNotNameAnother(point.nakshatra, NAKSHATRAS, index, "nakshatra_name");
    addIf(
      window.nakshatra[point.planet],
      `d1.nakshatra.${low(point.planet)}`,
      {
        nakshatra: NAKSHATRAS[index]!,
        quarter: (quarterIndex(point.degree) % 4) + 1,
        lord: low(nakshatraLordOf(point.degree)),
      },
      planetSource,
    );
  }
  const theirs = sourceOf("planets", "provider_only");
  for (const planet of CAN_BE_COMBUST) {
    const id = `d1.combust.${low(planet)}`;
    if (!isExact) omitted[id] = "needs_exact_time";
    else add(id, planets.find((p) => p.planet === planet)!.combust, "certain", theirs);
  }

  // Divided charts.
  for (const key of DIVIDED_CHARTS) {
    if (!isBought(key)) {
      for (const id of chartFindings(chartName(key))) omitted[id] = "not_bought";
      continue;
    }
    const divided = valueOf<DivisionalChart>(key);
    chart(
      chartName(key),
      sourceOf(key, "recalculated"),
      divided.ascendant,
      window.divided(key, "Ascendant"),
      (degree) => dividedSign(key, degree),
      PLANETS.map((planet) => ({
        planet,
        sign: divided.signs.find((s) => s.planets.includes(planet))!.sign,
      })),
    );
  }

  // Dasha periods.
  const main = valueOf<readonly DashaPeriod[] | undefined>("major_vdasha");
  const periods = (slot: string, prefix: string) => {
    const source = sourceOf(slot, "recalculated");
    const { earlier, later } = window.reachOfPeriods;
    const when = (text: string) => ({
      date: dayOf(text),
      earliest: dayOf(text, -earlier),
      latest: dayOf(text, later),
    });
    valueOf<readonly DashaPeriod[]>(slot).forEach(({ planet, start, end }, at) => {
      const value = { planet: low(planet), start: when(start), end: when(end) };
      add(`${prefix}.${at + 1}`, value, window.periodShift ? "range" : "near_border", source);
    });
  };
  const leaveOut = (prefix: string, reason: Omission) => {
    for (const at of NINE) omitted[`${prefix}.${at}`] = reason;
  };
  if (main) periods("major_vdasha", "dasha.main");
  else leaveOut("dasha.main", "changes_in_margin");
  let subLists = 0;
  let isOver = !input.coversOutlook;
  for (const list of [1, 2]) {
    const slot = `sub_vdasha.${list}`;
    if (answers.has(slot)) periods(slot, `dasha.sub.${list}`);
    else if (!main || !(isExact || window.subPeriods)) {
      leaveOut(`dasha.sub.${list}`, "changes_in_margin");
    } else if (isOver) {
      // Said once, for the years after the last period.
      leaveOut(`dasha.sub.${list}`, "periods_ended");
      isOver = false;
    } else continue;
    subLists = list;
  }

  // Strengths and points.
  const strengths = valueOf<readonly PlanetStrength[] | undefined>("shadbala");
  const houses = valueOf<readonly HouseStrength[] | undefined>("bhavabala");
  // They also depend on whose sign each planet stands in, so on all signs.
  const strengthStays = (planet: Planet) => window.points && window.strength(planet);
  for (const planet of VISIBLE_PLANETS) {
    const id = `strength.planet.${low(planet)}`;
    if (!strengths) {
      omitted[id] = "needs_exact_time";
      continue;
    }
    const { virupa, required, percent, strong } = strengths.find((s) => s.planet === planet)!;
    const rank = 1 + strengths.filter((s) => s.percent > percent).length;
    const value = { virupa, required, percent, isStrong: strong, rank };
    addIf(strengthStays(planet), id, value, sourceOf("shadbala", "consistent"));
  }
  for (const house of TWELVE) {
    const id = `strength.house.${house}`;
    if (!houses) {
      omitted[id] = isBought("bhavabala") ? "needs_exact_time" : "not_bought";
      continue;
    }
    const { virupa, percent, rank } = houses[house - 1]!;
    addIf(
      VISIBLE_PLANETS.every(strengthStays),
      id,
      { virupa, percent, rank },
      sourceOf("bhavabala", "consistent"),
    );
  }
  const points = valueOf<readonly SignPoints[] | undefined>("sarvashtak");
  for (const sign of SIGNS) {
    const id = `points.sign.${low(sign)}`;
    const row = points?.find((p) => p.sign === sign);
    if (!row) omitted[id] = "changes_in_margin";
    else {
      const value = { total: row.total, points: { ...row.points } };
      addIf(window.points, id, value, sourceOf("sarvashtak", "recalculated"));
    }
  }

  // Parts of the day.
  const facts = valueOf<AstroFacts>("astro_details");
  const sun = planets.find((p) => p.planet === "Sun")!.degree;
  const moon = planets.find((p) => p.planet === "Moon")!.degree;
  for (const [id, names, indexOf, word] of [
    ["panchang.tithi", TITHIS, tithiIndex, facts.tithi],
    ["panchang.yoga", YOGAS, yogaIndex, facts.yoga],
    ["panchang.karana", KARANAS, karanaIndex, facts.karana],
  ] as const) {
    if (!isExact) {
      omitted[id] = "needs_exact_time";
      continue;
    }
    const index = indexOf(sun, moon);
    const near = [-1, 0, 1].flatMap((by) => {
      const at = moon + by * (window.reach("Moon") + 2 * SKY_TOLERANCE);
      return names[indexOf(sun, at)]!;
    });
    const isSure = new Set(near).size === 1;
    // On a border their word may already be the next one.
    if (isSure) mustNotNameAnother(word, names, index, "day_name");
    addIf(isSure, id, names[index]!, sourceOf("astro_details", "recalculated"));
  }

  // Both ends of the first period around the birth, also after everything was read again.
  if (main && window.periodShift) {
    const { earlier, later } = window.periodShift;
    must(
      momentMs(main[0]!.start) - (earlier + 1) * DAY_MS <= input.birthMs &&
        momentMs(main[0]!.end) + (later + 1) * DAY_MS >= input.birthMs,
      "result_period",
    );
  }
  const { ayanamsha } = valueOf<BirthFacts>("birth_details");
  must(Math.abs(wayTo(ayanamsha, ayanamshaOf(input.birthMs))) < SKY_TOLERANCE, "result_ayanamsha");
  const result: CalculationResult = {
    schemaVersion: 2,
    plan: { key: input.plan.key, version: input.plan.version },
    mode,
    conventions: {
      zodiac: "sidereal",
      ayanamsha: { name: "lahiri", degrees: Math.round(ayanamsha * 10_000) / 10_000 },
      houses: "whole_sign",
      nodes: "mean",
      dashaYearDays: DASHA_YEAR_DAYS,
    },
    time: {
      precision: isExact ? "exact" : "approximate",
      marginMinutes: isExact ? 0 : window.marginMinutes,
      offsetConfirmed: input.offsetConfirmed,
    },
    findings,
    omitted,
  };
  mustBeComplete(result, expectedFindings(subLists));
  return result;
}
