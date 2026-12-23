import { describe, expect, it } from "vitest";
import { evaluateHostedGate } from "@arthaveda/infrastructure";
import { createGatedHostedClients } from "../../infrastructure/appwrite/src/hosted/client.ts";

const VALID_ENV = {
  ARTHAVEDA_INFRA_ENDPOINT: "https://sgp.cloud.appwrite.io/v1",
  ARTHAVEDA_INFRA_PROJECT_ID: "arthaveda-dev",
  ARTHAVEDA_INFRA_API_KEY: "syn-secret-key-never-echo",
  ARTHAVEDA_INFRA_ALLOW: "read",
};

describe("hosted gate (T-G1 to T-G6)", () => {
  it("refuses hosted read when any gate input is missing or wrong (T-G1)", () => {
    expect(
      evaluateHostedGate({
        command: "plan",
        target: "hosted",
        project: "arthaveda-dev",
        env: VALID_ENV,
      }).mode,
    ).toBe("read");

    const badCases = [
      { target: "mock", project: "arthaveda-dev", env: VALID_ENV },
      { target: "hosted", project: "wrong-project", env: VALID_ENV },
      { target: "hosted", project: undefined, env: VALID_ENV },
      {
        target: "hosted",
        project: "arthaveda-dev",
        env: { ...VALID_ENV, ARTHAVEDA_INFRA_ENDPOINT: "http://cloud.appwrite.io/v1" },
      },
      {
        target: "hosted",
        project: "arthaveda-dev",
        env: { ...VALID_ENV, ARTHAVEDA_INFRA_ENDPOINT: "https://evil.example.com/v1" },
      },
      {
        target: "hosted",
        project: "arthaveda-dev",
        env: { ...VALID_ENV, ARTHAVEDA_INFRA_ALLOW: "invalid" },
      },
      {
        target: "hosted",
        project: "arthaveda-dev",
        env: { ...VALID_ENV, ARTHAVEDA_INFRA_API_KEY: undefined },
      },
    ];
    for (const c of badCases) {
      expect(() =>
        evaluateHostedGate({
          command: "plan",
          target: c.target,
          ...(c.project ? { project: c.project } : {}),
          env: c.env,
        }),
      ).toThrow();
    }
  });

  it("refuses hosted write without allow=apply and matching plan hash (T-G2)", () => {
    const applyEnv = { ...VALID_ENV, ARTHAVEDA_INFRA_ALLOW: "apply" };
    expect(
      evaluateHostedGate({
        command: "apply",
        target: "hosted",
        project: "arthaveda-dev",
        planHash: "abc123",
        computedPlanHash: "abc123",
        env: applyEnv,
      }).mode,
    ).toBe("apply");

    expect(() =>
      evaluateHostedGate({
        command: "apply",
        target: "hosted",
        project: "arthaveda-dev",
        planHash: "abc123",
        computedPlanHash: "abc123",
        env: VALID_ENV, // only read
      }),
    ).toThrow(/ARTHAVEDA_INFRA_ALLOW=apply/);

    expect(() =>
      evaluateHostedGate({
        command: "apply",
        target: "hosted",
        project: "arthaveda-dev",
        planHash: "stale-hash",
        computedPlanHash: "new-hash",
        env: applyEnv,
      }),
    ).toThrow(/plan-hash/);

    expect(() =>
      evaluateHostedGate({
        command: "seed",
        target: "hosted",
        project: "arthaveda-dev",
        env: applyEnv,
      }),
    ).toThrow(/plan-hash/);
  });

  it("refuses hosted use when CI or VITEST is set (T-G3)", () => {
    expect(() =>
      evaluateHostedGate({
        command: "plan",
        target: "hosted",
        project: "arthaveda-dev",
        env: { ...VALID_ENV, CI: "true" },
      }),
    ).toThrow(/CI/);
    expect(() =>
      evaluateHostedGate({
        command: "plan",
        target: "hosted",
        project: "arthaveda-dev",
        env: { ...VALID_ENV, VITEST: "true" },
      }),
    ).toThrow(/VITEST/);
  });

  it("ignores legacy APPWRITE_* variables and reports missing names without values (T-G4, T-G5, T-G6)", async () => {
    const legacyOnly = {
      APPWRITE_ENDPOINT: "https://sgp.cloud.appwrite.io/v1",
      APPWRITE_PROJECT_ID: "arthaveda-dev",
      APPWRITE_API_KEY: "legacy-secret-value-xyz",
    };
    let message = "";
    try {
      await createGatedHostedClients({
        command: "plan",
        target: "hosted",
        project: "arthaveda-dev",
        env: legacyOnly,
      });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain("ARTHAVEDA_INFRA_ENDPOINT");
    expect(message).toContain("ARTHAVEDA_INFRA_PROJECT_ID");
    expect(message).toContain("ARTHAVEDA_INFRA_API_KEY");
    expect(message).toContain("ARTHAVEDA_INFRA_ALLOW");
    expect(message).toContain("legacy APPWRITE_*");
    expect(message).not.toContain("legacy-secret-value-xyz");
  });
});
