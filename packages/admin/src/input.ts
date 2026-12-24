/** Strict request bodies: exactly the named fields, nothing else. */
import { isPlainObject } from "@arthaveda/core";
import { AdminError } from "./errors.ts";

const refuse = () => new AdminError("invalid_request");

export function fields(
  body: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): Record<string, unknown> {
  if (!isPlainObject(body)) throw refuse();
  const allowed = [...required, ...optional];
  if (Object.keys(body).some((key) => !allowed.includes(key))) throw refuse();
  if (required.some((key) => !Object.hasOwn(body, key))) throw refuse();
  return body;
}

export function text(value: unknown, pattern: RegExp): string {
  if (typeof value !== "string" || !pattern.test(value)) throw refuse();
  return value;
}

export function integer(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw refuse();
  return value;
}

export function flag(value: unknown): boolean {
  if (typeof value !== "boolean") throw refuse();
  return value;
}

export function textList(value: unknown, pattern: RegExp, max: number): string[] {
  if (!Array.isArray(value) || value.length > max) throw refuse();
  return value.map((item) => text(item, pattern));
}

export const ROW_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/;
export const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{16,64}$/;
export const ANY_TEXT = /^[\s\S]{0,200}$/;
export const CHECKSUM = /^[0-9a-f]{64}$/;

/** A copy without one field, for answers that must not carry it. */
export function omit<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const copy = { ...value };
  delete copy[key];
  return copy;
}
