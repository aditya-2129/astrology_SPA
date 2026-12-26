import { describe, expect, it } from "vitest";
import {
  RELEASE_SCHEMA_VERSION,
  parseSetting,
  registryDefaults,
  validateReleaseContent,
  type FlagRecord,
  type ProviderRecord,
  type ReleaseContent,
} from "@arthaveda/core";

const version = {
  id: "v1",
  productId: "p1",
  version: 1,
  checksum: "c".repeat(64),
  priceMinor: 0,
  currency: "INR",
  languageCodes: ["en"],
};

const flag: FlagRecord = {
  flagKey: "ordering.enabled",
  scope: "global",
  scopeId: "*",
  isEnabled: true,
  rev: 0,
};

const provider: ProviderRecord = {
  providerKey: "gemini",
  kind: "ai",
  adapterKey: "mock-gemini",
  mode: "mock",
  config: {},
  spendCeilingMicros: 0,
  currency: "INR",
  rev: 0,
};

const product = {
  id: "p1",
  status: "active",
  publishedVersionId: "v1",
  slug: "one",
  kind: "birth_report",
  sortOrder: 0,
};

const content = (overrides: Partial<ReleaseContent> = {}): ReleaseContent => ({
  schema: RELEASE_SCHEMA_VERSION,
  mark: "test",
  categories: [],
  pages: [],
  defaults: registryDefaults(),
  sources: [],
  flags: [flag],
  languages: [
    {
      code: "en",
      englishName: "English",
      nativeName: "English",
      script: "Latn",
      direction: "ltr",
      fontKey: "noto-sans",
      status: "enabled",
      sortOrder: 0,
      rev: 0,
    },
  ],
  providers: [provider],
  products: [product],
  productVersions: [version],
  ...overrides,
});

const rejects = (value: ReleaseContent) =>
  expect(() => validateReleaseContent(value)).toThrow(/Invalid configuration/);

describe("frozen release validation", () => {
  it("accepts a complete release", () => {
    expect(() => validateReleaseContent(content())).not.toThrow();
  });

  it("requires every registered default and no other key", () => {
    for (const key of Object.keys(registryDefaults())) {
      const defaults = registryDefaults();
      delete defaults[key];
      rejects(content({ defaults }));
    }
    rejects(content({ defaults: { ...registryDefaults(), "unknown.key": 1 } }));
    rejects(content({ defaults: [] as unknown as Record<string, unknown> }));
  });

  it.each([
    ["commerce.maxPriceMinor", "0"],
    ["site.notice", 1],
    ["spend.policy", { ...(registryDefaults()["spend.policy"] as object), paidAiEnabled: true }],
    [
      "privacy.policy",
      { ...(registryDefaults()["privacy.policy"] as object), personalDataInLogs: true },
    ],
    [
      "delivery.policy",
      { ...(registryDefaults()["delivery.policy"] as object), websiteDownload: false },
    ],
  ])("refuses an unacceptable frozen default for %s", (key, value) => {
    rejects(content({ defaults: { ...registryDefaults(), [key]: value } }));
  });

  it("refuses duplicate identities", () => {
    rejects(content({ flags: [flag, { ...flag, isEnabled: false }] }));
    rejects(content({ providers: [provider, { ...provider, mode: "disabled" }] }));
    rejects(content({ products: [product, { ...product, status: "paused" }] }));
    rejects(content({ productVersions: [version, { ...version, version: 2 }] }));
    rejects(content({ productVersions: [version, { ...version, id: "v2" }] }));
  });

  it("treats flags that differ in any part of the scoped tuple as distinct", () => {
    expect(() =>
      validateReleaseContent(
        content({
          flags: [
            flag,
            { ...flag, flagKey: "ai.writing" },
            { ...flag, scope: "product", scopeId: "p1" },
            { ...flag, scope: "language", scopeId: "en" },
          ],
        }),
      ),
    ).not.toThrow();
  });

  it("refuses a release with a missing section", () => {
    rejects(content({ flags: undefined as unknown as FlagRecord[] }));
  });
});

describe("report rule operands", () => {
  const rules = (operator: string, value: unknown) => () =>
    parseSetting("report.rules", "global", [{ field: "a", operator, value }]);

  it.each([
    ["equals", "x"],
    ["equals", 1],
    ["notEquals", false],
    ["in", ["a", "b"]],
    ["exists", false],
    ["greaterThan", -1_000_000_000],
    ["lessThan", 1_000_000_000],
  ])("accepts %s with %j", (operator, value) => {
    expect(rules(operator, value)()).toEqual([{ field: "a", operator, value }]);
  });

  it.each([
    ["equals", ["a"]],
    ["notEquals", null],
    ["notEquals", { a: 1 }],
    ["in", "a"],
    ["in", []],
    ["in", [1]],
    ["in", Array.from({ length: 51 }, () => "a")],
    ["exists", "true"],
    ["exists", 1],
    ["greaterThan", "1"],
    ["greaterThan", 1.5],
    ["greaterThan", 1_000_000_001],
    ["lessThan", true],
    ["lessThan", [1]],
  ])("refuses %s with %j", (operator, value) => {
    expect(rules(operator, value)).toThrow(/Invalid configuration/);
  });

  it("requires an operand", () => {
    expect(() =>
      parseSetting("report.rules", "global", [{ field: "a", operator: "exists" }]),
    ).toThrow(/Invalid configuration/);
  });
});
