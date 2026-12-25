/** The two sealed parts of a birth profile, in one checked form for the website and the engine. */
import { AppError } from "../errors.ts";
import { isPlainObject } from "../config/validate.ts";
import { cleanName, isBirthTime, type TimePrecision } from "./birth.ts";
import { possibleRisingSigns, type PlacedMoment } from "./rising.ts";
import {
  CLOCK_DATA_VERSION,
  isKnownZone,
  settleOffset,
  type ClockChoice,
  type OffsetDoubt,
} from "./clock.ts";

/** "Within so many minutes." Less sure than an hour counts as not known. */
export const TIME_MARGINS = [5, 15, 30, 60] as const;
export type TimeMargin = (typeof TIME_MARGINS)[number];
export const isTimeMargin = (value: unknown): value is TimeMargin =>
  TIME_MARGINS.includes(value as TimeMargin);

export interface BirthSubject {
  readonly name: string;
  /** Local, exactly as given. */
  readonly birthDate: string;
  readonly birthTime: string | null;
  /** Only for a rough time. */
  readonly marginMinutes: TimeMargin | null;
}

/** A town from our list. */
export interface BirthTown {
  readonly townId: string;
  readonly name: string;
  readonly district: string;
  readonly state: string;
  readonly country: string;
  readonly near: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly zone: string;
  readonly townsVersion: string;
}

/**
 * sure: worked out without doubt. unsure: a person has to look. confirmed: a person chose it.
 * none: there is no birth time.
 */
export type OffsetStatus = "sure" | "unsure" | "confirmed" | "none";

export interface BirthPlace extends BirthTown {
  /** 2: a chosen town. Before, this was free text. */
  readonly form: 2;
  readonly clock: ClockChoice | null;
  readonly offsetSeconds: number | null;
  readonly offsetStatus: OffsetStatus;
  readonly doubt: OffsetDoubt | null;
  readonly clockVersion: string;
}

export interface BirthMomentInput {
  readonly birthDate: string;
  readonly birthTime: string | null;
  readonly marginMinutes: number | null;
  readonly clock?: ClockChoice | null;
}

/** The place with its offset, or why there is none yet. */
export function placeAt(
  town: BirthTown,
  { birthDate, birthTime, marginMinutes, clock }: BirthMomentInput,
):
  | { readonly kind: "found"; readonly place: BirthPlace }
  | { readonly kind: "twice" }
  | { readonly kind: "never" } {
  const base = { ...town, form: 2, clockVersion: CLOCK_DATA_VERSION } as const;
  if (birthTime === null) {
    const none = { clock: null, offsetSeconds: null, offsetStatus: "none", doubt: null } as const;
    return { kind: "found", place: { ...base, ...none } };
  }
  const result = settleOffset({
    zone: town.zone,
    country: town.country,
    townId: town.townId,
    state: town.state,
    latitude: town.latitude,
    longitude: town.longitude,
    date: birthDate,
    time: birthTime,
    marginMinutes: marginMinutes ?? 0,
    ...(clock ? { clock } : {}),
  });
  if (result.kind !== "found") return result;
  const { offsetSeconds, doubt } = result;
  const offsetStatus = doubt ? "unsure" : "sure";
  return {
    kind: "found",
    place: { ...base, clock: clock ?? null, offsetSeconds, offsetStatus, doubt },
  };
}

const rounded = (value: number, places: number) => {
  const factor = 10 ** places;
  const result = Math.round(value * factor) / factor;
  return Object.is(result, -0) ? 0 : result;
};

/** The numbers everything is calculated with, the same on the website and in the engine. */
export function placedMoment(
  { birthDate, birthTime }: { readonly birthDate: string; readonly birthTime: string },
  place: { readonly latitude: number; readonly longitude: number; readonly offsetSeconds: number },
): PlacedMoment {
  const [year, month, day] = birthDate.split("-").map(Number) as [number, number, number];
  const [hour, minute] = birthTime.split(":").map(Number) as [number, number];
  return {
    ...{ year, month, day, hour, minute },
    // About one kilometre.
    latitude: rounded(place.latitude, 2),
    longitude: rounded(place.longitude, 2),
    timezone: rounded(place.offsetSeconds / 3600, 4),
  };
}

/** A time that is known exactly is still only a whole minute. */
export const EXACT_MARGIN_MINUTES = 1;

/** Whether only one sign can have been rising. This report depends on it. */
export const isRisingCertain = (moment: PlacedMoment, marginMinutes: number) =>
  possibleRisingSigns(moment, marginMinutes).length === 1;

export const MAX_OFFSET_SECONDS = 14 * 3600;
const damaged = () =>
  new AppError("invalid", "The birth details are damaged", "details_unreadable");

function read(text: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw damaged();
  }
  if (!isPlainObject(value)) throw damaged();
  return value;
}

export function parseBirthSubject(text: string, precision: TimePrecision): BirthSubject {
  const { name, birthDate, birthTime, marginMinutes = null } = read(text);
  const isDate = typeof birthDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(birthDate);
  const hasTime = precision !== "unknown";
  if (cleanName(name) === null || !isDate) throw damaged();
  if (hasTime ? !isBirthTime(birthTime) : birthTime !== null) throw damaged();
  if (marginMinutes !== null && (!isTimeMargin(marginMinutes) || precision !== "approximate")) {
    throw damaged();
  }
  return {
    name: name as string,
    birthDate,
    birthTime: birthTime as string | null,
    marginMinutes: marginMinutes as TimeMargin | null,
  };
}

/** Null for the free text of older orders: nobody chose a town. */
export function parseBirthPlace(text: string): BirthPlace | null {
  if (!text.startsWith("{")) return null;
  const place = read(text);
  const texts = ["townId", "name", "district", "state", "country", "near", "zone"] as const;
  const within = (value: unknown, limit: number) =>
    typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;
  const isGood =
    place.form === 2 &&
    [...texts, "townsVersion", "clockVersion"].every((key) => typeof place[key] === "string") &&
    isKnownZone(place.zone as string) &&
    within(place.latitude, 90) &&
    within(place.longitude, 180) &&
    ["sure", "unsure", "confirmed", "none"].includes(place.offsetStatus as string) &&
    [null, "first", "second", "unknown"].includes(place.clock as string | null) &&
    (place.offsetStatus === "none"
      ? place.offsetSeconds === null
      : Number.isInteger(place.offsetSeconds) && within(place.offsetSeconds, MAX_OFFSET_SECONDS));
  if (!isGood) throw damaged();
  return place as unknown as BirthPlace;
}
