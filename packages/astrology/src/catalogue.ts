/**
 * The only operations that exist for us. One that is not in this list cannot be called, and no
 * setting can add one. The list with sources is docs/phase-07/coverage.md.
 */
import {
  checkAstroDetails,
  checkBhavabala,
  checkBirthDetails,
  checkChart,
  checkMajorPeriods,
  checkOffset,
  checkPlaces,
  checkPlanets,
  checkSarvashtak,
  checkShadbala,
  checkSubPeriods,
} from "./answers.ts";
import { AstrologyError } from "./errors.ts";
import { birthBody, type InputKind, type OperationInput } from "./input.ts";
import type { AnswerReader } from "./reading.ts";

export const PROVIDER_KEY = "astrologyapi";
export const CURRENCY = "INR";
/** Millionths of a rupee, as everywhere in the database. */
export const MICROS_PER_RUPEE = 1_000_000;
/** The day their documentation and price list were read. They publish no version. */
export const DOCUMENTED_ON = "2026-12-24";

/**
 * documented: read about, never tried. simulated: our code and checks were tested with made-up
 * answers. live: a real answer passed the checks. Only a person who ran the live test raises it.
 */
export type Verification = "documented" | "simulated" | "live";
export type CallMode = "simulated" | "live";

export interface OperationDefinition {
  readonly path: string;
  readonly input: InputKind;
  /** What we keep from the answer. */
  readonly output: string;
  readonly costMicros: number;
  readonly needs: readonly string[];
  readonly needsBirthTime: boolean;
  /** "always" is about astronomy. The saved answer still ends with the customer's details. */
  readonly validFor: "always" | "order";
  readonly languages: "english" | "eight";
  readonly verification: Verification;
  /** Raised with every change of the check, so an answer saved under an older one is not reused. */
  readonly checkVersion: number;
  readonly check: (raw: unknown, reader: AnswerReader, input: OperationInput) => unknown;
}

const birth = {
  input: "birth",
  costMicros: 100_000,
  needs: [],
  needsBirthTime: true,
  validFor: "always",
  languages: "eight",
  // The approved live test of 25 December 2026. See docs/phase-07/verification.md.
  verification: "live",
  checkVersion: 1,
} as const;
const english = { ...birth, languages: "english" } as const;
const chart = (name: "D2" | "D4" | "D9" | "D10") =>
  ({
    ...english,
    path: `horo_chart/${name}`,
    output: "Twelve signs with their planets",
    check: checkChart,
  }) as const;

export const OPERATIONS = {
  geo_details: {
    ...birth,
    path: "geo_details",
    input: "place",
    output: "Towns with coordinates, zone and country",
    costMicros: 60_000,
    needs: [],
    needsBirthTime: false,
    validFor: "order",
    languages: "english",
    check: checkPlaces,
  },
  timezone_with_dst: {
    ...birth,
    path: "timezone_with_dst",
    input: "offset",
    output: "Hours ahead of UTC on that day",
    needs: ["geo_details"],
    needsBirthTime: false,
    validFor: "order",
    languages: "english",
    check: checkOffset,
  },
  birth_details: {
    ...birth,
    path: "birth_details",
    output: "Ayanamsha, sunrise and sunset",
    check: checkBirthDetails,
  },
  astro_details: {
    ...birth,
    path: "astro_details",
    output: "Ascendant, Moon sign, Nakshatra, Tithi and others",
    check: checkAstroDetails,
  },
  planets: {
    ...birth,
    path: "planets",
    output: "Nine planets and the ascendant",
    checkVersion: 2,
    check: checkPlanets,
  },
  horo_chart_d2: chart("D2"),
  horo_chart_d4: chart("D4"),
  horo_chart_d9: chart("D9"),
  horo_chart_d10: chart("D10"),
  shadbala: {
    ...english,
    path: "shadbala",
    output: "Strength of seven planets",
    checkVersion: 2,
    check: checkShadbala,
  },
  bhavabala: {
    ...english,
    path: "bhavabala",
    output: "Strength of twelve houses",
    check: checkBhavabala,
  },
  sarvashtak: {
    ...birth,
    path: "sarvashtak",
    output: "Points of twelve signs",
    checkVersion: 2,
    check: checkSarvashtak,
  },
  major_vdasha: {
    ...birth,
    path: "major_vdasha",
    output: "Nine main periods",
    check: checkMajorPeriods,
  },
  sub_vdasha: {
    ...birth,
    path: "sub_vdasha/:md",
    input: "period",
    output: "Nine sub-periods of one main period",
    needs: ["major_vdasha"],
    check: checkSubPeriods,
  },
} as const satisfies Record<string, OperationDefinition>;

export type OperationKey = keyof typeof OPERATIONS;
export type AnswerOf<K extends OperationKey> = ReturnType<(typeof OPERATIONS)[K]["check"]>;

export const OPERATION_KEYS = Object.keys(OPERATIONS) as readonly OperationKey[];

export function getOperation(key: string): OperationDefinition {
  if (!Object.hasOwn(OPERATIONS, key)) throw new AstrologyError("operation_disabled", "unknown");
  return OPERATIONS[key as OperationKey];
}

/** Which version of the documentation and of our check an answer belongs to. */
export const sourceVersion = (key: OperationKey) =>
  `v1/${DOCUMENTED_ON}/c${OPERATIONS[key].checkVersion}`;

export interface ProviderRequest {
  /** Below `/v1/`. Holds a planet name at most. */
  readonly path: string;
  readonly body: Readonly<Record<string, string | number>>;
}

/** Exactly the documented fields, and nothing else. */
export function buildRequest(key: OperationKey, input: OperationInput): ProviderRequest {
  const operation = getOperation(key);
  if (operation.input !== input.kind) throw new AstrologyError("input_invalid", "kind");
  switch (input.kind) {
    case "birth":
      return { path: operation.path, body: birthBody(input.birth) };
    case "period":
      return {
        path: operation.path.replace(":md", input.period.planet.toLowerCase()),
        body: birthBody(input.birth),
      };
    case "place":
      return { path: operation.path, body: { place: input.place, maxRows: input.rows } };
    case "offset": {
      const [year, month, day] = input.date.split("-");
      return {
        path: operation.path,
        body: {
          latitude: input.latitude,
          longitude: input.longitude,
          date: `${month}-${day}-${year}`,
        },
      };
    }
  }
}
