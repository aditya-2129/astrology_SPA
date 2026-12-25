/** Rules of Parashara that need nothing but positions, so we can work their results out again. */
import {
  ASHTAKVARGA_TOTALS,
  DASHA_YEARS,
  DASHA_YEAR_DAYS,
  NAKSHATRA_DEGREES,
  degreesApart,
  nakshatraLordOf,
  type Planet,
} from "./zodiac.ts";

type Division = (sign: number, part: number) => number;
/** Aries is 0 and counts as an odd sign. */
const isOdd = (sign: number) => sign % 2 === 0;
const LEO = 4;
const CANCER = 3;

/** In the live test these explained all ten points of each chart. */
export const DIVISIONS = {
  horo_chart_d2: [2, (sign, part) => (isOdd(sign) === (part === 0) ? LEO : CANCER)],
  horo_chart_d4: [4, (sign, part) => sign + part * 3],
  // Counts on through the zodiac without a break.
  horo_chart_d9: [9, (sign, part) => sign * 9 + part],
  horo_chart_d10: [10, (sign, part) => sign + part + (isOdd(sign) ? 0 : 8)],
} as const satisfies Record<string, readonly [number, Division]>;
export type DividedChart = keyof typeof DIVISIONS;
export const isDivided = (key: string): key is DividedChart => Object.hasOwn(DIVISIONS, key);

/** The sign a degree falls into in a divided chart. Aries is 0. */
export function dividedSign(key: DividedChart, degree: number): number {
  const [parts, rule] = DIVISIONS[key];
  const whole = Math.floor(degree / 30);
  return rule(whole, Math.floor(((degree - whole * 30) * parts) / 30)) % 12;
}

/**
 * Ashtakavarga: the houses, counted from each giver, in which it gives a point. Givers in the
 * order Sun to Saturn, then the ascendant.
 */
const POINT_HOUSES: Readonly<Record<keyof typeof ASHTAKVARGA_TOTALS, readonly string[]>> = {
  sun: [
    "1 2 4 7 8 9 10 11",
    "3 6 10 11",
    "1 2 4 7 8 9 10 11",
    "3 5 6 9 10 11 12",
    "5 6 9 11",
    "6 7 12",
    "1 2 4 7 8 9 10 11",
    "3 4 6 10 11 12",
  ],
  moon: [
    "3 6 7 8 10 11",
    "1 3 6 7 10 11",
    "2 3 5 6 9 10 11",
    "1 3 4 5 7 8 10 11",
    "1 4 7 8 10 11 12",
    "3 4 5 7 9 10 11",
    "3 5 6 11",
    "3 6 10 11",
  ],
  mars: [
    "3 5 6 10 11",
    "3 6 11",
    "1 2 4 7 8 10 11",
    "3 5 6 11",
    "6 10 11 12",
    "6 8 11 12",
    "1 4 7 8 9 10 11",
    "1 3 6 10 11",
  ],
  mercury: [
    "5 6 9 11 12",
    "2 4 6 8 10 11",
    "1 2 4 7 8 9 10 11",
    "1 3 5 6 9 10 11 12",
    "6 8 11 12",
    "1 2 3 4 5 8 9 11",
    "1 2 4 7 8 9 10 11",
    "1 2 4 6 8 10 11",
  ],
  jupiter: [
    "1 2 3 4 7 8 9 10 11",
    "2 5 7 9 11",
    "1 2 4 7 8 10 11",
    "1 2 4 5 6 9 10 11",
    "1 2 3 4 7 8 10 11",
    "2 5 6 9 10 11",
    "3 5 6 12",
    "1 2 4 5 6 7 9 10 11",
  ],
  venus: [
    "8 11 12",
    "1 2 3 4 5 8 9 11 12",
    "3 5 6 9 11 12",
    "3 5 6 9 11",
    "5 8 9 10 11",
    "1 2 3 4 5 8 9 10 11",
    "3 4 5 8 9 10 11",
    "1 2 3 4 5 8 9 11",
  ],
  saturn: [
    "1 2 4 7 8 10 11",
    "3 6 11",
    "3 5 6 10 11 12",
    "6 8 9 10 11 12",
    "5 6 11 12",
    "6 11 12",
    "3 5 6 11",
    "1 3 4 6 10 11",
  ],
};

export type PointTable = Readonly<Record<keyof typeof ASHTAKVARGA_TOTALS, readonly number[]>>;

/** Points of each planet in the twelve signs from Aries, from the signs of the givers. */
export function ashtakavargaOf(signs: readonly number[]): PointTable {
  if (signs.length !== 8) throw new TypeError("Seven planets and the ascendant");
  const rows = Object.entries(POINT_HOUSES).map(([planet, houses]) => {
    const row = Array<number>(12).fill(0);
    houses.forEach((list, giver) => {
      for (const house of list.split(" ")) row[(signs[giver]! + Number(house) - 1) % 12]! += 1;
    });
    return [planet, row] as const;
  });
  return Object.fromEntries(rows) as unknown as PointTable;
}

/** Where each planet is strongest. The opposite point is its weakest. */
const EXALTED: Partial<Record<Planet, number>> = {
  Sun: 10,
  Moon: 33,
  Mars: 298,
  Mercury: 165,
  Jupiter: 95,
  Venus: 357,
  Saturn: 200,
};
/** The exaltation part of Shadbala, 0 to 60. */
export const exaltationStrength = (planet: Planet, degree: number) =>
  degreesApart(degree, (EXALTED[planet]! + 180) % 360) / 3;

/** Closer to the Sun than this, a planet cannot be seen. The second value is for moving backwards. */
const COMBUST_WITHIN: Readonly<Partial<Record<Planet, readonly [number, number]>>> = {
  Moon: [12, 12],
  Mars: [17, 17],
  Mercury: [14, 12],
  Jupiter: [11, 11],
  Venus: [10, 8],
  Saturn: [15, 15],
};
/**
 * The usual limits, for simulated answers only. AstrologyAPI does not publish its own, so a real
 * answer is taken as it is and never compared with this.
 */
export function isCombust(planet: Planet, degree: number, sun: number, backwards: boolean) {
  const limits = COMBUST_WITHIN[planet];
  return limits !== undefined && degreesApart(degree, sun) < limits[backwards ? 1 : 0];
}

const NATURAL_ORDER: readonly Planet[] = [
  "Saturn",
  "Mars",
  "Mercury",
  "Jupiter",
  "Venus",
  "Moon",
  "Sun",
];
/** The part of Shadbala that is the same for everybody. */
export const naturalStrength = (planet: Planet) => ((NATURAL_ORDER.indexOf(planet) + 1) * 60) / 7;

export const DAY_MS = 24 * 60 * 60 * 1000;

/** How far the first main period had gone at birth, from the place of the Moon. */
export function periodStartMs(
  bornMs: number,
  moonDegree: number,
  lord = nakshatraLordOf(moonDegree),
) {
  const years = DASHA_YEARS.find(([planet]) => planet === lord)![1];
  const passed = (moonDegree % NAKSHATRA_DEGREES) / NAKSHATRA_DEGREES;
  return bornMs - passed * years * DASHA_YEAR_DAYS * DAY_MS;
}

export const signIndex = (degree: number) => Math.floor(degree / 30) % 12;
