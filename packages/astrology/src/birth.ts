/**
 * From the saved birth details to numbers we may calculate with, or the reason why a person has to
 * look first. Nothing is paid before this. See docs/phase-08/implementation-plan.md section 9.
 */
import {
  placeAt,
  placedMoment,
  type BirthHoldCode,
  type BirthPlace,
  type TimePrecision,
} from "@arthaveda/core";
import { parseBirthInput, type BirthInput } from "./input.ts";
import { windowOf, type BirthWindow } from "./window.ts";

export interface SavedBirth {
  readonly birth: {
    readonly birthDate: string;
    readonly birthTime: string | null;
    readonly marginMinutes: number | null;
  };
  readonly place: BirthPlace | null;
  readonly precision: TimePrecision;
}

export type SettledBirth =
  | {
      readonly kind: "ready";
      readonly birth: BirthInput;
      readonly window: BirthWindow;
      readonly isExact: boolean;
      readonly offsetConfirmed: boolean;
    }
  | { readonly kind: "hold"; readonly code: BirthHoldCode };

const hold = (code: BirthHoldCode) => ({ kind: "hold", code }) as const;

export function settleBirth(saved: SavedBirth, nowMs: number): SettledBirth {
  const { birth: given, place, precision } = saved;
  const { birthDate, birthTime, marginMinutes } = given;
  const isExact = precision === "exact";
  if (birthTime === null || (!isExact && marginMinutes === null)) return hold("birth_time_needed");
  if (!place) return hold("place_missing");
  if (place.offsetSeconds === null || place.offsetStatus === "none") return hold("offset_unsure");
  const offsetConfirmed = place.offsetStatus === "confirmed";
  if (!offsetConfirmed) {
    if (place.offsetStatus === "unsure") return hold("offset_unsure");
    // Worked out again here, with the time zone data of this machine.
    const own = placeAt(place, { birthDate, birthTime, marginMinutes, clock: place.clock });
    const isSame =
      own.kind === "found" &&
      own.place.offsetStatus === "sure" &&
      own.place.offsetSeconds === place.offsetSeconds;
    if (!isSame) return hold("offset_differs");
  }
  const { latitude, longitude, offsetSeconds } = place;
  const moment = placedMoment({ birthDate, birthTime }, { latitude, longitude, offsetSeconds });
  const birth = parseBirthInput(moment, nowMs);
  const window = windowOf(birth, isExact ? 0 : marginMinutes!);
  // The houses depend on it, so without one certain rising sign nothing is calculated.
  if (!window.sign.Ascendant) return hold(isExact ? "rising_sign_on_border" : "birth_time_needed");
  return { kind: "ready", birth, window, isExact, offsetConfirmed };
}
