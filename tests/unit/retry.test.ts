import { describe, expect, it } from "vitest";
import { computeBackoffSeconds, resolveFailureOutcome } from "@arthaveda/core";

describe("retry backoff and failure classes (T-E11, T-E12)", () => {
  it("computes exponential backoff with cap and 0-20% jitter (T-E11)", () => {
    expect(computeBackoffSeconds(1, 0)).toBe(60);
    expect(computeBackoffSeconds(2, 0)).toBe(120);
    expect(computeBackoffSeconds(3, 0)).toBe(240);
    expect(computeBackoffSeconds(4, 0)).toBe(480);
    expect(computeBackoffSeconds(5, 0)).toBe(960);
    expect(computeBackoffSeconds(10, 0)).toBe(3600);

    // 20% jitter upper bound
    expect(computeBackoffSeconds(1, 1)).toBe(72);
    expect(computeBackoffSeconds(10, 1)).toBe(4320);

    // Clamps out-of-range randomUnit
    expect(computeBackoffSeconds(1, -5)).toBe(60);
    expect(computeBackoffSeconds(1, 5)).toBe(72);
  });

  it("maps each failure class to its documented job status (T-E12)", () => {
    expect(resolveFailureOutcome("transient", "timeout", 1, 5)).toEqual({
      status: "retry_wait",
      errorCode: "timeout",
      errorClass: "transient",
      shouldRetry: true,
    });
    expect(resolveFailureOutcome("transient", "timeout", 5, 5)).toEqual({
      status: "failed",
      errorCode: "attempts_exhausted",
      errorClass: "transient",
      shouldRetry: false,
    });
    expect(resolveFailureOutcome("validation", "bad_input", 1, 5)).toEqual({
      status: "review_hold",
      errorCode: "bad_input",
      errorClass: "validation",
      shouldRetry: false,
    });
    expect(resolveFailureOutcome("permanent", "unsupported", 1, 5)).toEqual({
      status: "failed",
      errorCode: "unsupported",
      errorClass: "permanent",
      shouldRetry: false,
    });
    expect(resolveFailureOutcome("uncertain", "unknown_commit", 1, 5)).toEqual({
      status: "review_hold",
      errorCode: "unknown_commit",
      errorClass: "uncertain",
      shouldRetry: false,
    });
  });
});
