/**
 * Limits and switches. The code holds the highest values. Settings can switch an operation off,
 * raise its assumed price or lower a limit, and nothing else.
 */
import { AppError } from "@arthaveda/core";
import {
  MICROS_PER_RUPEE,
  OPERATIONS,
  getOperation,
  type CallMode,
  type OperationKey,
} from "./catalogue.ts";
import { AstrologyError } from "./errors.ts";

export interface SpendLimits {
  readonly reportMicros: number;
  readonly dayMicros: number;
  readonly monthMicros: number;
}

/** Decided by the owner on 24 December 2026. Without GST. */
export const HIGHEST_LIMITS: SpendLimits = Object.freeze({
  reportMicros: 3 * MICROS_PER_RUPEE,
  dayMicros: 50 * MICROS_PER_RUPEE,
  monthMicros: 500 * MICROS_PER_RUPEE,
});

const isAmount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

export function lowerLimits(wanted: Partial<SpendLimits> = {}): SpendLimits {
  const lower = (name: keyof SpendLimits) => {
    const value = wanted[name];
    if (value === undefined) return HIGHEST_LIMITS[name];
    // A damaged limit means no spending, not the highest.
    return isAmount(value) ? Math.min(value, HIGHEST_LIMITS[name]) : 0;
  };
  return {
    reportMicros: lower("reportMicros"),
    dayMicros: lower("dayMicros"),
    monthMicros: lower("monthMicros"),
  };
}

export interface OperationSetting {
  readonly isEnabled: boolean;
  readonly costMicros: number;
}
export type OperationSettings = Partial<Readonly<Record<OperationKey, OperationSetting>>>;

/** The report limit of a plan row. A missing or damaged one means no spending. */
export const planLimitMicros = (row: Readonly<Record<string, unknown>>): number =>
  isAmount(row.maxCostMicros) ? Math.min(row.maxCostMicros, HIGHEST_LIMITS.reportMicros) : 0;

/** What the database says about one operation. Unreadable means switched off. */
export function readOperationSetting(row: Readonly<Record<string, unknown>>): OperationSetting {
  return {
    isEnabled: row.isEnabled === true && row.status === "published" && isAmount(row.costMicros),
    costMicros: isAmount(row.costMicros) ? row.costMicros : 0,
  };
}

export function costOf(key: OperationKey, settings: OperationSettings = {}): number {
  return Math.max(OPERATIONS[key].costMicros, settings[key]?.costMicros ?? 0);
}

/**
 * The live test proved the form of the answers. Selling reports made from them needs a written
 * answer from AstrologyAPI, and live use needs its own approval by the owner. Until both exist,
 * this stays false.
 */
const LIVE_USE_APPROVED: boolean = false;

/** Refuses before anything is reserved or sent. */
export function assertCallable(
  key: string,
  mode: CallMode,
  settings: OperationSettings = {},
): asserts key is OperationKey {
  const operation = getOperation(key);
  if (settings[key as OperationKey]?.isEnabled === false) {
    throw new AstrologyError("operation_disabled", "switched_off");
  }
  if (mode === "live" && !LIVE_USE_APPROVED) {
    throw new AstrologyError("operation_disabled", "live_not_approved");
  }
  const proven =
    mode === "live" ? operation.verification === "live" : operation.verification !== "documented";
  if (!proven) throw new AstrologyError("operation_disabled", "not_checked");
}

export const DEFAULT_TIMEOUT_MS = 10_000;

/** Seconds, from 1 to 30. */
export function callTimeoutMs(seconds?: number): number {
  if (seconds === undefined) return DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 30) {
    throw new AppError("invalid_env", "The astrology time limit must be 1 to 30 seconds");
  }
  return Math.round(seconds * 1000);
}

export type AstrologyMode = "off" | "simulated";

/** `live` is not a value the product knows. */
export function readAstrologyMode(env: Record<string, string | undefined>): AstrologyMode {
  const mode = env.ARTHAVEDA_ASTROLOGY ?? "off";
  if (mode !== "off" && mode !== "simulated") {
    throw new AppError("invalid_env", "ARTHAVEDA_ASTROLOGY must be off or simulated");
  }
  return mode;
}
