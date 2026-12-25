/**
 * Our own view of the sky, as a second opinion on every paid answer and to judge a rough birth
 * time. It never replaces a missing answer. Uses astronomy-engine (MIT licence), which its author
 * tested to one arcminute. How close it comes is in docs/phase-08/verification.md.
 */
import {
  AstroTime,
  Body,
  GeoVector,
  RotateVector,
  Rotation_EQJ_ECT,
  SphereFromVector,
  e_tilt,
} from "astronomy-engine";
import type { Planet } from "./zodiac.ts";

export interface Place {
  /** Degrees in the Lahiri zodiac. */
  readonly degree: number;
  /** Degrees a day. Below zero while a planet moves backwards. */
  readonly speed: number;
}
export type Sky = Readonly<Record<Planet, Place>>;

const BODIES = {
  Sun: Body.Sun,
  Moon: Body.Moon,
  Mars: Body.Mars,
  Mercury: Body.Mercury,
  Jupiter: Body.Jupiter,
  Venus: Body.Venus,
  Saturn: Body.Saturn,
} as const;

/** Degrees a day. Slower than this, nobody can say in which direction a planet moves. */
export const STANDING = 0.003;
const HOUR_IN_DAYS = 1 / 24;
const turn = (degree: number) => ((degree % 360) + 360) % 360;
/** From one point to the other on the shorter way, with its direction. */
export const wayTo = (from: number, to: number) => turn(to - from + 180) - 180;

/** The Lahiri value of that moment, without the small swing of the Earth's axis. */
export function ayanamshaAt(time: AstroTime): number {
  const centuries = time.tt / 36_525;
  return 23.857092 + (5029.0966 * centuries + 1.11113 * centuries * centuries) / 3600;
}

export const ayanamshaOf = (utcMs: number) => ayanamshaAt(new AstroTime(new Date(utcMs)));

/** Seen from the Earth's centre, counted from the mean equinox of the day. */
function longitude(body: Body, time: AstroTime): number {
  const seen = RotateVector(Rotation_EQJ_ECT(time), GeoVector(body, time, true));
  return SphereFromVector(seen).lon - e_tilt(time).dpsi / 3600;
}

/** The mean north node of the Moon, not the true one. AstrologyAPI uses the same. */
function meanNode(time: AstroTime): number {
  const centuries = time.tt / 36_525;
  return 125.04455501 - 1934.13626197 * centuries + 0.0020762 * centuries * centuries;
}

export function skyAt(utcMs: number): Sky {
  const time = new AstroTime(new Date(utcMs));
  const later = time.AddDays(HOUR_IN_DAYS);
  const placeOf = (where: (at: AstroTime) => number): Place => {
    const degree = turn(where(time) - ayanamshaAt(time));
    return { degree, speed: wayTo(degree, turn(where(later) - ayanamshaAt(later))) * 24 };
  };
  const rahu = placeOf(meanNode);
  return {
    ...(Object.fromEntries(
      Object.entries(BODIES).map(([planet, body]) => [
        planet,
        placeOf((at) => longitude(body, at)),
      ]),
    ) as Record<keyof typeof BODIES, Place>),
    Rahu: rahu,
    Ketu: { degree: turn(rahu.degree + 180), speed: rahu.speed },
  };
}
