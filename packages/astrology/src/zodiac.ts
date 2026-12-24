/** Fixed facts of Vedic astrology that answers are checked against. */

export const SIGNS = [
  "Aries",
  "Taurus",
  "Gemini",
  "Cancer",
  "Leo",
  "Virgo",
  "Libra",
  "Scorpio",
  "Sagittarius",
  "Capricorn",
  "Aquarius",
  "Pisces",
] as const;
export type Sign = (typeof SIGNS)[number];

/** In the order and with the numbers AstrologyAPI uses. */
export const PLANETS = [
  "Sun",
  "Moon",
  "Mars",
  "Mercury",
  "Jupiter",
  "Venus",
  "Saturn",
  "Rahu",
  "Ketu",
] as const;
export type Planet = (typeof PLANETS)[number];

/** The seven planets that have strengths. */
export const VISIBLE_PLANETS = PLANETS.slice(0, 7) as readonly Planet[];

export const SIGN_LORDS: Readonly<Record<Sign, Planet>> = {
  Aries: "Mars",
  Taurus: "Venus",
  Gemini: "Mercury",
  Cancer: "Moon",
  Leo: "Sun",
  Virgo: "Mercury",
  Libra: "Venus",
  Scorpio: "Mars",
  Sagittarius: "Jupiter",
  Capricorn: "Saturn",
  Aquarius: "Saturn",
  Pisces: "Jupiter",
};

/** Main periods in their fixed order, with their length in years. Together 120. */
export const DASHA_YEARS: readonly (readonly [Planet, number])[] = [
  ["Ketu", 7],
  ["Venus", 20],
  ["Sun", 6],
  ["Moon", 10],
  ["Mars", 7],
  ["Rahu", 18],
  ["Jupiter", 16],
  ["Saturn", 19],
  ["Mercury", 17],
];
export const DASHA_TOTAL_YEARS = 120;
export const DASHA_YEAR_DAYS = 365.25;

export const NAKSHATRA_DEGREES = 360 / 27;
export const PADA_DEGREES = NAKSHATRA_DEGREES / 4;

/** Points of each planet over all twelve signs. Together always 337. */
export const ASHTAKVARGA_TOTALS = {
  sun: 48,
  moon: 49,
  mars: 39,
  mercury: 54,
  jupiter: 56,
  venus: 52,
  saturn: 39,
} as const;
export const SARVASHTAK_TOTAL = 337;

export const signOf = (degree: number): Sign => SIGNS[Math.floor(degree / 30) % 12]!;

/** The order of the main periods, starting with the given planet. */
export function dashaOrderFrom(planet: Planet): readonly (readonly [Planet, number])[] {
  const at = DASHA_YEARS.findIndex(([name]) => name === planet);
  return [...DASHA_YEARS.slice(at), ...DASHA_YEARS.slice(0, at)];
}

export const nakshatraLordOf = (degree: number): Planet =>
  DASHA_YEARS[Math.floor(degree / NAKSHATRA_DEGREES) % 9]![0];

export interface BirthMoment {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly timezone: number;
}
/** Days since noon UTC on 1 January 2000. */
const daysAt = (birth: BirthMoment) =>
  (Date.UTC(birth.year, birth.month - 1, birth.day, birth.hour, birth.minute) -
    birth.timezone * 3_600_000 -
    Date.UTC(2000, 0, 1, 12)) /
  86_400_000;
const RADIANS = Math.PI / 180;
const siderealFrom = (tropical: number, birth: BirthMoment) =>
  (((tropical - expectedAyanamsha(birth.year, birth.month)) % 360) + 360) % 360;

/** Where the Sun stands in the Lahiri zodiac, good to a few hundredths of a degree. */
export function sunDegree(birth: BirthMoment): number {
  const days = daysAt(birth);
  const turn = (357.528 + 0.9856003 * days) * RADIANS;
  const mean = 280.46 + 0.9856474 * days;
  return siderealFrom(mean + 1.915 * Math.sin(turn) + 0.02 * Math.sin(2 * turn), birth);
}

/** What rises in the east at that moment and place. It moves a degree in about four minutes. */
export function ascendantDegree(
  birth: BirthMoment & { readonly latitude: number; readonly longitude: number },
): number {
  const turned = (280.46062 + 360.98564737 * daysAt(birth) + birth.longitude) * RADIANS;
  const tilt = 23.439 * RADIANS;
  const height = Math.tan(birth.latitude * RADIANS) * Math.sin(tilt);
  const rising = Math.atan2(Math.cos(turned), -(Math.sin(turned) * Math.cos(tilt) + height));
  return siderealFrom(rising / RADIANS, birth);
}

/** The shorter way around the circle. */
export function degreesApart(a: number, b: number): number {
  const apart = Math.abs(a - b) % 360;
  return Math.min(apart, 360 - apart);
}

/** The Lahiri value for a year, good to about a hundredth of a degree. */
export const expectedAyanamsha = (year: number, month: number) =>
  23.853 + (year + (month - 0.5) / 12 - 2000) * 0.01397;
