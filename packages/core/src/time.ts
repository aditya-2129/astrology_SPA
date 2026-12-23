export interface Clock {
  nowMs(): number;
  nowIso(): string;
}

export const defaultClock: Clock = {
  nowMs(): number {
    return Date.now();
  },
  nowIso(): string {
    return new Date().toISOString();
  },
};

export function createFixedClock(
  initialIso: string,
): Clock & { advanceSeconds(sec: number): void } {
  let ms = Date.parse(initialIso);
  if (Number.isNaN(ms)) {
    throw new TypeError(`Invalid ISO timestamp "${initialIso}"`);
  }
  return {
    nowMs(): number {
      return ms;
    },
    nowIso(): string {
      return new Date(ms).toISOString();
    },
    advanceSeconds(sec: number): void {
      ms += sec * 1_000;
    },
  };
}

export function addSecondsIso(iso: string, seconds: number): string {
  return new Date(Date.parse(iso) + seconds * 1_000).toISOString();
}

const ISO_DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

export function normalizeInstantIso(value: unknown): unknown {
  if (typeof value === "string" && ISO_DATETIME_PATTERN.test(value)) {
    const ms = Date.parse(value);
    if (!Number.isNaN(ms)) return new Date(ms).toISOString();
  }
  return value;
}

export function valuesEqualAsInstant(actual: unknown, expected: unknown): boolean {
  if (expected === null || expected === undefined) {
    return actual === null || actual === undefined;
  }
  if (actual === expected) return true;
  if (
    typeof actual === "string" &&
    typeof expected === "string" &&
    ISO_DATETIME_PATTERN.test(actual) &&
    ISO_DATETIME_PATTERN.test(expected)
  ) {
    const aMs = Date.parse(actual);
    const eMs = Date.parse(expected);
    if (!Number.isNaN(aMs) && !Number.isNaN(eMs)) return aMs === eMs;
  }
  return false;
}

/**
 * Rounds an ISO timestamp up to the next whole minute (Appwrite scheduledAt precision).
 */
export function roundUpToNextMinuteIso(iso: string): string {
  const ms = Date.parse(iso);
  const minuteMs = 60_000;
  const rounded = Math.ceil(ms / minuteMs) * minuteMs;
  return new Date(rounded === ms ? ms + minuteMs : rounded).toISOString();
}
