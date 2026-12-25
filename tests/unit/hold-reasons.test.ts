import { describe, expect, it } from "vitest";
import { CALL_ERROR_CODES } from "@arthaveda/astrology";
import { HOLD_REASONS } from "@arthaveda/core";

describe("orders that wait for a person", () => {
  it("have plain words for every code the engine can give", () => {
    const more = ["answer_damaged", "order_ended", "too_many_rows", "uncertain_operation"];
    for (const code of [...CALL_ERROR_CODES, ...more])
      expect(HOLD_REASONS, code).toHaveProperty(code);
    for (const { meaning, next } of Object.values(HOLD_REASONS)) {
      for (const text of [meaning, next]) expect(text).toMatch(/^[A-Z][^_{}]+\.$/);
    }
  });
});
