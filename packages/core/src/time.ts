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
