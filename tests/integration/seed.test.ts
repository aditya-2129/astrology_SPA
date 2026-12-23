import { describe, expect, it } from "vitest";
import { MemoryRowStore, SYNTHETIC_COUNTER_ID, SYNTHETIC_PRODUCT_ID } from "@arthaveda/database";
import { seedSyntheticFixtures } from "@arthaveda/infrastructure";

describe("synthetic seeding (T-E19)", () => {
  it("creates once, does nothing on repeat, and reports differing row without overwriting", async () => {
    const store = new MemoryRowStore({ now: () => "2026-12-23T12:00:00.000Z" });

    const first = await seedSyntheticFixtures(store);
    expect(first.created).toHaveLength(3);
    expect(first.conflicts).toEqual([]);
    const writesAfterFirst = store.writeCount;

    const second = await seedSyntheticFixtures(store);
    expect(second.created).toEqual([]);
    expect(second.unchanged).toHaveLength(3);
    expect(second.conflicts).toEqual([]);
    expect(store.writeCount).toBe(writesAfterFirst);

    // Normal usage increments counter consumed; repeat seed ignores consumed (C7).
    await store.commit([
      {
        kind: "increment",
        table: "usage_counters",
        rowId: SYNTHETIC_COUNTER_ID,
        column: "consumed",
        by: 3,
        max: 100,
      },
    ]);
    const afterConsume = await seedSyntheticFixtures(store);
    expect(afterConsume.conflicts).toEqual([]);
    expect(afterConsume.unchanged).toHaveLength(3);

    // Mutate existing product row; seed must report conflict and NOT overwrite it.
    await store.commit([
      {
        kind: "update",
        table: "products",
        rowId: SYNTHETIC_PRODUCT_ID,
        data: { status: "paused" },
      },
    ]);
    const third = await seedSyntheticFixtures(store);
    expect(third.conflicts).toHaveLength(1);
    expect(third.conflicts[0]?.rowId).toBe(SYNTHETIC_PRODUCT_ID);
    expect((await store.get("products", SYNTHETIC_PRODUCT_ID))?.status).toBe("paused");
  });
});
