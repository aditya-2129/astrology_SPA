/** Reading an answer strictly. A problem is reported with a fixed word, never with a value. */
import { isPlainObject } from "@arthaveda/core";
import { AstrologyError } from "./errors.ts";

export const refuse = (detail: string) => new AstrologyError("answer_invalid", detail);

/**
 * Letters of any script and a little punctuation, starting with a letter. The spellings they use
 * are not documented, so this is not a fixed list. Whoever writes a report from it must treat it
 * as a value, never as an instruction.
 */
const SAFE_TEXT = /^\p{L}[\p{L}\p{M} .,'’()-]*$/u;
const SAFE_PLACE = /^[\p{L}\p{N}'’][\p{L}\p{M}\p{N} .,'’()-]*$/u;
/** `www.example` or five digits in a row: an address, or a part of a number. */
const ADDRESS = /[\p{L}\p{N}]\.[\p{L}\p{N}]|\p{N}[\p{N} -]{3,}\p{N}/u;
/** As above, but `K.R.Puram` and `Mt.Abu` are places: a name goes on with a capital letter. */
const PLACE_ADDRESS =
  /[\p{L}\p{N}]\.(?!\p{Lu}[\p{Ll}.])[\p{L}\p{N}]|\s\.\p{L}|\p{N}[\p{N} -]{3,}\p{N}/u;
const words = (text: string) => text.split(/\s+/).length;

export class AnswerReader {
  /** The answer had fields we do not know. They are dropped, and only this is reported. */
  extraFields = false;

  record(value: unknown, keys: readonly string[], detail: string): Record<string, unknown> {
    if (!isPlainObject(value)) throw refuse(detail);
    for (const key of keys) if (!Object.hasOwn(value, key)) throw refuse(detail);
    if (Object.keys(value).length !== keys.length) this.extraFields = true;
    return value;
  }

  list(value: unknown, length: number, detail: string): readonly unknown[] {
    if (!Array.isArray(value) || value.length !== length) throw refuse(detail);
    return value;
  }

  number(value: unknown, min: number, max: number, detail: string): number {
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
      throw refuse(detail);
    }
    return value;
  }

  whole(value: unknown, min: number, max: number, detail: string): number {
    const number = this.number(value, min, max, detail);
    if (!Number.isInteger(number)) throw refuse(detail);
    return number;
  }

  text(value: unknown, detail: string): string {
    if (typeof value !== "string") throw refuse(detail);
    const text = value.trim();
    // What they send for the ascendant, which has no state.
    if (text === "--") return text;
    const isSafe = SAFE_TEXT.test(text) && !ADDRESS.test(text);
    if (!isSafe || text.length > 40 || words(text) > 4) throw refuse(detail);
    return text;
  }

  /** Null for a name we would not show. The other matches of a search are still good. */
  placeName(value: unknown, detail: string): string | null {
    if (typeof value !== "string") throw refuse(detail);
    const text = value.trim();
    const isSafe = SAFE_PLACE.test(text) && !PLACE_ADDRESS.test(text);
    return isSafe && text.length <= 80 && words(text) <= 8 ? text : null;
  }

  oneOf<T extends string>(value: unknown, allowed: readonly T[], detail: string): T {
    if (!allowed.includes(value as T)) throw refuse(detail);
    return value as T;
  }

  /** They send true, false, "true" and "false" for the same field. */
  flag(value: unknown, detail: string): boolean {
    if (value === true || value === "true") return true;
    if (value === false || value === "false") return false;
    throw refuse(detail);
  }
}

export function mustAgree(a: number, b: number, tolerance: number, detail: string): void {
  if (!(Math.abs(a - b) <= tolerance)) throw refuse(detail);
}

export function must(condition: boolean, detail: string): asserts condition {
  if (!condition) throw refuse(detail);
}
