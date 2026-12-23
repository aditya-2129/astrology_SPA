/** Strict primitive validators. Configuration is data: nothing here evaluates input. */
import { AppError } from "../errors.ts";
import { redact } from "../redact.ts";

export type Parser<T> = (value: unknown, path: string) => T;

export function invalid(path: string, reason: string): never {
  throw new AppError("invalid", `Invalid configuration at "${path}": ${reason}`, "config_invalid");
}

const FORBIDDEN_TEXT = /[<>`]|\$\{|\{\{|\b(javascript|data|vbscript|file):/i;
const UNSAFE_CODE_POINTS = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;

/** Display text: bounded, no markup, templates, script URLs, control characters or secrets. */
export function safeText(max: number, min = 0): Parser<string> {
  return (value, path) => {
    if (typeof value !== "string") return invalid(path, "expected a string");
    if (value.length < min || value.length > max) return invalid(path, "length out of range");
    if (UNSAFE_CODE_POINTS.test(value) || FORBIDDEN_TEXT.test(value)) {
      return invalid(path, "markup, templates, script URLs and control characters are not allowed");
    }
    if (redact(value) !== value) return invalid(path, "looks like a secret or personal contact");
    return value;
  };
}

export function matching(pattern: RegExp, label: string): Parser<string> {
  return (value, path) =>
    typeof value === "string" && pattern.test(value) ? value : invalid(path, `expected ${label}`);
}

export function oneOf<T extends string>(allowed: readonly T[]): Parser<T> {
  return (value, path) =>
    typeof value === "string" && (allowed as readonly string[]).includes(value)
      ? (value as T)
      : invalid(path, "value is not registered");
}

export function integer(min: number, max: number): Parser<number> {
  return (value, path) =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max
      ? value
      : invalid(path, `expected an integer from ${min} to ${max}`);
}

export const boolean: Parser<boolean> = (value, path) =>
  typeof value === "boolean" ? value : invalid(path, "expected a boolean");

/** A mandatory safety value. Any other input is rejected. */
export function fixed<T extends boolean | number>(required: T): Parser<T> {
  return (value, path) =>
    value === required ? required : invalid(path, `must be ${String(required)}`);
}

export function list<T>(
  item: Parser<T>,
  bounds: { min?: number; max: number; unique?: boolean },
): Parser<T[]> {
  return (value, path) => {
    if (!Array.isArray(value)) return invalid(path, "expected a list");
    if (value.length < (bounds.min ?? 0) || value.length > bounds.max) {
      return invalid(path, "list size out of range");
    }
    const out = value.map((entry, i) => item(entry, `${path}[${i}]`));
    if (bounds.unique && new Set(out).size !== out.length) return invalid(path, "duplicate entry");
    return out;
  };
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

type Shape = Record<string, Parser<unknown>>;
export type Parsed<S extends Shape> = { [K in keyof S]: ReturnType<S[K]> };

/** Exact object: every declared field required unless named optional, no other fields. */
export function object<S extends Shape>(
  shape: S,
  optional: readonly (keyof S)[] = [],
): Parser<Parsed<S>> {
  return (value, path) => {
    if (!isPlainObject(value)) return invalid(path, "expected a plain object");
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(shape, key)) return invalid(`${path}.${key}`, "unknown field");
    }
    const out: Record<string, unknown> = {};
    for (const [key, parse] of Object.entries(shape)) {
      if (!Object.hasOwn(value, key)) {
        if (optional.includes(key)) continue;
        return invalid(`${path}.${key}`, "missing field");
      }
      out[key] = parse(value[key], `${path}.${key}`);
    }
    return out as Parsed<S>;
  };
}
