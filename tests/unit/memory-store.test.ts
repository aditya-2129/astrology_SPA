import { describe, expect, it } from "vitest";
import { StoreError } from "@arthaveda/core";
import { MemoryRowStore } from "@arthaveda/database";

const NOW = "2026-12-23T12:00:00.000Z";

describe("MemoryRowStore (T-C1, T-C2)", () => {
  it("enforces required fields, types, bounds, defaults, and unique indexes (T-C1)", async () => {
    const store = new MemoryRowStore({ now: () => NOW });

    // Missing required field
    await expect(
      store.commit([
        {
          kind: "create",
          table: "products",
          rowId: "prod_1",
          data: { slug: "dhan-yog" },
        },
      ]),
    ).rejects.toMatchObject({ code: "invalid" });

    // Out-of-bounds integer
    await expect(
      store.commit([
        {
          kind: "create",
          table: "products",
          rowId: "prod_2",
          data: {
            slug: "dhan-yog",
            sku: "DHAN-YOG",
            kind: "birth_report",
            status: "draft",
            sortOrder: 10000,
            rev: 0,
          },
        },
      ]),
    ).rejects.toMatchObject({ code: "invalid" });

    // Invalid enum value
    await expect(
      store.commit([
        {
          kind: "create",
          table: "products",
          rowId: "prod_3",
          data: {
            slug: "dhan-yog",
            sku: "DHAN-YOG",
            kind: "invalid_kind",
            status: "draft",
            rev: 0,
          },
        },
      ]),
    ).rejects.toMatchObject({ code: "invalid" });

    // Valid create applies default sortOrder = 0
    await store.commit([
      {
        kind: "create",
        table: "products",
        rowId: "prod_1",
        data: {
          slug: "dhan-yog",
          sku: "DHAN-YOG",
          kind: "birth_report",
          status: "draft",
          rev: 0,
        },
      },
    ]);
    const saved = await store.get("products", "prod_1");
    expect(saved?.sortOrder).toBe(0);

    // Duplicate row ID and duplicate unique index share code "conflict"
    await expect(
      store.commit([
        {
          kind: "create",
          table: "products",
          rowId: "prod_1",
          data: {
            slug: "other",
            sku: "OTHER",
            kind: "birth_report",
            status: "draft",
            rev: 0,
          },
        },
      ]),
    ).rejects.toMatchObject({ code: "conflict" });

    await expect(
      store.commit([
        {
          kind: "create",
          table: "products",
          rowId: "prod_2",
          data: {
            slug: "dhan-yog",
            sku: "DIFFERENT",
            kind: "birth_report",
            status: "draft",
            rev: 0,
          },
        },
      ]),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("rolls back the entire commit on failure at any position (T-C2)", async () => {
    const store = new MemoryRowStore({ now: () => NOW });

    // Fail at position 2 (duplicate unique index)
    let caught: unknown;
    try {
      await store.commit([
        {
          kind: "create",
          table: "products",
          rowId: "prod_a",
          data: {
            slug: "slug-a",
            sku: "SKU-A",
            kind: "birth_report",
            status: "draft",
            rev: 0,
          },
        },
        {
          kind: "create",
          table: "products",
          rowId: "prod_b",
          data: {
            slug: "slug-b",
            sku: "SKU-A",
            kind: "birth_report",
            status: "draft",
            rev: 0,
          },
        },
      ]);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(StoreError);
    expect((caught as StoreError).code).toBe("conflict");
    expect(await store.get("products", "prod_a")).toBeNull();
    expect(await store.get("products", "prod_b")).toBeNull();
    expect(store.writeCount).toBe(0);

    // Fail at position 3 (bounded increment limit)
    await store.commit([
      {
        kind: "create",
        table: "products",
        rowId: "prod_seed",
        data: {
          slug: "slug-seed",
          sku: "SKU-SEED",
          kind: "birth_report",
          status: "draft",
          rev: 0,
        },
      },
    ]);
    await expect(
      store.commit([
        {
          kind: "create",
          table: "products",
          rowId: "prod_c",
          data: {
            slug: "slug-c",
            sku: "SKU-C",
            kind: "birth_report",
            status: "draft",
            rev: 0,
          },
        },
        { kind: "update", table: "products", rowId: "prod_seed", data: { status: "paused" } },
        {
          kind: "increment",
          table: "products",
          rowId: "prod_seed",
          column: "rev",
          by: 2,
          max: 1,
        },
      ]),
    ).rejects.toMatchObject({ code: "limit" });

    expect(await store.get("products", "prod_c")).toBeNull();
    expect((await store.get("products", "prod_seed"))?.status).toBe("draft");
    expect((await store.get("products", "prod_seed"))?.rev).toBe(0);
  });

  it("rejects commits over 100 operations", async () => {
    const store = new MemoryRowStore({ now: () => NOW });
    const ops = Array.from({ length: 101 }, (_, i) => ({
      kind: "create" as const,
      table: "usage_counters" as const,
      rowId: `ctr_${i}`,
      data: {
        counterKey: `m:${i}`,
        metric: "m",
        unit: "count",
        periodStart: NOW,
        periodEnd: NOW,
        hardLimit: 10,
        consumed: 0,
      },
    }));
    await expect(store.commit(ops)).rejects.toMatchObject({ code: "invalid" });
    expect(store.writeCount).toBe(0);
  });

  it("rejects increment/decrement by less than 1 (C1)", async () => {
    const store = new MemoryRowStore({ now: () => NOW });
    await store.commit([
      {
        kind: "create",
        table: "usage_counters",
        rowId: "ctr_by",
        data: {
          counterKey: "by:1",
          metric: "by",
          unit: "count",
          periodStart: NOW,
          periodEnd: NOW,
          hardLimit: 10,
          consumed: 5,
        },
      },
    ]);
    await expect(
      store.commit([
        {
          kind: "increment",
          table: "usage_counters",
          rowId: "ctr_by",
          column: "consumed",
          by: 0,
          max: 10,
        },
      ]),
    ).rejects.toMatchObject({ code: "invalid" });
    await expect(
      store.commit([
        {
          kind: "decrement",
          table: "usage_counters",
          rowId: "ctr_by",
          column: "consumed",
          by: 0,
          min: 0,
        },
      ]),
    ).rejects.toMatchObject({ code: "invalid" });
  });
});
