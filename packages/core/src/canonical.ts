import { createHash } from "node:crypto";

function normalizeValue(value: unknown, seen: Set<object>): unknown {
  if (value === null) return null;
  if (typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("canonicalJson does not allow non-finite numbers");
    }
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value === "undefined") {
    throw new TypeError("canonicalJson does not allow undefined");
  }
  if (typeof value === "bigint" || typeof value === "function" || typeof value === "symbol") {
    throw new TypeError(`canonicalJson does not allow ${typeof value}`);
  }
  if (typeof value !== "object") {
    throw new TypeError(`canonicalJson does not allow ${typeof value}`);
  }

  if (seen.has(value)) {
    throw new TypeError("canonicalJson does not allow circular references");
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const out: unknown[] = [];
      for (let i = 0; i < value.length; i += 1) {
        if (!(i in value)) {
          throw new TypeError("canonicalJson does not allow sparse arrays");
        }
        out.push(normalizeValue(value[i], seen));
      }
      return out;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new TypeError("canonicalJson accepts only plain objects and arrays");
    }
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry === undefined) {
        throw new TypeError(`canonicalJson does not allow undefined at key "${key}"`);
      }
      sorted[key] = normalizeValue(entry, seen);
    }
    return sorted;
  } finally {
    seen.delete(value);
  }
}

export function canonicalJson(value: unknown): string {
  const normalized = normalizeValue(value, new Set());
  return JSON.stringify(normalized);
}

export function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function digestCanonical(value: unknown): string {
  return digest(canonicalJson(value));
}
