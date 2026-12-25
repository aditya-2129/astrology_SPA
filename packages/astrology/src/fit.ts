/**
 * Do the answers belong together? Each one is checked alone in `answers.ts`, and a perfect answer
 * about somebody else passes there. Here it is compared with the birth and the earlier answers.
 *
 * What stays possible: of the strengths only the sums, the exaltation part and the fixed part can be
 * compared, and somebody born in the same minute at almost the same place has the same chart.
 */
import {
  chartsAgree,
  momentMs,
  type AstroFacts,
  type DivisionalChart,
  type HouseStrength,
  type PlanetStrength,
  type PlanetPosition,
  type Positions,
  type SignPoints,
} from "./answers.ts";
import { birthMs } from "@arthaveda/core";
import type { OperationKey } from "./catalogue.ts";
import { dateText, type BirthInput, type DashaPeriod } from "./input.ts";
import { must, mustAgree } from "./reading.ts";
import {
  DAY_MS,
  ashtakavargaOf,
  dividedSign,
  exaltationStrength,
  isDivided,
  naturalStrength,
  periodStartMs,
  type DividedChart,
} from "./rules.ts";
import { skyAt } from "./sky.ts";
import { SKY_TOLERANCE } from "./window.ts";
import {
  ASHTAKVARGA_TOTALS,
  SIGNS,
  VISIBLE_PLANETS,
  ascendantDegree,
  degreesApart,
  nakshatraLordOf,
  type Sign,
} from "./zodiac.ts";

export interface EarlierAnswers {
  readonly birth: BirthInput;
  readonly astro?: AstroFacts | undefined;
  readonly planets?: Positions | undefined;
}

/** On a border, rounding may put a point on either side. */
const BORDER = 0.001;

function chartFits(chart: DivisionalChart, from: Positions, key: DividedChart): boolean {
  const points: readonly (readonly [number, Sign])[] = [
    [from.ascendant.degree, chart.ascendant],
    ...from.planets.map(({ planet, degree }) => {
      const house = chart.signs.find((s) => s.planets.includes(planet))!;
      return [degree, house.sign] as const;
    }),
  ];
  return points.every(([degree, sign]) =>
    [degree, degree - BORDER, degree + BORDER].some(
      (near) => SIGNS[dividedSign(key, (near + 360) % 360)] === sign,
    ),
  );
}

function periodsFit(periods: readonly DashaPeriod[], moon: PlanetPosition, birth: BirthInput) {
  const first = periods[0]!;
  must(first.planet === moon.nakshatraLord, "period_moon");
  // On a border, rounding may have put the Moon on the other side. `answers.ts` allows the same.
  const degree =
    [moon.degree, moon.degree + 1e-6, moon.degree - 1e-6]
      .map((near) => (near + 360) % 360)
      .find((near) => nakshatraLordOf(near) === first.planet) ?? moon.degree;
  const born =
    Date.parse(`${dateText(birth.year, birth.month, birth.day)}T00:00:00.000Z`) +
    (birth.hour * 60 + birth.minute) * 60_000;
  const start = periodStartMs(born, degree, first.planet);
  mustAgree(momentMs(first.start) / DAY_MS, start / DAY_MS, 5, "period_moon");
}

/** Degrees a day. */
const STANDING = 0.003;
/** The ascendant moves this far in 24 seconds. */
const RISING_LIMIT = 0.1;

/** The signs of the seven planets and the ascendant, as numbers. */
const giversOf = (from: Positions) =>
  [
    ...VISIBLE_PLANETS.map((planet) => from.planets.find((p) => p.planet === planet)!.sign),
    from.ascendant.sign,
  ].map((sign) => SIGNS.indexOf(sign));

function pointsFit(points: readonly SignPoints[], from: Positions): void {
  const own = ashtakavargaOf(giversOf(from));
  const givers = Object.keys(ASHTAKVARGA_TOTALS) as (keyof typeof ASHTAKVARGA_TOTALS)[];
  must(
    points.every((row, sign) => givers.every((g) => row.points[g] === own[g][sign])),
    "points_differ",
  );
}

function strengthsFit(strengths: readonly PlanetStrength[], from: Positions): void {
  for (const { planet, exaltation, parts } of strengths) {
    const { degree } = from.planets.find((p) => p.planet === planet)!;
    mustAgree(exaltation, exaltationStrength(planet, degree), 0.01, "strength_differs");
    // They print two decimals.
    mustAgree(parts.naisargika, naturalStrength(planet), 0.02, "strength_differs");
  }
}

/** Throws `answer_invalid` when a checked answer does not fit. What is missing is not compared. */
export function mustFit(key: OperationKey, value: unknown, earlier: EarlierAnswers): void {
  const { birth, astro, planets } = earlier;
  if (key === "planets") {
    const positions = value as Positions;
    // We can work all of these out ourselves. They tie the whole chart to the moment and place.
    const sky = skyAt(birthMs(birth));
    for (const { planet, degree, retrograde } of positions.planets) {
      const own = sky[planet];
      must(degreesApart(degree, own.degree) <= SKY_TOLERANCE, "planet_differs");
      // While it turns around, a planet stands almost still.
      must(Math.abs(own.speed) < STANDING || retrograde === own.speed < 0, "direction_differs");
    }
    // Far north and south, two usual ways to measure latitude give different answers.
    if (Math.abs(birth.latitude) < 60) {
      const rising = ascendantDegree(birth);
      must(degreesApart(positions.ascendant.degree, rising) <= RISING_LIMIT, "ascendant_differs");
    }
    if (astro) chartsAgree(astro, positions);
    return;
  }
  if (!planets) return;
  if (isDivided(key)) {
    must(chartFits(value as DivisionalChart, planets, key), "chart_differs");
  } else if (key === "sarvashtak") {
    pointsFit(value as readonly SignPoints[], planets);
  } else if (key === "shadbala") {
    strengthsFit(value as readonly PlanetStrength[], planets);
  } else if (key === "bhavabala") {
    // Whole signs: their sample has every house in the middle of its sign.
    const [first] = value as readonly HouseStrength[];
    must(first!.sign === planets.ascendant.sign, "houses_differ");
  } else if (key === "major_vdasha") {
    const moon = planets.planets.find((p) => p.planet === "Moon")!;
    periodsFit(value as readonly DashaPeriod[], moon, birth);
  }
}
