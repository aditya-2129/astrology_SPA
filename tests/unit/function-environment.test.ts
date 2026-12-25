import { describe, expect, it } from "vitest";
import { validateReportEnvironment } from "../../functions/report-engine/src/environment.ts";
import { validateDeliveryEnvironment } from "../../functions/delivery-engine/src/environment.ts";

describe("function environment validation (T-F1)", () => {
  it("defaults to synthetic mode with dataTarget none", () => {
    expect(validateReportEnvironment({})).toEqual({ mode: "synthetic", dataTarget: "none" });
    expect(validateDeliveryEnvironment({})).toEqual({ mode: "synthetic", dataTarget: "none" });
  });

  it("refuses live mode and unknown data targets without echoing values", () => {
    expect(() => validateReportEnvironment({ ARTHAVEDA_MODE: "live-secret-val" })).toThrow(
      "ARTHAVEDA_MODE must be synthetic",
    );
    expect(() => validateDeliveryEnvironment({ ARTHAVEDA_MODE: "production" })).toThrow(
      "ARTHAVEDA_MODE must be synthetic",
    );
    expect(() => validateReportEnvironment({ ARTHAVEDA_DATA_TARGET: "postgres-secret" })).toThrow(
      "ARTHAVEDA_DATA_TARGET must be none or appwrite",
    );
    expect(() => validateDeliveryEnvironment({ ARTHAVEDA_DATA_TARGET: "sqlite" })).toThrow(
      "ARTHAVEDA_DATA_TARGET must be none or appwrite",
    );
  });

  it("requires Appwrite endpoint and project variables by name when dataTarget is appwrite", () => {
    expect(() => validateReportEnvironment({ ARTHAVEDA_DATA_TARGET: "appwrite" })).toThrow(
      /APPWRITE_FUNCTION_API_ENDPOINT/,
    );
    expect(() =>
      validateDeliveryEnvironment({
        ARTHAVEDA_DATA_TARGET: "appwrite",
        APPWRITE_FUNCTION_API_ENDPOINT: "https://cloud.appwrite.io/v1",
      }),
    ).toThrow(/APPWRITE_FUNCTION_PROJECT_ID/);
    expect(
      validateReportEnvironment({
        ARTHAVEDA_DATA_TARGET: "appwrite",
        APPWRITE_FUNCTION_API_ENDPOINT: "https://cloud.appwrite.io/v1",
        APPWRITE_FUNCTION_PROJECT_ID: "arthaveda-dev",
      }),
    ).toEqual({
      mode: "synthetic",
      dataTarget: "appwrite",
      endpoint: "https://cloud.appwrite.io/v1",
      projectId: "arthaveda-dev",
    });
  });

  it("needs two different keys for simulated calculations, and knows no live value", () => {
    const key = (byte: number) => Buffer.alloc(32, byte).toString("base64");
    const good = {
      ARTHAVEDA_ASTROLOGY: "simulated",
      ARTHAVEDA_DATA_KEY_V1: key(1),
      ARTHAVEDA_LOOKUP_KEY: key(2),
    };
    const { calculation } = validateReportEnvironment(good);
    expect([...calculation!.dataKeys.keys()]).toEqual([1]);
    expect(validateReportEnvironment({ ARTHAVEDA_ASTROLOGY: "off" }).calculation).toBeUndefined();
    for (const [change, message] of [
      [{ ARTHAVEDA_ASTROLOGY: "live" }, "off or simulated"],
      [{ ARTHAVEDA_DATA_KEY_V1: undefined }, "ARTHAVEDA_DATA_KEY_V1"],
      [{ ARTHAVEDA_DATA_KEY_V2: "short-secret" }, "ARTHAVEDA_DATA_KEY_V2"],
      [{ ARTHAVEDA_LOOKUP_KEY: "short-secret" }, "ARTHAVEDA_LOOKUP_KEY"],
      [{ ARTHAVEDA_LOOKUP_KEY: key(1) }, "differ"],
    ] as const) {
      expect(() => validateReportEnvironment({ ...good, ...change })).toThrow(message);
      expect(() => validateReportEnvironment({ ...good, ...change })).not.toThrow(/short-secret/);
    }
  });
});
