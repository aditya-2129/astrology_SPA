import { describe, expect, it } from "vitest";
import { digestCanonical } from "@arthaveda/core";
import { MemoryAdminStore, MemoryRowStore, getTableDefinition } from "@arthaveda/database";
import {
  applyMigrations,
  buildMigrationSnapshots,
  loadMigrationsFromDir,
  readLedgerEntries,
  verifyAgainstPlan,
} from "@arthaveda/infrastructure";

const NOW = "2026-12-25T12:00:00.000Z";

describe("0011 content migration", () => {
  const { migrations, checksums } = loadMigrationsFromDir();
  const TABLES = ["interpretation_rules", "knowledge_library"];

  it("adds exactly the two approved tables, with no permissions and no word of a person", () => {
    for (const snapshot of buildMigrationSnapshots()) {
      expect(digestCanonical(snapshot)).toBe(checksums[snapshot.id]);
    }
    const added = migrations.find((m) => m.id === "0011-content")!;
    expect(added.order).toBe(11);
    expect(added.tables).toEqual(TABLES.map((id) => getTableDefinition(id)));
    for (const key of ["database", "bucket", "team"]) expect(added).not.toHaveProperty(key);
    for (const table of added.tables!) {
      expect(table.permissions).toEqual([]);
      expect(table.rowSecurity).toBe(false);
      const keys = table.columns.map((column) => column.key);
      for (const gone of ["reviewedBy", "reviewedAt", "publishedBy", "publishedAt"]) {
        expect(keys).not.toContain(gone);
      }
    }
  });

  it("upgrades a ten-migration state once, then writes nothing", async () => {
    const admin = new MemoryAdminStore();
    const rows = new MemoryRowStore({ now: () => NOW });
    const upTo = (order: number) => migrations.filter((m) => m.order <= order);
    const run = (order: number) =>
      applyMigrations({
        target: "mock",
        admin,
        rows,
        migrations: upTo(order),
        checksums,
        now: () => NOW,
        sleep: async () => {},
        pollIntervalMs: 0,
      });
    await run(10);
    expect(await run(11)).toMatchObject({ createdCount: 2, ledgerWrites: 1 });
    const writes = [admin.writeCount, rows.writeCount];
    expect(await run(11)).toMatchObject({ createdCount: 0, ledgerWrites: 0 });
    expect([admin.writeCount, rows.writeCount]).toEqual(writes);
    expect(
      verifyAgainstPlan({
        target: "mock",
        migrations: upTo(11),
        checksums,
        ledgerEntries: await readLedgerEntries(rows),
        inspected: await admin.inspect(),
      }).ok,
    ).toBe(true);
  });
});
