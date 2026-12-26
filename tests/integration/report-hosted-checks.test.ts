/** The hosted checks of Phase 11, run here against the in-memory store only. */
import { describe, expect, it } from "vitest";
import { MemoryFileStore, type MemoryRowStore, type RowStore } from "@arthaveda/database";
import { runPdfChecks } from "../../scripts/pdf-hosted-checks.ts";
import { runReportChecks } from "../../scripts/report-hosted-checks.ts";
import {
  removeRows,
  type MadeRow,
  type OutsiderProbe,
} from "../../scripts/checkout-hosted-checks.ts";
import { astrologyFixture } from "./astrology-fixture.ts";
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
    runReportChecks({
      rows: wrap(f.store),
      content: firstContent(),
      outsider,
      onRow: (row) => void made.push(row),
    });
  return { f, before, made, run };
}

describe("hosted checks of saved reports", () => {
  it("pass on a working store, touch nothing else and note every row", async () => {
    const { f, before, made, run } = await setup();
    const { results } = await run();
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.map((r) => r.id).join()).toBe("R1,R2,R3,R4,R5,R6,R7,R8");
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
  }, 30_000);

  it("pass for the PDFs as well, and a stranger who gets in is noticed", async () => {
    const files = new MemoryFileStore();
    const noted: string[] = [];
    const run = (answer: string) =>
      runPdfChecks({
        rows: astrologyFixture().store,
        content: firstContent(),
        outsider: closed,
        files,
        onRow: () => undefined,
        onFile: (id) => void noted.push(id),
        stranger: async () => answer,
      });
    const { results } = await run("refused");
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.map((r) => r.id).join()).toBe("P1,P2,P3,P4,P5,P6,P7");
    // Whatever is left is on the list of the clean-up.
    expect([...files.files.keys()].filter((id) => !noted.includes(id))).toEqual([]);
    expect((await run("open")).results.filter((r) => !r.ok).map((r) => r.id)).toEqual(["P1"]);
  }, 60_000);
});
