import { describe, expect, it } from "vitest";
import { MemoryAdminStore, MemoryRowStore } from "@arthaveda/database";
import {
  applyMigrations,
  buildMigrationSnapshots,
  buildPhase02Snapshots,
  buildPlan,
  loadMigrationsFromDir,
  readLedgerEntries,
} from "@arthaveda/infrastructure";
import { digestCanonical } from "@arthaveda/core";

const NOW = "2026-12-23T12:00:00.000Z";
const NEW_TABLES = ["feature_flags", "languages", "service_providers"];

describe("0006 configuration migration", () => {
  const { migrations, checksums } = loadMigrationsFromDir();
  const before = migrations.filter((m) => m.order <= 5);
  const run = (
    admin: MemoryAdminStore,
    rows: MemoryRowStore,
    list: typeof migrations = migrations,
  ) =>
    applyMigrations({
      target: "mock",
      admin,
      rows,
      migrations: list,
      checksums,
      now: () => NOW,
      sleep: async () => {},
      pollIntervalMs: 0,
    });

  it("is append-only and matches the schema definitions", () => {
    expect(migrations.map((m) => m.id)).toEqual(buildMigrationSnapshots().map((m) => m.id));
    for (const snapshot of buildMigrationSnapshots()) {
      expect(digestCanonical(snapshot)).toBe(checksums[snapshot.id]);
    }
    expect(buildPhase02Snapshots()).toHaveLength(5);
    const added = migrations.find((m) => m.id === "0006-configuration")!;
    expect(added.tables!.map((t) => t.id)).toEqual(NEW_TABLES);
    expect(added).not.toHaveProperty("database");
    for (const table of added.tables!) {
      expect(table.permissions).toEqual([]);
      expect(table.rowSecurity).toBe(false);
    }
  });

  it("upgrades a five-migration state once, then writes nothing", async () => {
    const admin = new MemoryAdminStore();
    const rows = new MemoryRowStore({ now: () => NOW });
    await run(admin, rows, before);
    // Up to 0006 only; migration-0007.test.ts covers the next upgrade.
    const upgrade = await run(
      admin,
      rows,
      migrations.filter((m) => m.order <= 6),
    );
    expect(upgrade).toMatchObject({ createdCount: 3, ledgerWrites: 1 });
    const writes = [admin.writeCount, rows.writeCount];
    expect(
      await run(
        admin,
        rows,
        migrations.filter((m) => m.order <= 6),
      ),
    ).toMatchObject({ createdCount: 0, ledgerWrites: 0 });
    expect([admin.writeCount, rows.writeCount]).toEqual(writes);
  });

  it("detects drift in a new table's permissions and blocks apply", async () => {
    const admin = new MemoryAdminStore();
    const rows = new MemoryRowStore({ now: () => NOW });
    await run(admin, rows);
    const state = admin.snapshot();
    const tampered = new MemoryAdminStore({
      initialState: {
        ...state,
        tables: state.tables.map((t) =>
          t.id === "service_providers" ? { ...t, permissions: ['read("any")'] } : t,
        ),
      },
    });
    const plan = buildPlan({
      target: "mock",
      migrations,
      checksums,
      ledgerEntries: await readLedgerEntries(rows),
      inspected: await tampered.inspect(),
    });
    expect(plan.hasDrift).toBe(true);
    await expect(run(tampered, rows)).rejects.toMatchObject({ code: "drift" });
  });
});
