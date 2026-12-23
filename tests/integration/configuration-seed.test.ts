import { describe, expect, it } from "vitest";
import { MemoryRowStore, SYNTHETIC_PRODUCT_ID, languageRowId } from "@arthaveda/database";
import {
  loadConfigurationSeed,
  seedConfiguration,
  validateConfigurationSeed,
  type ConfigurationSeed,
} from "@arthaveda/infrastructure";
import { actorId, fixture, reviewed } from "./config-fixture.ts";

describe("configuration seed", () => {
  it("validates the content file: English first, mock or disabled providers only", () => {
    const seed = loadConfigurationSeed();
    expect(() => validateConfigurationSeed(seed)).not.toThrow();
    const status = Object.fromEntries(seed.languages.map((l) => [l.code, l.status]));
    expect(status).toEqual({
      en: "enabled",
      hi: "in_review",
      mr: "disabled",
      gu: "disabled",
      pa: "disabled",
      bn: "disabled",
      ta: "disabled",
      te: "disabled",
      kn: "disabled",
    });
    expect(seed.providers.every((p) => p.mode === "mock" || p.mode === "disabled")).toBe(true);
    expect(seed.providers.every((p) => p.spendCeilingMicros === 0)).toBe(true);
  });

  it("writes nothing when any entry is invalid", async () => {
    const store = new MemoryRowStore();
    const seed = loadConfigurationSeed();
    await expect(
      seedConfiguration(store, {
        ...seed,
        settings: [...seed.settings, { key: "spend.policy", value: {}, isPublic: false }],
      }),
    ).rejects.toMatchObject({ code: "invalid" });
    expect(store.writeCount).toBe(0);
  });

  it("is idempotent and preserves customisations", async () => {
    const { store, repo, seeded } = await fixture({ publishSeed: false });
    const writes = store.writeCount;
    const again = await seedConfiguration(store);
    expect(again.created).toEqual([]);
    expect(again.preserved).toEqual([]);
    expect([...again.awaitingPublish].sort()).toEqual([...seeded.awaitingPublish].sort());
    expect(store.writeCount).toBe(writes);

    await repo.setLanguage(
      { ...loadConfigurationSeed().languages[1]!, status: "enabled" },
      { expectedRev: 0 },
    );
    await repo.setFlag(
      { flagKey: "ai.writing", scope: "global", scopeId: "*", isEnabled: true },
      { expectedRev: 0, actorId },
    );
    await reviewed(repo, "limits.familyProfiles", 9);
    const after = store.writeCount;
    const result = await seedConfiguration(store);
    expect(result.preserved.sort()).toEqual([
      "flag:ai.writing:global:*",
      "language:hi",
      "setting:limits.familyProfiles",
    ]);
    expect((await store.get("languages", languageRowId("hi")))?.status).toBe("enabled");
    expect(store.writeCount).toBe(after);
  });
});

type Entry = Record<string, unknown>;
type Mutable = Record<keyof ConfigurationSeed, Entry[]>;
const damaged = (change: (seed: Mutable) => void) => {
  const seed = structuredClone(loadConfigurationSeed()) as unknown as Mutable;
  change(seed);
  return seed as unknown as ConfigurationSeed;
};

/** Each fault sits in the last section or entry, so earlier entries would be written first. */
const invalidSeeds: [string, (seed: Mutable) => void][] = [
  ["a repeated language", (s) => s.languages.push(s.languages[0]!)],
  ["a missing fallback", (s) => (s.languages.at(-1)!.fallbackCode = "fr")],
  ["a fallback cycle", (s) => (s.languages[0]!.fallbackCode = "kn")],
  ["a fallback listed after its dependant", (s) => s.languages.reverse()],
  ["a repeated flag", (s) => s.flags.push({ ...s.flags[0], isEnabled: false })],
  [
    "a flag for an unknown language",
    (s) => s.flags.push({ ...s.flags[0], scope: "language", scopeId: "fr" }),
  ],
  [
    "a flag for an unknown product",
    (s) => s.flags.push({ ...s.flags[0], scope: "product", scopeId: "missing" }),
  ],
  ["a repeated provider", (s) => s.providers.push({ ...s.providers[0], mode: "disabled" })],
  ["a live provider", (s) => (s.providers.at(-1)!.mode = "live")],
  ["an unknown secret name", (s) => (s.providers.at(-1)!.secretRef = "OTHER_KEY")],
  ["an unknown provider field", (s) => (s.providers.at(-1)!.apiKey = "x")],
  ["a repeated setting", (s) => s.settings.push(s.settings[0]!)],
  ["an unknown setting", (s) => s.settings.push({ key: "a.b", value: 1, isPublic: false })],
  ["a private setting marked public", (s) => (s.settings.at(-1)!.isPublic = true)],
  ["a missing visibility", (s) => delete s.settings.at(-1)!.isPublic],
  ["a setting scope", (s) => (s.settings.at(-1)!.scope = "product")],
  [
    "an offered language the seed leaves disabled",
    (s) =>
      (s.settings.find((x) => x.key === "language.policy")!.value = {
        default: "en",
        offered: ["en", "mr"],
      }),
  ],
  ["an unknown section", (s) => ((s as unknown as Entry).extra = [])],
];

describe("configuration seed preflight", () => {
  it.each(invalidSeeds)("rejects %s and writes nothing", async (_name, change) => {
    const store = new MemoryRowStore();
    await expect(seedConfiguration(store, damaged(change))).rejects.toMatchObject({
      code: "invalid",
    });
    expect(store.writeCount).toBe(0);
  });

  it("refuses a seed that would close a cycle with an existing row", async () => {
    const { store } = await fixture({ publishSeed: false });
    // Written around the workflow: English now points at a language that does not exist yet.
    await store.commit([
      {
        kind: "update",
        table: "languages",
        rowId: languageRowId("en"),
        data: { fallbackCode: "sa" },
      },
    ]);
    const writes = store.writeCount;
    const seed = damaged((s) =>
      s.languages.push({ ...s.languages[0], code: "sa", fallbackCode: "en" }),
    );
    expect(() => validateConfigurationSeed(seed)).not.toThrow();
    await expect(seedConfiguration(store, seed)).rejects.toMatchObject({ code: "invalid" });
    expect(store.writeCount).toBe(writes);
  });

  it("reads and verifies existing revisions before writing anything", async () => {
    const { store } = await fixture({ publishSeed: false });
    const row = (await store.list("settings", { limit: 100 })).find(
      (r) => r.settingKey === "privacy.policy",
    )!;
    await store.commit([
      { kind: "update", table: "settings", rowId: row.$id, data: { checksum: "0".repeat(64) } },
    ]);
    const writes = store.writeCount;
    const seed = damaged((s) => s.flags.push({ ...s.flags[0], scope: "language", scopeId: "en" }));
    await expect(seedConfiguration(store, seed)).rejects.toMatchObject({
      detailCode: "config_corrupt",
    });
    expect(store.writeCount).toBe(writes);
  });

  it("creates the expected rows, and a rerun completes a seed cut short by the store", async () => {
    const seed = loadConfigurationSeed();
    const expected =
      seed.languages.length + seed.flags.length + seed.providers.length + seed.settings.length;
    const clean = await seedConfiguration(new MemoryRowStore(), seed);
    expect(clean.created).toHaveLength(expected);
    expect(clean.awaitingPublish).toHaveLength(seed.settings.length);

    const store = new MemoryRowStore({ faultPlan: [{ commitNumber: 12, phase: "before" }] });
    await expect(seedConfiguration(store, seed)).rejects.toMatchObject({ code: "unavailable" });
    expect(store.writeCount).toBeGreaterThan(0);
    const resumed = await seedConfiguration(store, seed);
    expect(resumed.preserved).toEqual([]);
    expect(resumed.created.length + resumed.unchanged.length).toBe(expected);
    expect((await seedConfiguration(store, seed)).created).toEqual([]);
  });
});

describe("configuration seed against damaged existing rows", () => {
  it.each<["languages" | "service_providers" | "feature_flags", string, Entry]>([
    ["languages", "en", { fallbackCode: "hi" }],
    ["service_providers", "gemini", { mode: "live" }],
    ["feature_flags", "ai.writing", { flagKey: "unknown.flag" }],
  ])("writes nothing when an existing %s row is invalid", async (table, key, data) => {
    const { store } = await fixture({ publishSeed: false });
    const row = (await store.list(table, { limit: 100 })).find((r) =>
      [r.code, r.providerKey, r.flagKey].includes(key),
    )!;
    await store.commit([{ kind: "update", table, rowId: row.$id, data: data as never }]);
    const writes = store.writeCount;
    // Something new remains to be written, and every seeded language already exists.
    const seed = damaged((s) => s.flags.push({ ...s.flags[0]!, scope: "language", scopeId: "en" }));
    await expect(seedConfiguration(store, seed)).rejects.toMatchObject({ code: "invalid" });
    expect(store.writeCount).toBe(writes);
  });
});

describe("configuration seed product flags", () => {
  it("refuses a flag for a retired product", async () => {
    const { store } = await fixture({ publishSeed: false });
    await store.commit([
      {
        kind: "update",
        table: "products",
        rowId: SYNTHETIC_PRODUCT_ID,
        data: { status: "retired" },
      },
    ]);
    const writes = store.writeCount;
    const seed = damaged((s) =>
      s.flags.push({ ...s.flags[0]!, scope: "product", scopeId: SYNTHETIC_PRODUCT_ID }),
    );
    await expect(seedConfiguration(store, seed)).rejects.toMatchObject({ code: "invalid" });
    expect(store.writeCount).toBe(writes);
  });
});
