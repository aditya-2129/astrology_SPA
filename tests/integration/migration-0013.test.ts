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

const NOW = "2026-12-26T12:00:00.000Z";

describe("0013 PDF templates migration", () => {
  const { migrations, checksums } = loadMigrationsFromDir();

  it("adds exactly one table without permissions, and changes no earlier one", () => {
    for (const snapshot of buildMigrationSnapshots()) {
      expect(digestCanonical(snapshot)).toBe(checksums[snapshot.id]);
    }
    const added = migrations.find((m) => m.id === "0013-pdf-templates")!;
    expect(added.order).toBe(13);
    expect(added.tables).toEqual([getTableDefinition("pdf_templates")]);
    for (const key of ["database", "bucket", "team"]) expect(added).not.toHaveProperty(key);
    expect(added.tables![0]).toMatchObject({ permissions: [], rowSecurity: false });
  });

  it("upgrades a twelve-migration state once, then writes nothing", async () => {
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
    await run(12);
    expect(await run(13)).toMatchObject({ createdCount: 1, ledgerWrites: 1 });
    const writes = [admin.writeCount, rows.writeCount];
    expect(await run(13)).toMatchObject({ createdCount: 0, ledgerWrites: 0 });
    expect([admin.writeCount, rows.writeCount]).toEqual(writes);
    expect(
      verifyAgainstPlan({
        target: "mock",
        migrations: upTo(13),
        checksums,
        ledgerEntries: await readLedgerEntries(rows),
        inspected: await admin.inspect(),
      }).ok,
    ).toBe(true);
  });
});
