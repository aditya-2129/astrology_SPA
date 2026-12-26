/** The hosted checks of Phase 08, run here against the in-memory store only. */
import { describe, expect, it } from "vitest";
import { StoreError } from "@arthaveda/core";
import type { MemoryRowStore, RowStore } from "@arthaveda/database";
import { runBirthChecks } from "../../scripts/birth-hosted-checks.ts";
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
  // Work that was there before.
  await f.claimed();
  const before = f.store.snapshot().tables;
  const made: MadeRow[] = [];
  const run = (outsider = closed) =>
    runBirthChecks({
      rows: wrap(f.store),
      content: firstContent(),
      outsider,
      onRow: (row) => void made.push(row),
      maker: quickPdf(),
    });
  return { f, before, made, run };
}

describe("hosted checks of birth details", () => {
  it("pass on a working store, touch nothing else and note every row", async () => {
    const { f, before, made, run } = await setup();
    const { results } = await run();
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.map((r) => r.id).join()).toBe("H1,H2,H3,H4,H5,H6,H7,H8,H9");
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

  it("look again when one of their own reads is lost", async () => {
    let lost = 0;
    const { run } = await setup((store) => ({
      get: async (table, id) => {
        if (table === "customers" && lost < 3) {
          lost += 1;
          throw new StoreError("unknown_outcome", "lost");
        }
        return store.get(table, id);
      },
      list: (table, query) => store.list(table, query),
      commit: (ops) => store.commit(ops),
    }));
    const { results, measured } = await run();
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(measured.ownReadsRepeated).toBe(3);
  });

  it("fail when strangers can read, or when old details are not emptied", async () => {
    const open = await setup();
    const reading = await open.run({ ...closed, listRows: async () => ({ rows: [] }) });
    expect(reading.results.filter((r) => !r.ok)).toEqual([
      expect.objectContaining({ id: "H1", reason: "list:birth_profiles:allowed" }),
    ]);

    const keeping = await setup((store) => ({
      get: (table, id) => store.get(table, id),
      list: (table, query) => store.list(table, query),
      commit: (ops) =>
        store.commit(
          ops.map((op) => {
            if (op.kind !== "update" || op.table !== "birth_profiles") return op;
            const kept = Object.entries(op.data).filter(([name]) => name !== "subjectSealed");
            return { ...op, data: Object.fromEntries(kept) };
          }),
        ),
    }));
    const failed = (await keeping.run()).results.filter((r) => !r.ok).map((r) => r.id);
    expect(failed).toEqual(["H3", "H9"]);
  });
});
