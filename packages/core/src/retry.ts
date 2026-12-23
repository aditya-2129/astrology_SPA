import { isAppError } from "./errors.ts";
import type { IdSource } from "./ids.ts";
import type { JobStatus } from "./states.ts";

export type FailureClass = "transient" | "validation" | "permanent" | "uncertain";

export const DEFAULT_MAX_ATTEMPTS = 5;
export const MAX_ALLOWED_ATTEMPTS = 100;
export const BASE_BACKOFF_SECONDS = 60;
export const MAX_BACKOFF_SECONDS = 3_600;
export const MAX_JITTER_RATIO = 0.2;

export function jitterUnitFrom(idSource: IdSource): number {
  return parseInt(idSource.randomHex(4), 16) / 0x1_0000_0000;
}

export function classifyFailure(err: unknown): FailureClass {
  if (isAppError(err)) {
    if (err.code === "invalid_transition" || err.code === "invalid") return "permanent";
    if (err.code === "unavailable") return "transient";
  }
  return "transient";
}

export function computeBackoffSeconds(attempt: number, randomUnit = 0): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  const raw = Math.min(MAX_BACKOFF_SECONDS, BASE_BACKOFF_SECONDS * 2 ** (safeAttempt - 1));
  const clampedRandom = Math.min(1, Math.max(0, randomUnit));
  const jitter = Math.floor(raw * MAX_JITTER_RATIO * clampedRandom);
  return raw + jitter;
}

export interface FailureOutcome {
  readonly status: JobStatus;
  readonly errorCode: string;
  readonly errorClass: FailureClass;
  readonly shouldRetry: boolean;
}

export function resolveFailureOutcome(
  failureClass: FailureClass,
  errorCode: string,
  attempt: number,
  maxAttempts: number,
): FailureOutcome {
  const boundedMax = Math.min(MAX_ALLOWED_ATTEMPTS, Math.max(1, maxAttempts));
  switch (failureClass) {
    case "transient":
      if (attempt < boundedMax) {
        return {
          status: "retry_wait",
          errorCode,
          errorClass: failureClass,
          shouldRetry: true,
        };
      }
      return {
        status: "failed",
        errorCode: "attempts_exhausted",
        errorClass: failureClass,
        shouldRetry: false,
      };
    case "validation":
    case "uncertain":
      return {
        status: "review_hold",
        errorCode,
        errorClass: failureClass,
        shouldRetry: false,
      };
    case "permanent":
      return {
        status: "failed",
        errorCode,
        errorClass: failureClass,
        shouldRetry: false,
      };
  }
}
