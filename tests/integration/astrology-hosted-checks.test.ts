/** The hosted calculation checks, run here against the in-memory store only. */
import { describe, expect, it } from "vitest";
import { MemoryRowStore, type RowStore } from "@arthaveda/database";
import { isCalculationTable, runCalculationChecks } from "../../scripts/astrology-hosted-checks.ts";
import {
  removeRows,
  type MadeRow,
  type OutsiderProbe,
} from "../../scripts/checkout-hosted-checks.ts";
import { astrologyFixture } from "./astrology-fixture.ts";
import { quickPdf } from "./pdf-fixture.ts";
import { firstContent } from "./content-store-fixture.ts";

const refuse = async () => {
  throw { code: 401, type: "user_unauthorized" };
};
const closed: OutsiderProbe = { getRow: refuse, listRows: refuse, createRow: refuse };

async function setup(wrap: (store: MemoryRowStore) => RowStore = (store) => store) {
  const f = astrologyFixture();
  // Work that was there before, waiting and in progress.
  await f.claimed();
  await f.claimed();
  const before = f.store.snapshot().tables;
  const made: MadeRow[] = [];
  const run = (outsider = closed) =>
    runCalculationChecks({
      rows: wrap(f.store),
      content: firstContent(),
      outsider,
      onRow: (row) => void made.push(row),
      maker: quickPdf(),
    });
  return { f, before, made, run };
}

describe("hosted calculation checks", () => {
  it("pass on a working store, touch nothing else and note every row", async () => {
    const { f, before, made, run } = await setup();
    const { results, measured } = await run();
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.map((r) => r.id)).toEqual(["G1", "G2", "G3", "G4", "G5", "G6"]);
    expect(measured.writesPerReport).toBeGreaterThan(80);

    const tables = structuredClone(f.store.snapshot().tables) as Record<
      string,
      Record<string, unknown>
    >;
    const { removed, left } = await removeRows(made, async ({ table, rowId }) => {
      // Noted before saving: a stranger's row, or the one that lost the last ten paise.
      if (rowId.startsWith("chk_") || !tables[table]?.[rowId]) throw { code: 404 };
      delete tables[table]![rowId];
    });
    expect([removed, left]).toEqual([made.length, []]);
    for (const [name, rows] of Object.entries(tables)) {
      if (name !== "audit_logs") expect(rows, name).toEqual(before[name as never] ?? {});
    }
  });

  it("fail when strangers can read or when a limit is not enforced", async () => {
    const open = await setup();
    const reading = await open.run({ ...closed, listRows: async () => ({ rows: [] }) });
    expect(reading.results.filter((r) => !r.ok)).toEqual([
      expect.objectContaining({ id: "G1", reason: "list:astrology_endpoints:allowed" }),
    ]);

    const loose = await setup((store) => ({
      get: (table, id) => store.get(table, id),
      list: (table, query) => store.list(table, query),
      commit: (ops) =>
        store.commit(
          ops.map((op) => (op.kind === "increment" ? { ...op, max: Number.MAX_SAFE_INTEGER } : op)),
        ),
    }));
    const failed = (await loose.run()).results.filter((r) => !r.ok).map((r) => r.id);
    expect(failed).toContain("G4");
  });

  it("allow only the four new tables to be added", () => {
    expect(
      ["table:provider_usage", "column:calculation_cache.mode"].every(isCalculationTable),
    ).toBe(true);
    for (const key of ["table:orders", "table:provider_usage2", "bucket:x", "team:x"]) {
      expect(isCalculationTable(key)).toBe(false);
    }
  });
});
