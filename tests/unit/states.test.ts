import { describe, expect, it } from "vitest";
import {
  JOB_TRANSITIONS,
  ORDER_TRANSITIONS,
  assertJobTransition,
  canTransitionJob,
  canTransitionOrder,
  type JobStatus,
  type OrderStatus,
} from "@arthaveda/core";

const ALL_JOB_STATES: readonly JobStatus[] = [
  "queued",
  "leased",
  "retry_wait",
  "review_hold",
  "succeeded",
  "failed",
  "cancelled",
];

const ALL_ORDER_STATES: readonly OrderStatus[] = [
  "submitted",
  "validated",
  "queued",
  "processing",
  "review_hold",
  "report_ready",
  "delivery_pending",
  "completed",
  "failed",
  "cancelled",
];

describe("state transitions (T-E10)", () => {
  it("allows every documented job transition and refuses every other", () => {
    for (const from of ALL_JOB_STATES) {
      const allowed = new Set(JOB_TRANSITIONS[from]);
      for (const to of ALL_JOB_STATES) {
        expect(canTransitionJob(from, to)).toBe(allowed.has(to));
        if (allowed.has(to)) {
          expect(() => assertJobTransition(from, to)).not.toThrow();
        } else {
          expect(() => assertJobTransition(from, to)).toThrow();
        }
      }
    }
  });

  it("allows documented order transitions and enforces terminal states", () => {
    for (const from of ALL_ORDER_STATES) {
      const allowed = new Set(ORDER_TRANSITIONS[from]);
      for (const to of ALL_ORDER_STATES) {
        expect(canTransitionOrder(from, to)).toBe(allowed.has(to));
      }
    }
    expect(ORDER_TRANSITIONS.completed).toEqual([]);
    expect(ORDER_TRANSITIONS.failed).toEqual([]);
    expect(ORDER_TRANSITIONS.cancelled).toEqual([]);
  });
});
