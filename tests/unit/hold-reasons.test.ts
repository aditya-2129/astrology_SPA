import { describe, expect, it } from "vitest";
import { CALL_ERROR_CODES } from "@arthaveda/astrology";
import { HOLD_REASONS } from "@arthaveda/core";
import type { ContentHoldCode } from "@arthaveda/interpretation";

const CONTENT_CODES = [
  "language_missing",
  "content_withdrawn",
  "statements_conflict",
  "blocked_statement",
  "too_little_to_say",
] as const satisfies readonly ContentHoldCode[];

describe("orders that wait for a person", () => {
  it("have plain words for every code the engine can give", () => {
    const more = [
      ...CONTENT_CODES,
      "content_missing",
      "content_changed",
      "content_refused",
      "answer_missing",
      "answer_damaged",
      "order_ended",
      "too_many_rows",
      "uncertain_operation",
    ];
    for (const code of [...CALL_ERROR_CODES, ...more])
      expect(HOLD_REASONS, code).toHaveProperty(code);
    for (const { meaning, next } of Object.values(HOLD_REASONS)) {
      for (const text of [meaning, next]) expect(text).toMatch(/^[A-Z][^_{}]+\.$/);
    }
  });
});
