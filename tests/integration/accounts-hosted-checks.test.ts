/** The hosted account checks, run here against the in-memory store only. */
import { describe, expect, it } from "vitest";
import type { MemoryRowStore, RowStore } from "@arthaveda/database";
import { isAccountTable, runAccountChecks } from "../../scripts/accounts-hosted-checks.ts";
import {
  removeRows,
  type MadeRow,
  type OutsiderProbe,
} from "../../scripts/checkout-hosted-checks.ts";
import { Customer, accountsFixture } from "./accounts-fixture.ts";

const refuse = async () => {
  throw { code: 401, type: "user_unauthorized" };
};
const closed: OutsiderProbe = { getRow: refuse, listRows: refuse, createRow: refuse };

async function setup(wrap: (store: MemoryRowStore) => RowStore = (store) => store) {
  const f = await accountsFixture();
  // Somebody's account and order that were there before.
  const there = new Customer(f);
  await there.join();
  await there.order();
  const before = f.store.snapshot().tables;
  const made: MadeRow[] = [];
  const run = (outsider = closed) =>
    runAccountChecks({
      rows: wrap(f.store),
      outsider,
      onRow: (row) => void made.push(row),
    });
  return { f, before, made, run };
}

describe("hosted account checks", () => {
  it("pass on a working store, touch nothing else and note every row", async () => {
    const { f, before, made, run } = await setup();
    const { results } = await run();
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results).toHaveLength(10);
    const tables = structuredClone(f.store.snapshot().tables) as Record<string, object>;
    const { left } = await removeRows(made, async ({ table, rowId }) => {
      const saved = tables[table] as Record<string, unknown>;
      // Rows strangers tried to add, and those of a request that lost a race, were never saved.
      if (!(rowId in saved)) throw { code: 404 };
      delete saved[rowId];
    });
    expect(left).toEqual([]);
    for (const [name, rows] of Object.entries(tables)) {
      if (name !== "audit_logs") expect(rows, name).toEqual(before[name as never] ?? {});
    }
  });

  it("fail when strangers can read, or when changes do not guard the account", async () => {
    const open = await setup();
    const reading = await open.run({ ...closed, listRows: async () => ({ rows: [] }) });
    expect(reading.results.filter((r) => !r.ok)).toEqual([
      expect.objectContaining({ id: "H2", reason: "list:signin_challenges:allowed" }),
    ]);
    const loose = await setup((store) => ({
      get: (table, id) => store.get(table, id),
      list: (table, query) => store.list(table, query),
      commit: (ops) => store.commit(ops.filter((op) => op.table !== "customer_access")),
    }));
    expect((await loose.run()).results[0]).toMatchObject({ id: "H1", ok: false });
  });

  it("allow only the three new tables to be added", () => {
    expect(["table:customer_access", "index:account_orders.x"].every(isAccountTable)).toBe(true);
    for (const key of ["table:customers", "table:orders", "bucket:x", "table:customer_access2"]) {
      expect(isAccountTable(key)).toBe(false);
    }
  });
});
