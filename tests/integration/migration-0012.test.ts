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

describe("0012 reports migration", () => {
  const { migrations, checksums } = loadMigrationsFromDir();
  const TABLES = ["form_definitions", "report_definitions", "reports", "report_reviews"];

  it("adds exactly the four approved tables, with no permissions, and nothing readable of a report", () => {
    for (const snapshot of buildMigrationSnapshots()) {
      expect(digestCanonical(snapshot)).toBe(checksums[snapshot.id]);
    }
    const added = migrations.find((m) => m.id === "0012-reports")!;
    expect(added.order).toBe(12);
    expect(added.tables).toEqual(TABLES.map((id) => getTableDefinition(id)));
    for (const key of ["database", "bucket", "team"]) expect(added).not.toHaveProperty(key);
    for (const table of added.tables!) {
      expect(table.permissions).toEqual([]);
      expect(table.rowSecurity).toBe(false);
    }
    // Whatever a report says is encrypted. Around it stand only names of versions and dates.
    const reports = getTableDefinition("reports").columns.map((column) => column.key);
    expect(reports).toEqual(expect.arrayContaining(["contentSealed", "contentChecksum"]));
    expect(reports.filter((key) => /content/i.test(key)).sort()).toEqual([
      "contentChecksum",
      "contentFileId",
      "contentSealed",
    ]);
  });

  it("upgrades a eleven-migration state once, then writes nothing", async () => {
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
    await run(11);
    expect(await run(12)).toMatchObject({ createdCount: 4, ledgerWrites: 1 });
    const writes = [admin.writeCount, rows.writeCount];
    expect(await run(12)).toMatchObject({ createdCount: 0, ledgerWrites: 0 });
    expect([admin.writeCount, rows.writeCount]).toEqual(writes);
    expect(
      verifyAgainstPlan({
        target: "mock",
        migrations: upTo(12),
        checksums,
        ledgerEntries: await readLedgerEntries(rows),
        inspected: await admin.inspect(),
      }).ok,
    ).toBe(true);
  });
});
