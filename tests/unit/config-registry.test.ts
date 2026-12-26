import { describe, expect, it } from "vitest";
import {
  CONFIG_KEYS,
  RELEASE_SCHEMA_VERSION,
  parseSetting,
  projectPublic,
  registryDefaults,
  resolveConfig,
  validateLanguageGraph,
  validateProvider,
  validateReleaseContent,
  revisionChecksum,
  revisionRowId,
  type LanguageRecord,
  type ProviderRecord,
  type ReleaseContent,
  type ReleaseSource,
} from "@arthaveda/core";

const language = (code: string, extra: Partial<LanguageRecord> = {}): LanguageRecord => ({
  code,
  englishName: "Name",
  nativeName: "Name",
  script: "Latn",
  direction: "ltr",
  fontKey: "noto-sans",
  status: "enabled",
  sortOrder: 0,
  rev: 0,
  ...extra,
});

const source = (
  scope: ReleaseSource["scope"],
  scopeId: string,
  key: string,
  value: unknown,
  isPublic = false,
): ReleaseSource => ({
  id: revisionRowId(scope, scopeId, key, 1),
  scope,
  scopeId,
  key,
  version: 1,
  checksum: revisionChecksum({ scope, scopeId, key, version: 1, value, isPublic }),
  isPublic,
  value,
});

const content = (overrides: Partial<ReleaseContent> = {}): ReleaseContent => ({
  schema: RELEASE_SCHEMA_VERSION,
  mark: "test",
  categories: [],
  pages: [],
  defaults: registryDefaults(),
  sources: [],
  flags: [],
  languages: [language("en")],
  providers: [],
  products: [
    {
      id: "p1",
      status: "active",
      publishedVersionId: "v1",
      slug: "one",
      kind: "birth_report",
      sortOrder: 0,
    },
  ],
  productVersions: [
    {
      id: "v1",
      productId: "p1",
      version: 1,
      checksum: "c".repeat(64),
      priceMinor: 0,
      currency: "INR",
      languageCodes: ["en"],
    },
  ],
  ...overrides,
});

const provider: ProviderRecord = {
  providerKey: "gemini",
  kind: "ai",
  adapterKey: "mock-gemini",
  mode: "mock",
  secretRef: "GEMINI_API_KEY",
  config: { timeoutMs: 1000 },
  spendCeilingMicros: 0,
  currency: "INR",
  rev: 0,
};

describe("configuration registry", () => {
  it("accepts every code default at each of its scopes", () => {
    for (const def of CONFIG_KEYS) {
      for (const scope of def.scopes) {
        expect(parseSetting(def.key, scope, def.defaultValue)).toEqual(def.defaultValue);
      }
    }
  });

  it.each([
    ["unknown.key", "global", "x"],
    ["config.release", "global", "x"],
    ["spend.policy", "product", {}],
    ["site.notice", "system", "x"],
  ])("refuses key %s at scope %s", (key, scope, value) => {
    expect(() => parseSetting(key, scope, value)).toThrow(/Invalid configuration/);
  });

  it.each([
    "<script>alert(1)</script>",
    "javascript:alert(1)",
    "${process.env.SECRET}",
    "{{ constructor }}",
    "`rm`",
    "line\u0000break",
    "Bearer abcdefgh12345678",
    "owner@example.com",
    "x".repeat(501),
  ])("refuses unsafe or oversized text %#", (value) => {
    expect(() => parseSetting("site.notice", "global", value)).toThrow(/Invalid configuration/);
  });

  it("refuses functions, class instances, unknown fields and prototype keys", () => {
    const bad: [string, unknown][] = [
      ["site.notice", () => "x"],
      ["language.policy", new Map()],
      ["language.policy", { default: "en", offered: ["en"], eval: "1" }],
      ["language.policy", JSON.parse('{"default":"en","offered":["en"],"__proto__":{}}')],
      ["report.rules", [{ field: "a", operator: "eval", value: 1 }]],
      ["report.rules", [{ field: "a.constructor", operator: "equals", value: 1 }]],
      ["report.renderer", "html-exec"],
    ];
    for (const [key, value] of bad) {
      expect(() => parseSetting(key, "global", value)).toThrow(/Invalid configuration/);
    }
  });

  it("validates currencies, limits, retry bounds, chapters and delivery rules", () => {
    const delivery = registryDefaults()["delivery.policy"] as Record<string, unknown>;
    const bad: [string, unknown][] = [
      ["commerce.currencies", { default: "EUR", supported: ["EUR"] }],
      ["commerce.currencies", { default: "USD", supported: ["INR"] }],
      ["commerce.maxPriceMinor", -1],
      ["commerce.maxPriceMinor", 1.5],
      ["limits.familyProfiles", 0],
      ["retry.jobs", { maxAttempts: 0, baseBackoffSeconds: 60, maxBackoffSeconds: 60 }],
      ["retry.jobs", { maxAttempts: 11, baseBackoffSeconds: 60, maxBackoffSeconds: 60 }],
      ["retry.jobs", { maxAttempts: 2, baseBackoffSeconds: 600, maxBackoffSeconds: 60 }],
      ["report.chapters", []],
      ["report.chapters", ["summary", "summary"]],
      ["delivery.policy", { ...delivery, retentionDays: 0 }],
      ["delivery.policy", { ...delivery, primary: "sms" }],
      ["delivery.policy", { ...delivery, emailRequired: true }],
      ["delivery.policy", { ...delivery, paidFallback: true }],
    ];
    for (const [key, value] of bad) {
      expect(() => parseSetting(key, "global", value), key).toThrow(/Invalid configuration/);
    }
    expect(parseSetting("report.chapters", "product", ["b", "a"])).toEqual(["b", "a"]);
  });

  it("refuses unregistered adapters, live mode, spend and unknown secret names", () => {
    expect(() => validateProvider(provider)).not.toThrow();
    const bad: Partial<ProviderRecord>[] = [
      { adapterKey: "mock-astrology" },
      { adapterKey: "openai" },
      { mode: "live" },
      { spendCeilingMicros: 1 },
      { secretRef: "APPWRITE_API_KEY" },
      { secretRef: "sk-realvalue1234567890" },
      { config: { command: "sh" } },
    ];
    for (const change of bad) {
      expect(() => validateProvider({ ...provider, ...change })).toThrow(/Invalid configuration/);
    }
  });

  it("refuses missing fallbacks and fallback cycles", () => {
    expect(() =>
      validateLanguageGraph([language("en"), language("hi", { fallbackCode: "en" })]),
    ).not.toThrow();
    for (const bad of [
      [language("en", { fallbackCode: "en" })],
      [language("en", { fallbackCode: "hi" }), language("hi", { fallbackCode: "en" })],
      [language("en", { fallbackCode: "mr" })],
    ]) {
      expect(() => validateLanguageGraph(bad)).toThrow(/fallback/);
    }
  });
});

describe("precedence, mandatory limits and projection", () => {
  const layered = content({
    sources: [
      source("product_version", "v1", "site.notice", "version", true),
      source("global", "*", "site.notice", "global", true),
      source("product", "p1", "site.notice", "product", true),
    ],
  });

  it("applies defaults, global, product, then published product version", () => {
    expect(resolveConfig(content()).values["site.notice"]).toBe("");
    expect(resolveConfig(layered).values["site.notice"]).toBe("global");
    expect(resolveConfig(layered, { productId: "p1" }).values["site.notice"]).toBe("product");
    expect(
      resolveConfig(layered, { productId: "p1", productVersionId: "v1" }).values["site.notice"],
    ).toBe("version");
    // An unpublished version has no layer, and another product's version is ignored.
    expect(
      resolveConfig(layered, { productId: "p1", productVersionId: "v9" }).values["site.notice"],
    ).toBe("product");
    expect(
      resolveConfig(layered, { productId: "p2", productVersionId: "v1" }).values["site.notice"],
    ).toBe("global");
  });

  it("overrides unsafe values that were written around validation", () => {
    const unsafe = content({
      sources: [
        source("global", "*", "spend.policy", { paidAiEnabled: true, ceilingMicros: 9 }),
        source("global", "*", "privacy.policy", { birthDataInAiPrompts: true }),
        source("product", "p1", "delivery.policy", { emailRequired: true, paidFallback: true }),
      ],
    });
    const { values } = resolveConfig(unsafe, { productId: "p1" });
    expect(values["spend.policy"]).toMatchObject({ paidAiEnabled: false, ceilingMicros: 0 });
    expect(values["privacy.policy"]).toMatchObject({ birthDataInAiPrompts: false });
    expect(values["delivery.policy"]).toMatchObject({
      emailRequired: false,
      paidFallback: false,
      websiteDownload: true,
    });
    expect(() => validateReleaseContent(unsafe)).toThrow(/Invalid configuration/);
  });

  it("publishes a value only with both registry approval and isPublic", () => {
    const view = projectPublic(
      content({
        sources: [
          source("global", "*", "site.notice", "shown", true),
          source("global", "*", "report.chapters", ["summary"], true),
          source("global", "*", "language.policy", { default: "en", offered: ["en"] }, false),
        ],
      }),
    );
    expect(view).toEqual({ "site.notice": "shown" });
  });

  it("does not fall back to a lower public value when the winner is private", () => {
    const view = projectPublic(
      content({
        sources: [
          source("global", "*", "site.notice", "public", true),
          source("product", "p1", "site.notice", "private", false),
        ],
      }),
      { productId: "p1" },
    );
    expect(view).toEqual({});
  });

  it("validates cross-field dependencies of each published product version", () => {
    expect(() => validateReleaseContent(content())).not.toThrow();
    const version = content().productVersions[0]!;
    const bad = [
      content({ productVersions: [{ ...version, currency: "USD" }] }),
      content({ productVersions: [{ ...version, priceMinor: 1 }] }),
      content({
        languages: [language("en"), language("hi")],
        productVersions: [{ ...version, languageCodes: ["hi"] }],
      }),
      content({ languages: [language("en", { status: "in_review" })] }),
      content({ sources: [source("product", "missing", "site.notice", "x")] }),
      content({ sources: [source("product_version", "v9", "site.notice", "x")] }),
    ];
    for (const item of bad) {
      expect(() => validateReleaseContent(item)).toThrow(/Invalid configuration/);
    }
  });
});
