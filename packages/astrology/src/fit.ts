/**
 * Do the answers belong together? Each one is checked alone in `answers.ts`, and a perfect answer
 * about somebody else passes there. Here it is compared with the birth and the earlier answers.
 *
 * What stays possible: `shadbala` and `sarvashtak` repeat nothing that could be compared, and
 * somebody born at almost the same moment, where the same sign was rising, has the same chart.
 */
import {
  chartsAgree,
  momentMs,
  type AstroFacts,
  type DivisionalChart,
  type HouseStrength,
  type PlanetPosition,
  type Positions,
} from "./answers.ts";
import type { OperationKey } from "./catalogue.ts";
import { dateText, type BirthInput, type DashaPeriod } from "./input.ts";
import { must, mustAgree } from "./reading.ts";
import {
  DASHA_YEARS,
  DASHA_YEAR_DAYS,
  NAKSHATRA_DEGREES,
  SIGNS,
  ascendantDegree,
  degreesApart,
  nakshatraLordOf,
  sunDegree,
  type Sign,
} from "./zodiac.ts";

export interface EarlierAnswers {
  readonly birth: BirthInput;
  readonly astro?: AstroFacts | undefined;
  readonly planets?: Positions | undefined;
}

type Division = (sign: number, part: number) => number;
/** Counts on through the zodiac without a break. For the ninth part it is the only rule. */
const onwards =
  (parts: number): Division =>
  (sign, part) =>
    sign * parts + part;
/** Aries is 0 and counts as an odd sign. */
const isOdd = (sign: number) => sign % 2 === 0;
const LEO = 4;
const CANCER = 3;

/**
 * Schools divide a sign differently, and their documentation does not say which rule they use.
 * One known rule must explain all ten points. The live test shows which one it is.
 */
const DIVISIONS: Partial<Record<OperationKey, readonly [number, readonly Division[]]>> = {
  horo_chart_d2: [2, [(sign, part) => (isOdd(sign) === (part === 0) ? LEO : CANCER), onwards(2)]],
  horo_chart_d4: [4, [(sign, part) => sign + part * 3, onwards(4)]],
  horo_chart_d9: [9, [onwards(9)]],
  horo_chart_d10: [10, [(sign, part) => sign + part + (isOdd(sign) ? 0 : 8), onwards(10)]],
};
/** On a border, rounding may put a point on either side. */
const BORDER = 0.001;
const DAY_MS = 24 * 60 * 60 * 1000;

function chartFits(chart: DivisionalChart, from: Positions, key: OperationKey): boolean {
  const [parts, rules] = DIVISIONS[key]!;
  const points: readonly (readonly [number, Sign])[] = [
    [from.ascendant.degree, chart.ascendant],
    ...from.planets.map(({ planet, degree }) => {
      const house = chart.signs.find((s) => s.planets.includes(planet))!;
      return [degree, house.sign] as const;
    }),
  ];
  return rules.some((rule) =>
    points.every(([degree, sign]) =>
      [degree, degree - BORDER, degree + BORDER].some((near) => {
        const at = (near + 360) % 360;
        const whole = Math.floor(at / 30);
        return SIGNS[rule(whole, Math.floor(((at - whole * 30) * parts) / 30)) % 12] === sign;
      }),
    ),
  );
}

function periodsFit(periods: readonly DashaPeriod[], moon: PlanetPosition, birth: BirthInput) {
  const first = periods[0]!;
  must(first.planet === moon.nakshatraLord, "period_moon");
  const years = DASHA_YEARS.find(([planet]) => planet === first.planet)![1];
  // On a border, rounding may have put the Moon on the other side. `answers.ts` allows the same.
  const degree =
    [moon.degree, moon.degree + 1e-6, moon.degree - 1e-6]
      .map((near) => (near + 360) % 360)
      .find((near) => nakshatraLordOf(near) === first.planet) ?? moon.degree;
  const passed = (degree % NAKSHATRA_DEGREES) / NAKSHATRA_DEGREES;
  const born =
    Date.parse(`${dateText(birth.year, birth.month, birth.day)}T00:00:00.000Z`) +
    (birth.hour * 60 + birth.minute) * 60_000;
  const start = born - passed * years * DASHA_YEAR_DAYS * DAY_MS;
  mustAgree(momentMs(first.start) / DAY_MS, start / DAY_MS, 5, "period_moon");
}

/** Throws `answer_invalid` when a checked answer does not fit. What is missing is not compared. */
export function mustFit(key: OperationKey, value: unknown, earlier: EarlierAnswers): void {
  const { birth, astro, planets } = earlier;
  if (key === "planets") {
    const positions = value as Positions;
    const sun = positions.planets.find((p) => p.planet === "Sun")!;
    // We can work out these two ourselves. They tie the whole chart to the date, time and place.
    must(degreesApart(sun.degree, sunDegree(birth)) <= 0.1, "sun_differs");
    // Near the poles, where the zodiac can lie along the horizon, there is no clear answer.
    if (Math.abs(birth.latitude) < 66) {
      const rising = ascendantDegree(birth);
      must(degreesApart(positions.ascendant.degree, rising) <= 1, "ascendant_differs");
    }
    if (astro) chartsAgree(astro, positions);
    return;
  }
  if (!planets) return;
  if (DIVISIONS[key]) {
    must(chartFits(value as DivisionalChart, planets, key), "chart_differs");
  } else if (key === "bhavabala") {
    // Whole signs: their sample has every house in the middle of its sign.
    const [first] = value as readonly HouseStrength[];
    must(first!.sign === planets.ascendant.sign, "houses_differ");
  } else if (key === "major_vdasha") {
    const moon = planets.planets.find((p) => p.planet === "Moon")!;
    periodsFit(value as readonly DashaPeriod[], moon, birth);
  }
}
