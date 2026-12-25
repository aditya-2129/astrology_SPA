import { describe, expect, it } from "vitest";
import {
  ADMIN_ROLES,
  CAPABILITIES,
  LATER_CAPABILITIES,
  LOCKED_SETTING_KEYS,
  capabilitiesFor,
  draftCapabilityFor,
  getConfigKey,
} from "@arthaveda/core";
import { ADMIN_TEAM_ROLES } from "@arthaveda/infrastructure";

const everyone = ["overview.read", "account.self"];
const operations = [
  "catalogue.manage",
  "orders.manage",
  "jobs.recover",
  "orders.lookup",
  "delivery.resend",
  "tokens.revoke",
];
const configuration = [
  "config.read",
  "content.draft",
  "config.draft",
  "config.publish",
  "controls.write",
];

// Written out from implementation-plan.md section 4, not derived from the code.
const EXPECTED = {
  owner: [
    ...everyone,
    ...configuration,
    "content.approve",
    "content.publish",
    "audit.read",
    "members.read",
    "members.manage",
    // Since Phase 11, section 8 of its plan.
    "reviews.read",
    "reviews.decide",
    ...operations,
  ],
  administrator: [...everyone, ...configuration, ...operations],
  content: [...everyone, "config.read", "content.draft"],
  support: [...everyone, "orders.lookup", "delivery.resend", "tokens.revoke"],
  reviewer: [...everyone, "reviews.read", "reviews.decide"],
  analyst: [...everyone, "analytics.read"],
} as const;

describe("role to capability map", () => {
  it("matches the plan for all six roles", () => {
    expect([...ADMIN_ROLES]).toEqual(Object.keys(EXPECTED));
    expect(ADMIN_TEAM_ROLES).toBe(ADMIN_ROLES);
    for (const [role, capabilities] of Object.entries(EXPECTED)) {
      expect([...capabilitiesFor([role])].sort(), role).toEqual([...capabilities].sort());
    }
  });

  it("gives unknown roles nothing and joins known ones", () => {
    for (const role of ["", "Owner", "admin", "root", "__proto__", "constructor", "toString"]) {
      expect(capabilitiesFor([role]).size, role).toBe(0);
    }
    expect(capabilitiesFor([]).size).toBe(0);
    expect([...capabilitiesFor(["reviewer", "analyst", "nope"])].sort()).toEqual(
      [...everyone, "reviews.read", "reviews.decide", "analytics.read"].sort(),
    );
  });

  it("knows no capability outside the two lists", () => {
    const known = new Set<string>([...CAPABILITIES, ...LATER_CAPABILITIES]);
    for (const role of ADMIN_ROLES) {
      for (const capability of capabilitiesFor([role])) expect(known.has(capability)).toBe(true);
    }
  });

  it("separates content drafting and names real locked settings", () => {
    for (const key of ["site.notice", "report.chapters", "report.rules"]) {
      expect(draftCapabilityFor(key)).toBe("content.draft");
    }
    expect(draftCapabilityFor("ordering.enabled")).toBe("config.draft");
    expect(draftCapabilityFor("not.a.key")).toBe("config.draft");
    expect([...LOCKED_SETTING_KEYS]).toEqual(["spend.policy", "privacy.policy"]);
    for (const key of LOCKED_SETTING_KEYS) expect(getConfigKey(key)).toBeDefined();
  });
});
