/** The hosted checkout checks, run here against the in-memory store only. */
import { describe, expect, it } from "vitest";
import { StoreError } from "@arthaveda/core";
import { MemoryRowStore, type RowStore } from "@arthaveda/database";
import {
  isNewTable,
  orderingProblem,
  removeRows,
  runCheckoutChecks,
  type MadeRow,
  type OutsiderProbe,
} from "../../scripts/checkout-hosted-checks.ts";
import { Shopper, checkoutFixture } from "./checkout-fixture.ts";

const refuse = async () => {
  throw { code: 401, type: "user_unauthorized" };
};
const closed: OutsiderProbe = { getRow: refuse, listRows: refuse, createRow: refuse };

async function setup(wrap: (store: MemoryRowStore) => RowStore = (store) => store) {
  const f = await checkoutFixture();
  // Someone else's order that was there before.
  await new Shopper(f).order();
  const before = f.store.snapshot().tables;
  const made: MadeRow[] = [];
  const run = (outsider = closed) =>
    runCheckoutChecks({
      rows: wrap(f.store),
      outsider,
      headStartMs: 0,
      onRow: (row) => void made.push(row),
    });
  return { f, before, made, run };
}

describe("hosted checkout checks", () => {
  it("pass on a working store, touch nothing else and note every row", async () => {
    const { f, before, made, run } = await setup();
    expect(await orderingProblem(f.store)).toBeNull();
    const { results, measured } = await run();
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.map((r) => r.id)).toEqual([
      "K1",
      "K2",
      "K3",
      "K4",
      "K5",
      "K6",
      "K7",
      "K8",
      "K10",
    ]);
    expect(measured.writesPerOrder).toBeGreaterThan(8);

    const state = f.store.snapshot();
    const tables = structuredClone(state.tables) as Record<string, Record<string, unknown>>;
    const { removed, left } = await removeRows(made, async ({ table, rowId }) => {
      // The rows strangers tried to add were noted, but never saved.
      if (rowId.startsWith("chk_")) throw { code: 404 };
      expect(tables[table]).toHaveProperty(rowId);
      delete tables[table]![rowId];
    });
    expect([removed, left]).toEqual([made.length, []]);
    for (const [name, rows] of Object.entries(tables)) {
      if (name !== "audit_logs") expect(rows, name).toEqual(before[name as never] ?? {});
    }
  });

  it("fail when strangers can read, and when a half-saved order is possible", async () => {
    const open = await setup();
    const reading = await open.run({ ...closed, listRows: async () => ({ rows: [] }) });
    expect(reading.results.filter((r) => !r.ok)).toEqual([
      expect.objectContaining({ id: "K4", reason: "list:customers:allowed" }),
    ]);

    const half = await setup((store) => ({
      get: (table, id) => store.get(table, id),
      list: (table, query) => store.list(table, query),
      commit: (ops) => store.commit(ops.filter((op) => op.table !== "birth_profiles")),
    }));
    expect((await half.run()).results[0]).toMatchObject({ id: "K1", ok: false });
  });

  it("report codes only", async () => {
    const { run } = await setup((store) => ({
      get: (table, id) => store.get(table, id),
      list: (table, query) => store.list(table, query),
      commit: async () => {
        throw new StoreError("invalid", "RAW provider text", "general_argument_invalid");
      },
    }));
    const { results } = await run();
    expect(results[0]!.reason).toContain("invalid/general_argument_invalid");
    expect(JSON.stringify(results)).not.toContain("RAW");
  });

  it("never remove rows of other tables, and keep what could not be removed", async () => {
    const audit: MadeRow = { table: "audit_logs", rowId: "a" };
    const [gone, stuck]: MadeRow[] = [
      { table: "orders", rowId: "gone" },
      { table: "orders", rowId: "stuck" },
    ];
    const asked: string[] = [];
    const result = await removeRows([audit, gone!, stuck!], async ({ rowId }) => {
      asked.push(rowId);
      throw { code: rowId === "gone" ? 404 : 500 };
    });
    expect(asked).toEqual(["gone", "stuck"]);
    expect(result).toEqual({ removed: 1, left: [audit, stuck] });
  });

  it("allow only the three new tables to be added", () => {
    expect(["table:customers", "column:consents.purpose"].every(isNewTable)).toBe(true);
    for (const key of ["table:orders", "table:customers2", "bucket:x", "database:arthaveda"]) {
      expect(isNewTable(key)).toBe(false);
    }
  });
});
