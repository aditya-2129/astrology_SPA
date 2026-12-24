/** Reading an answer strictly. A problem is reported with a fixed word, never with a value. */
import { isPlainObject } from "@arthaveda/core";
import { AstrologyError } from "./errors.ts";

export const refuse = (detail: string) => new AstrologyError("answer_invalid", detail);

/** Letters of any script, digits and a little punctuation. No markup, no addresses. */
const SAFE_TEXT = /^[\p{L}\p{M}\p{N} .,'’()/-]{1,80}$/u;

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
    if (typeof value !== "string" || !SAFE_TEXT.test(value)) throw refuse(detail);
    return value.trim();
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
