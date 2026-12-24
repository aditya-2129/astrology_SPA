import { describe, expect, it } from "vitest";
import { AUDIT_ACTIONS, parseAuditDetail, redact } from "@arthaveda/core";

const SHA = "a3f1".repeat(16);

describe("audit detail rule", () => {
  it("accepts the listed keys holding safe values", () => {
    const detail = {
      settingKey: "site.notice",
      scope: "global",
      scopeId: "*",
      version: 2,
      rev: 0,
      activation: 14,
      releaseNumber: 14,
      checksum: SHA,
      fields: ["valueJson", "isPublic"],
      fromRoles: ["content"],
      toRoles: ["administrator"],
      capability: "config.publish",
      reason: "reopened",
      selfApproved: true,
      via: "totp",
      requestHash: SHA,
    };
    expect(parseAuditDetail(detail)).toEqual(detail);
  });

  it.each([
    ["an email address", { reason: "person@example.test" }],
    ["a phone number", { reason: "9876543210" }],
    ["a spaced phone number", { reason: "+91 98765 43210" }],
    ["a dashed phone number", { scopeId: "987-654-3210" }],
    ["a phone number as an integer", { version: 9_876_543_210 }],
    ["a one-time code", { reason: "123456" }],
    ["free text", { reason: "asked to by a colleague" }],
    ["an address", { reason: "192.168.1.10" }],
    ["an IPv6 address", { reason: "2001:db8::1" }],
    ["a long value", { reason: "a".repeat(65) }],
    ["a fraction", { rev: 1.5 }],
    ["null", { reason: null }],
    ["a nested object", { fields: { a: 1 } }],
    ["a list with text", { fields: ["ok", "not ok"] }],
    ["a long list", { fields: Array.from({ length: 21 }, () => "f") }],
    ["a password key", { password: "x" }],
    ["a secret key", { secret: "x" }],
    ["a session key", { session: "x" }],
    ["a value key", { value: "x" }],
    ["an email key", { email: "x" }],
  ])("refuses %s without repeating it", (_name, detail) => {
    let caught: unknown;
    try {
      parseAuditDetail(detail);
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({
      detailCode: "audit_detail_rejected",
      message: "Audit detail was refused",
    });
  });

  it("refuses anything that is not a plain object", () => {
    for (const value of [null, "text", 3, [], new Map()]) {
      expect(() => parseAuditDetail(value)).toThrow("Audit detail was refused");
    }
  });

  it("has no repeated action code", () => {
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
    for (const action of AUDIT_ACTIONS) expect(action.length).toBeLessThanOrEqual(100);
  });

  it("redacts the new sensitive names in logs", () => {
    const names = ["otp", "setupKey", "uri", "recoveryCodes", "session", "sessionSecret"];
    const out = redact(Object.fromEntries(names.map((n) => [n, "canary"])));
    expect(JSON.stringify(out)).not.toContain("canary");
  });
});
