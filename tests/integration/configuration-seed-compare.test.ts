import { describe, expect, it } from "vitest";
import { languageRowId, providerRowId } from "@arthaveda/database";
import { loadConfigurationSeed, seedConfiguration } from "@arthaveda/infrastructure";
import { actorId, fixture } from "./config-fixture.ts";

describe("configuration seed comparison", () => {
  it("preserves an operator-added field the seed lacks, without writing", async () => {
    const { store } = await fixture({ publishSeed: false });
    const seed = loadConfigurationSeed();
    // The seed drops meta-capi's secretRef, while the operator's row still has one.
    const seedWithoutRef = {
      ...seed,
      providers: seed.providers.map((p) => {
        if (p.providerKey !== "meta-capi") return p;
        const { secretRef: _secretRef, ...rest } = p;
        void _secretRef;
        return rest;
      }),
    };
    const writes = store.writeCount;
    const result = await seedConfiguration(store, seedWithoutRef);
    expect(result.preserved).toEqual(["provider:meta-capi"]);
    expect(result.unchanged).not.toContain("provider:meta-capi");
    expect(result.created).toEqual([]);
    expect((await store.get("service_providers", providerRowId("meta-capi")))?.secretRef).toBe(
      "META_CAPI_ACCESS_TOKEN",
    );
    expect(store.writeCount).toBe(writes);
  });

  it("preserves an operator-removed fallbackCode the seed has, without writing", async () => {
    const { store, repo } = await fixture({ publishSeed: false });
    const hi = loadConfigurationSeed().languages.find((l) => l.code === "hi")!;
    const { fallbackCode: _fallbackCode, ...withoutFallback } = hi;
    void _fallbackCode;
    await repo.setLanguage(withoutFallback, { expectedRev: 0 });
    const writes = store.writeCount;
    const result = await seedConfiguration(store);
    expect(result.preserved).toEqual(["language:hi"]);
    expect(result.unchanged).not.toContain("language:hi");
    expect(result.created).toEqual([]);
    expect((await store.get("languages", languageRowId("hi")))?.fallbackCode).toBeNull();
    expect(store.writeCount).toBe(writes);
  });

  it("reports identical content with a higher rev and different updatedBy as unchanged", async () => {
    const { store, repo } = await fixture({ publishSeed: false });
    await repo.setFlag(
      { flagKey: "ai.writing", scope: "global", scopeId: "*", isEnabled: false },
      { expectedRev: 0, actorId },
    );
    const writes = store.writeCount;
    const result = await seedConfiguration(store);
    expect(result.unchanged).toContain("flag:ai.writing:global:*");
    expect(result.preserved).toEqual([]);
    expect(result.created).toEqual([]);
    expect(store.writeCount).toBe(writes);
  });
});
