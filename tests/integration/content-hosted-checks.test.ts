/** The hosted checks of Phase 09, run here against the in-memory store only. */
import { describe, expect, it } from "vitest";
import { readContentFiles } from "@arthaveda/infrastructure";
import type { MemoryRowStore, RowStore } from "@arthaveda/database";
import {
  removeRows,
  type MadeRow,
  type OutsiderProbe,
} from "../../scripts/checkout-hosted-checks.ts";
import {
  isContentTable,
  runContentChecks,
  runFullSizeChecks,
} from "../../scripts/content-hosted-checks.ts";
import { astrologyFixture } from "./astrology-fixture.ts";
import { publishedContent } from "./content-store-fixture.ts";

const refuse = async () => {
  throw { code: 401, type: "user_unauthorized" };
};
const closed: OutsiderProbe = { getRow: refuse, listRows: refuse, createRow: refuse };

async function setup(wrap: (store: MemoryRowStore) => RowStore = (store) => store) {
  const f = astrologyFixture();
  // Content and work that were there before.
  await publishedContent(f.store, "dhan-yog");
  await f.claimed();
  const before = f.store.snapshot().tables;
  const made: MadeRow[] = [];
  const run = (outsider = closed) =>
    runContentChecks({
      rows: wrap(f.store),
      outsider,
      onRow: (row) => void made.push(row),
      content: readContentFiles(),
    });
  return { f, before, made, run };
}

const CHECK = {
  checker: "ai",
  checkedAt: "2026-12-25",
  verdict: "pass",
  note: "Made up for this test.",
};

describe("hosted checks of content", () => {
  it("pass on a working store, touch nothing else and note every row", async () => {
    const { f, before, made, run } = await setup();
    const { results, measured } = await run();
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results).toHaveLength(10);
    // The full second set: about 6,000 reads and 3,300 writes.
    expect(measured.reads! + measured.sharedReads!).toBeLessThan(7_000);
    expect(measured.writes! + measured.sharedWrites!).toBeLessThan(3_600);
    const tables = structuredClone(f.store.snapshot().tables) as Record<
      string,
      Record<string, unknown>
    >;
    const { left } = await removeRows(made, async ({ table, rowId }) => {
      if (!tables[table]?.[rowId]) throw { code: 404 };
      delete tables[table]![rowId];
    });
    expect(left).toEqual([]);
    for (const [name, rows] of Object.entries(tables)) {
      if (name !== "audit_logs") expect(rows, name).toEqual(before[name as never] ?? {});
    }
  });

  it("try the second set at its full size, and note every row", async () => {
    const f = astrologyFixture();
    await publishedContent(f.store, "dhan-yog");
    const before = f.store.snapshot().tables;
    const made: MadeRow[] = [];
    const { results, measured } = await runFullSizeChecks({
      rows: f.store,
      outsider: closed,
      onRow: (row) => void made.push(row),
      content: readContentFiles().map((item) => ({ check: CHECK, ...item })),
    });
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results).toHaveLength(5);
    expect(measured.writes).toBeLessThan(2_000);
    const noted = new Set(made.map(({ table, rowId }) => `${table}/${rowId}`));
    for (const [name, rows] of Object.entries(f.store.snapshot().tables)) {
      for (const [id, row] of Object.entries(rows ?? {})) {
        if (noted.has(`${name}/${id}`)) continue;
        expect(row, name).toEqual((before[name as never] as Record<string, unknown>)[id]);
      }
    }
  });

  it("fail when strangers can read", async () => {
    const { run } = await setup();
    const { results } = await run({ ...closed, listRows: async () => ({ rows: [] }) });
    expect(results.filter((r) => !r.ok)).toEqual([
      expect.objectContaining({ id: "K1", reason: "list:interpretation_rules:allowed" }),
    ]);
  });

  it("remove settings only when they are private rows of content", async () => {
    const removed: string[] = [];
    const { left } = await removeRows(
      [
        { table: "settings", rowId: "cnt_1" },
        { table: "settings", rowId: "set_1" },
      ],
      async ({ rowId }) => void removed.push(rowId),
    );
    expect([removed, left.map((row) => row.rowId)]).toEqual([["cnt_1"], ["set_1"]]);
    expect(
      ["table:knowledge_library", "column:interpretation_rules.rev"].every(isContentTable),
    ).toBe(true);
    expect(isContentTable("table:settings")).toBe(false);
  });
});
