/**
 * Which sign was rising in the east. Small enough for the website, which tells a customer with a
 * rough birth time before the order whether a report is possible.
 */
export interface BirthMoment {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  /** Hours ahead of UTC. */
  readonly timezone: number;
}
export type PlacedMoment = BirthMoment & {
  readonly latitude: number;
  readonly longitude: number;
};

const RADIANS = Math.PI / 180;

export const birthMs = (birth: BirthMoment) =>
  Date.UTC(birth.year, birth.month - 1, birth.day, birth.hour, birth.minute) -
  birth.timezone * 3_600_000;

/** Days since noon UTC on 1 January 2000. */
export const daysSince2000 = (utcMs: number) => (utcMs - Date.UTC(2000, 0, 1, 12)) / 86_400_000;

/** The Lahiri value for a year, good to about a hundredth of a degree. */
export const expectedAyanamsha = (year: number, month: number) =>
  23.8571 + (year + (month - 0.5) / 12 - 2000) * 0.01397;

/**
 * What rises in the east at that moment and place, in the Lahiri zodiac. It moves a degree in
 * about four minutes.
 */
export function ascendantDegree(birth: PlacedMoment, minutesLater = 0): number {
  const days = daysSince2000(birthMs(birth) + minutesLater * 60_000);
  const turned = (280.46062 + 360.98564737 * days + birth.longitude) * RADIANS;
  const tilt = (23.4393 - 3.563e-7 * days) * RADIANS;
  const height = Math.tan(birth.latitude * RADIANS) * Math.sin(tilt);
  const rising = Math.atan2(Math.cos(turned), -(Math.sin(turned) * Math.cos(tilt) + height));
  const sidereal = rising / RADIANS - expectedAyanamsha(birth.year, birth.month);
  return ((sidereal % 360) + 360) % 360;
}

/** From here on, the two usual ways to measure latitude give noticeably different answers. */
const FAR_NORTH_OR_SOUTH = 60;
/** What the flattening of the Earth does to the slope of a latitude. */
const FLATTENED = 0.99330562;

/**
 * Everything that may have been rising at that minute: one degree, or far north and south one for
 * each way to measure latitude. We cannot know which of them AstrologyAPI uses there.
 */
export function risingDegrees(birth: PlacedMoment, minutesLater = 0): readonly number[] {
  const usual = ascendantDegree(birth, minutesLater);
  if (Math.abs(birth.latitude) < FAR_NORTH_OR_SOUTH) return [usual];
  const latitude = Math.atan(FLATTENED * Math.tan(birth.latitude * RADIANS)) / RADIANS;
  return [usual, ascendantDegree({ ...birth, latitude }, minutesLater)];
}

/** Closer to a border than this, our formula cannot say on which side a point is. */
export const RISING_TOLERANCE = 0.05;

/** The signs, 0 to 11, that may have been rising while the true time could have been. */
export function possibleRisingSigns(birth: PlacedMoment, marginMinutes: number): readonly number[] {
  const signs = new Set<number>();
  for (let minute = -marginMinutes; minute <= marginMinutes; minute += 1) {
    for (const degree of risingDegrees(birth, minute)) {
      for (const near of [degree - RISING_TOLERANCE, degree + RISING_TOLERANCE]) {
        signs.add(Math.floor(((near + 360) % 360) / 30));
      }
    }
  }
  return [...signs];
}
