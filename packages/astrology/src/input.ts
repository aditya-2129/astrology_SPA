/**
 * What may be sent. Only the listed values leave the server: no name, number, email or order.
 * A missing birth time is refused. It is never replaced by noon or midnight.
 */
import { checkBirthDate, cleanPlace } from "@arthaveda/core";
import { AstrologyError } from "./errors.ts";
import { PLANETS, type Planet } from "./zodiac.ts";

export interface BirthInput {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  /** Rounded to two decimals, about one kilometre. */
  readonly latitude: number;
  readonly longitude: number;
  /** Hours ahead of UTC at that place on that day. */
  readonly timezone: number;
}

export type OperationInput =
  | { readonly kind: "birth"; readonly birth: BirthInput }
  | {
      readonly kind: "period";
      readonly birth: BirthInput;
      /** A main period from a checked `major_vdasha` answer. The sub-periods must fill it. */
      readonly period: DashaPeriod;
    }
  | { readonly kind: "place"; readonly place: string; readonly rows: number }
  | {
      readonly kind: "offset";
      readonly latitude: number;
      readonly longitude: number;
      /** `yyyy-mm-dd` */
      readonly date: string;
    };
export type InputKind = OperationInput["kind"];

export interface DashaPeriod {
  readonly planet: Planet;
  /** Local time at the birthplace, `yyyy-mm-ddThh:mm`. */
  readonly start: string;
  readonly end: string;
}

const refuse = (detail: string) => new AstrologyError("input_invalid", detail);

function whole(value: unknown, min: number, max: number, detail: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw refuse(detail);
  }
  return value;
}

function decimal(value: unknown, limit: number, places: number, detail: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > limit) {
    throw refuse(detail);
  }
  const factor = 10 ** places;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export const cleanLatitude = (value: unknown) => decimal(value, 90, 2, "latitude");
export const cleanLongitude = (value: unknown) => decimal(value, 180, 2, "longitude");

const BIRTH_KEYS = [
  "year",
  "month",
  "day",
  "hour",
  "minute",
  "latitude",
  "longitude",
  "timezone",
] as const;

/** Refuses anything incomplete, impossible or additional. */
export function parseBirthInput(value: unknown, nowMs: number): BirthInput {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw refuse("missing");
  const input = value as Record<string, unknown>;
  if (input.hour === undefined || input.hour === null) throw refuse("time_missing");
  if (input.minute === undefined || input.minute === null) throw refuse("time_missing");
  if (Object.keys(input).some((key) => !(BIRTH_KEYS as readonly string[]).includes(key))) {
    throw refuse("unknown_field");
  }
  const year = whole(input.year, 1900, 2200, "date");
  const month = whole(input.month, 1, 12, "date");
  const day = whole(input.day, 1, 31, "date");
  if (checkBirthDate(dateText(year, month, day), nowMs) === "date_invalid") throw refuse("date");
  return {
    year,
    month,
    day,
    hour: whole(input.hour, 0, 23, "time"),
    minute: whole(input.minute, 0, 59, "time"),
    latitude: cleanLatitude(input.latitude),
    longitude: cleanLongitude(input.longitude),
    // Old local times were not whole or half hours, such as 5:53 in Calcutta.
    timezone: decimal(input.timezone, 14, 4, "timezone"),
  };
}

export const dateText = (year: number, month: number, day: number) =>
  `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** The body for the eight birth values, with their field names. */
export const birthBody = (birth: BirthInput) => ({
  day: birth.day,
  month: birth.month,
  year: birth.year,
  hour: birth.hour,
  min: birth.minute,
  lat: birth.latitude,
  lon: birth.longitude,
  tzone: birth.timezone,
});

/** A PIN code with no other number beside it, so that no part of a phone number looks like one. */
const PIN_CODE = /(?<!\d[\s,-]{0,3})\b\d{3} ?\d{3}\b(?![\s,-]{0,3}\d)/g;
/** The length is checked first. A PIN code is common after a town, and the search needs none. */
function searchablePlace(input: unknown): string | null {
  const place = cleanPlace(input);
  if (place === null || place.search(PIN_CODE) < 0) return place;
  return cleanPlace(
    place
      .replace(PIN_CODE, "")
      .replace(/ +(?=[ ,])/g, "")
      .replace(/,(?=,)|[ ,-]+$/g, ""),
  );
}

/** Checked again right before a request is built, whoever made the input. */
export function normaliseInput(input: OperationInput, nowMs: number): OperationInput {
  switch (input.kind) {
    case "birth":
      return { kind: "birth", birth: parseBirthInput(input.birth, nowMs) };
    case "period": {
      const { planet, start, end } = input.period ?? {};
      const isReal = (text: string) =>
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text) &&
        !Number.isNaN(Date.parse(`${text}:00.000Z`)) &&
        new Date(`${text}:00.000Z`).toISOString().startsWith(text);
      // The same format, so the texts are in the order of time.
      if (!PLANETS.includes(planet) || !isReal(start) || !isReal(end) || start >= end) {
        throw refuse("period");
      }
      return {
        kind: "period",
        birth: parseBirthInput(input.birth, nowMs),
        period: { planet, start, end },
      };
    }
    case "place": {
      const place = searchablePlace(input.place);
      // Someone typing a number or an e-mail address into the wrong field must not send it on.
      if (place === null || /[@<>]|\p{N}[\p{N} -]{3,}\p{N}/u.test(place)) throw refuse("place");
      return { kind: "place", place, rows: whole(input.rows, 1, 10, "place") };
    }
    case "offset":
      if (checkBirthDate(input.date, nowMs) === "date_invalid") throw refuse("date");
      return {
        kind: "offset",
        latitude: cleanLatitude(input.latitude),
        longitude: cleanLongitude(input.longitude),
        date: input.date,
      };
  }
}
