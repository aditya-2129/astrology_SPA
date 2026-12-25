/**
 * What stays the same between the earliest and the latest moment a person can have been born.
 * One rule for every result: only what does not change is certain.
 * See docs/phase-08/implementation-plan.md section 4.
 */
import {
  EXACT_MARGIN_MINUTES,
  ascendantDegree,
  birthMs,
  risingDegrees,
  type PlacedMoment,
} from "@arthaveda/core";
import { DIVISIONS, dividedSign, signIndex, type DividedChart } from "./rules.ts";
import { STANDING, skyAt, wayTo, type Sky } from "./sky.ts";
import {
  DASHA_YEARS,
  NAKSHATRA_DEGREES,
  PADA_DEGREES,
  PLANETS,
  VISIBLE_PLANETS,
  type Planet,
} from "./zodiac.ts";

/** An exact time is still only a whole minute. */
export const EXACT_MARGIN = EXACT_MARGIN_MINUTES;
/** How far our own sky and a paid answer may be apart. On a border nothing is certain. */
export const SKY_TOLERANCE = 0.05;
/** Sub-periods whose dates may move further than this say too little about a year. */
export const MAX_SUB_PERIOD_SHIFT_DAYS = 30;

export type Point = Planet | "Ascendant";

export interface BirthWindow {
  readonly marginMinutes: number;
  /** The sky at the time that was given. */
  readonly sky: Sky;
  /** The same result for every possible degree of this point. */
  holds(point: Point, resultOf: (degree: number) => number): boolean;
  /** Every result that a possible degree of this point gives. */
  resultsOf(point: Point, resultOf: (degree: number) => number): ReadonlySet<number>;
  /** The most degrees between the point at the given time and at any possible one. */
  reach(point: Point): number;
  readonly sign: Readonly<Record<Point, boolean>>;
  readonly nakshatra: Readonly<Record<Point, boolean>>;
  divided(chart: DividedChart, point: Point): boolean;
  /** False while a planet turns around and may have moved either way. */
  direction(planet: Planet): boolean;
  /** No border that Shadbala looks at lies between the possible degrees. */
  strength(planet: Planet): boolean;
  /** All signs and the ascendant: what Ashtakavarga is made of. */
  readonly points: boolean;
  /** Days by which the periods may begin earlier or later. Null when even their order may differ. */
  readonly periodShift: { readonly earlier: number; readonly later: number } | null;
  /** The same days, also when the Moon stands on a border. For exact times only. */
  readonly reachOfPeriods: { readonly earlier: number; readonly later: number };
  readonly subPeriods: boolean;
}

export const nakshatraIndex = (degree: number) => Math.floor(degree / NAKSHATRA_DEGREES) % 27;
export const quarterIndex = (degree: number) => Math.floor(degree / PADA_DEGREES) % 108;

/** Shadbala uses seven divisions of a sign. This number grows at each of their borders. */
function strengthPart(degree: number): number {
  const equal = [30 / 2, 30 / 3, 30 / 7, 30 / 9, 30 / 12];
  // The unequal parts of D30, for odd and for even signs.
  const unequal = [5, 10, 12, 18, 20, 25].filter((border) => degree % 30 >= border).length;
  return (
    equal.reduce((sum, part) => sum + Math.floor(degree / part), 0) +
    Math.floor(degree / 30) * 6 +
    unequal
  );
}

export function windowOf(birth: PlacedMoment, marginMinutes: number): BirthWindow {
  const margin = Math.max(marginMinutes, EXACT_MARGIN);
  const utc = birthMs(birth);
  const skies = [-margin, 0, margin].map((minutes) => skyAt(utc + minutes * 60_000));
  const [before, sky, after] = skies as [Sky, Sky, Sky];
  const degrees = Object.fromEntries(
    PLANETS.map((planet) => [planet, skies.map((s) => s[planet].degree)]),
  ) as Record<Point, number[]>;
  // The ascendant crosses a whole sign in two hours, so its ends alone would say too little.
  degrees.Ascendant = [];
  for (let minutes = -margin; minutes <= margin; minutes += 1) {
    degrees.Ascendant.push(...risingDegrees(birth, minutes));
  }
  const resultsOf = (point: Point, resultOf: (degree: number) => number) => {
    const results = new Set<number>();
    for (const degree of degrees[point]) {
      for (const by of [-SKY_TOLERANCE, 0, SKY_TOLERANCE]) {
        results.add(resultOf((degree + by + 360) % 360));
      }
    }
    return results;
  };
  const holds = (point: Point, resultOf: (degree: number) => number) =>
    resultsOf(point, resultOf).size === 1;
  const all = (test: (point: Point) => boolean) =>
    Object.fromEntries([...PLANETS, "Ascendant" as const].map((p) => [p, test(p)])) as Record<
      Point,
      boolean
    >;
  const sign = all((point) => holds(point, signIndex));
  const moonStays = holds("Moon", nakshatraIndex);
  const [, years] = DASHA_YEARS[nakshatraIndex(sky.Moon.degree) % 9]!;
  const shiftDays = (other: Sky, minutes: number) =>
    minutes / 1440 -
    (wayTo(sky.Moon.degree, other.Moon.degree) / NAKSHATRA_DEGREES) * years * 365.25;
  // Born later, the Moon had gone further, so more of the first period was over.
  const reachOfPeriods = {
    earlier: -shiftDays(after, margin),
    later: shiftDays(before, -margin),
  };
  const periodShift = moonStays ? reachOfPeriods : null;
  return {
    marginMinutes: margin,
    sky,
    holds,
    resultsOf,
    reach(point) {
      const given = point === "Ascendant" ? ascendantDegree(birth) : sky[point].degree;
      return Math.max(...degrees[point].map((degree) => Math.abs(wayTo(given, degree))));
    },
    sign,
    nakshatra: all((point) => holds(point, quarterIndex)),
    divided: (chart, point) => holds(point, (degree) => dividedSign(chart, degree)),
    direction(planet) {
      const speeds = skies.map((s) => s[planet].speed);
      return speeds.every((s) => s >= STANDING) || speeds.every((s) => s <= -STANDING);
    },
    strength: (planet) => holds(planet, strengthPart),
    points: [...VISIBLE_PLANETS, "Ascendant" as const].every((point) => sign[point]),
    periodShift,
    reachOfPeriods,
    subPeriods:
      periodShift !== null &&
      Math.max(periodShift.earlier, periodShift.later) <= MAX_SUB_PERIOD_SHIFT_DAYS,
  };
}

export const DIVIDED_CHARTS = Object.keys(DIVISIONS) as readonly DividedChart[];
