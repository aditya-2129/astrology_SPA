import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  totpAt,
  totpStep,
} from "../../packages/admin/src/simulated/totp.ts";

/** RFC 6238 appendix B, SHA-1. */
const secret = Buffer.from("12345678901234567890");

describe("TOTP", () => {
  it.each([
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
    [20000000000, "65353130"],
  ])("matches the RFC vector at %i", (seconds, expected) => {
    expect(totpAt(secret, totpStep(seconds * 1000), 8)).toBe(expected);
    expect(totpAt(secret, totpStep(seconds * 1000))).toBe(expected.slice(2));
  });

  it("round-trips base32", () => {
    expect(base32Encode(secret)).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(base32Decode("gezd gnbv gy3t qojq gezd gnbv gy3t qojq")).toEqual(secret);
  });
});
