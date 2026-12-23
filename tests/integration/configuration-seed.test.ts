import { describe, expect, it } from "vitest";
import { MemoryRowStore, languageRowId } from "@arthaveda/database";
import {
  loadConfigurationSeed,
  seedConfiguration,
  validateConfigurationSeed,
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
