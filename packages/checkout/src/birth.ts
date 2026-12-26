/**
 * Time and place of birth. One set of rules answers the form's question beforehand and checks the
 * order itself, so a customer is never told something else afterwards.
 * See docs/phase-08/implementation-plan.md sections 3, 4 and 11.
 */
import {
  EXACT_MARGIN_MINUTES,
  TIME_PRECISIONS,
  assertClockData,
  checkBirthDate,
  isBirthTime,
  isRisingCertain,
  isTimeMargin,
  placeAt,
  placedMoment,
  type BirthPlace,
  type BirthTown,
  type ClockChoice,
  type TimeMargin,
  type TimePrecision,
} from "@arthaveda/core";
import { TOWNS_VERSION, getTown, townLabel, type Town } from "@arthaveda/places";
import type { BirthCheck, DetailProblems } from "./contract.ts";

export const BIRTH_KEYS = ["birthDate", "timePrecision", "placeId"] as const;
export const OPTIONAL_BIRTH_KEYS = ["birthTime", "marginMinutes", "clock"] as const;
const CLOCKS: readonly unknown[] = ["first", "second", "unknown"] satisfies ClockChoice[];

export interface GivenBirth {
  readonly birthDate: string;
  readonly precision: TimePrecision;
  readonly birthTime: string;
  readonly marginMinutes: TimeMargin | null;
  readonly place: BirthPlace;
  readonly town: Town;
}

export type BirthAnswer =
  | { readonly ok: true; readonly birth: GivenBirth }
  | { readonly ok: false; readonly problems: DetailProblems };

export function resolveTown(id: string) {
  const town = getTown(id);
  return town ? { id: town.id, label: townLabel(town) } : null;
}

const townOf = ({ id, ...town }: Town): BirthTown => ({
  ...town,
  townId: id,
  townsVersion: TOWNS_VERSION,
});

/** Null when the values contradict each other. The form never sends such a thing. */
export function checkBirth(input: Record<string, unknown>, nowMs: number): BirthAnswer | null {
  assertClockData();
  const { birthDate, birthTime, marginMinutes, clock } = input;
  const problems: { -readonly [K in keyof DetailProblems]: DetailProblems[K] } = {};
  const date = checkBirthDate(birthDate, nowMs);
  if (date !== "ok") problems.birthDate = date;
  const precision = TIME_PRECISIONS.includes(input.timePrecision as TimePrecision)
    ? (input.timePrecision as TimePrecision)
    : null;
  if (precision === "unknown" && birthTime !== undefined) return null;
  if (precision !== "approximate" && marginMinutes !== undefined) return null;
  if (clock !== undefined && !CLOCKS.includes(clock)) return null;

  if (!precision) problems.timePrecision = "missing";
  // Houses and periods need the time. It is never guessed.
  else if (precision === "unknown") problems.timePrecision = "time_needed";
  else if (!isBirthTime(birthTime)) problems.birthTime = "missing";
  if (precision === "approximate" && !isTimeMargin(marginMinutes)) problems.timeMargin = "missing";
  const town = getTown(input.placeId);
  if (!town) problems.place = "missing";
  if (Object.keys(problems).length > 0) return { ok: false, problems };

  const given = {
    birthDate: birthDate as string,
    birthTime: birthTime as string,
    marginMinutes: (marginMinutes as TimeMargin | undefined) ?? null,
  };
  const found = placeAt(townOf(town!), { ...given, clock: (clock as ClockChoice) ?? null });
  if (found.kind === "twice") return { ok: false, problems: { clock: "clock_twice" } };
  if (found.kind === "never") return { ok: false, problems: { birthTime: "clock_never" } };
  const { place } = found;
  const moment = placedMoment(given, { ...place, offsetSeconds: place.offsetSeconds! });
  // An exact time is still only a whole minute. Better no order than one we cannot make.
  if (!isRisingCertain(moment, given.marginMinutes ?? EXACT_MARGIN_MINUTES)) {
    return given.marginMinutes === null
      ? { ok: false, problems: { birthTime: "rising_on_border" } }
      : { ok: false, problems: { timeMargin: "margin_too_wide" } };
  }
  return { ok: true, birth: { ...given, precision: precision!, place, town: town! } };
}

/** For the review step. Nothing is saved. */
export const describeBirth = ({ precision, place, town }: GivenBirth): BirthCheck => ({
  place: townLabel(town),
  offsetSeconds: place.offsetSeconds!,
  needsCheck: place.offsetStatus !== "sure",
  leftOut: precision === "approximate" ? ["strengths", "day_parts", "changing"] : [],
});
