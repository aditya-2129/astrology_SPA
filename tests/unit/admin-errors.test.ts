/**
 * Next bundles pages and API routes separately, while the simulated service is one object shared
 * by both. Its errors must be recognised by code that holds a second copy of the class, or a wrong
 * password answers "unavailable".
 */
import { describe, expect, it } from "vitest";
import { IdentityError, StoreError, isStoreError } from "@arthaveda/core";

const fromAnotherCopy = (name: string, code: string) =>
  Object.assign(new Error(code), { name, code });

describe("errors from another copy of the module", () => {
  it("are recognised by name", () => {
    expect(fromAnotherCopy("IdentityError", "invalid_credentials")).toBeInstanceOf(IdentityError);
    expect(isStoreError(fromAnotherCopy("StoreError", "conflict"))).toBe(true);
  });

  it("do not include other errors", () => {
    expect(new Error("x")).not.toBeInstanceOf(IdentityError);
    expect(new StoreError("conflict", "x")).not.toBeInstanceOf(IdentityError);
    expect(isStoreError({ name: "StoreError", code: "conflict" })).toBe(false);
  });
});
