import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  createSeededIdSource,
  digest,
  digestCanonical,
  hmacDigest,
  isValidRowId,
  rowIdFrom,
} from "@arthaveda/core";

describe("canonicalJson, digest, and row IDs (T-B9)", () => {
  it("sorts object keys recursively and matches fixed SHA-256 digests", () => {
    const a = canonicalJson({ b: 2, a: { z: true, y: [3, { k: "v", a: 1 }] } });
    const b = canonicalJson({ a: { y: [3, { a: 1, k: "v" }], z: true }, b: 2 });
    expect(a).toBe('{"a":{"y":[3,{"a":1,"k":"v"}],"z":true},"b":2}');
    expect(a).toBe(b);

    const expectedHash = createHash("sha256").update(a, "utf8").digest("hex");
    expect(digest(a)).toBe(expectedHash);
    expect(digestCanonical({ b: 2, a: { z: true, y: [3, { k: "v", a: 1 }] } })).toBe(expectedHash);
  });

  it("rejects undefined, non-finite numbers, bigint, functions, sparse arrays, and cycles", () => {
    expect(() => canonicalJson(undefined)).toThrow(TypeError);
    expect(() => canonicalJson({ a: undefined })).toThrow(TypeError);
    expect(() => canonicalJson([1, undefined])).toThrow(TypeError);
    expect(() => canonicalJson(Number.NaN)).toThrow(TypeError);
    expect(() => canonicalJson(Number.POSITIVE_INFINITY)).toThrow(TypeError);
    expect(() => canonicalJson(Number.NEGATIVE_INFINITY)).toThrow(TypeError);
    expect(() => canonicalJson(1n)).toThrow(TypeError);
    expect(() => canonicalJson(() => 1)).toThrow(TypeError);
    const sparse = [1, , 3];
    expect(() => canonicalJson(sparse)).toThrow(TypeError);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => canonicalJson(cyclic)).toThrow(TypeError);
  });

  it("produces deterministic prefixed row IDs of length 36", () => {
    const ordId = rowIdFrom("ord_", "idem-key-1");
    const expected = `ord_${createHash("sha256").update("idem-key-1", "utf8").digest("hex").slice(0, 32)}`;
    expect(ordId).toBe(expected);
    expect(ordId.length).toBe(36);
    expect(isValidRowId(ordId)).toBe(true);

    for (const prefix of ["ord_", "job_", "ctr_", "mig_", "set_", "rpt_"] as const) {
      const id = rowIdFrom(prefix, "sample");
      expect(id.startsWith(prefix)).toBe(true);
      expect(id.length).toBeLessThanOrEqual(36);
      expect(isValidRowId(id)).toBe(true);
    }
    expect(() => rowIdFrom("ord_", "")).toThrow(TypeError);
  });

  it("produces HMAC-SHA-256 digests and seeded IDs deterministically", () => {
    const expectedHmac = createHmac("sha256", "pepper-1").update("raw-token", "utf8").digest("hex");
    expect(hmacDigest("pepper-1", "raw-token")).toBe(expectedHmac);
    expect(hmacDigest("pepper-1", "raw-token").length).toBe(64);
    expect(hmacDigest("pepper-1", "raw-token")).not.toBe(hmacDigest("pepper-2", "raw-token"));

    const s1 = createSeededIdSource("seed-a");
    const s2 = createSeededIdSource("seed-a");
    expect(s1.randomHex(16)).toBe(s2.randomHex(16));
    expect(s1.randomId()).toBe(s2.randomId());
  });
});
