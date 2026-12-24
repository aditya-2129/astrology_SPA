import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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

const ROOT = resolve(import.meta.dirname, "../..");
const NOW = "2026-12-23T12:00:00.000Z";
/** The last commit before Phase 05. */
const PHASE_04_COMMIT = "b42f06c";

describe("0008 customers migration", () => {
  const { migrations, checksums } = loadMigrationsFromDir();
  const run = (admin: MemoryAdminStore, rows: MemoryRowStore, list = migrations) =>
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

  it("leaves migrations 0001 to 0007 and their checksums unchanged", () => {
    const committed = (file: string) =>
      execFileSync(
        "git",
        ["show", `${PHASE_04_COMMIT}:infrastructure/appwrite/migrations/${file}`],
        { cwd: ROOT, encoding: "utf8" },
      );
    const old = JSON.parse(committed("checksums.json")) as Record<string, string>;
    expect(Object.keys(old)).toHaveLength(7);
    for (const [id, checksum] of Object.entries(old)) {
      expect(checksums[id]).toBe(checksum);
      const now = readFileSync(
        resolve(ROOT, `infrastructure/appwrite/migrations/${id}.json`),
        "utf8",
      );
      expect(now.replaceAll("\r\n", "\n")).toBe(committed(`${id}.json`).replaceAll("\r\n", "\n"));
    }
  });

  it("adds exactly the three approved tables with no permissions", () => {
    for (const snapshot of buildMigrationSnapshots()) {
      expect(digestCanonical(snapshot)).toBe(checksums[snapshot.id]);
    }
    const added = migrations.find((m) => m.id === "0008-customers")!;
    expect(added.order).toBe(8);
    expect(added.tables).toEqual(
      ["customers", "birth_profiles", "consents"].map((id) => getTableDefinition(id)),
    );
    for (const key of ["database", "bucket", "team"]) expect(added).not.toHaveProperty(key);
    for (const table of added.tables!) {
      expect(table.permissions).toEqual([]);
      expect(table.rowSecurity).toBe(false);
    }
    // Personal fields can be emptied. Everything a deleted record still needs stays required.
    const optional = Object.fromEntries(
      added.tables![1]!.columns.map((c) => [c.key, c.required === false]),
    );
    expect(optional).toMatchObject({
      subjectSealed: true,
      placeSealed: true,
      inputHash: true,
      erasedAt: true,
      retainUntil: true,
      customerId: false,
      relation: false,
      timePrecision: false,
    });
  });

  it("upgrades a seven-migration state once, then writes nothing", async () => {
    const admin = new MemoryAdminStore();
    const rows = new MemoryRowStore({ now: () => NOW });
    const upTo = (order: number) => migrations.filter((m) => m.order <= order);
    await run(admin, rows, upTo(7));
    expect(await run(admin, rows, upTo(8))).toMatchObject({ createdCount: 3, ledgerWrites: 1 });
    const writes = [admin.writeCount, rows.writeCount];
    expect(await run(admin, rows, upTo(8))).toMatchObject({ createdCount: 0, ledgerWrites: 0 });
    expect([admin.writeCount, rows.writeCount]).toEqual(writes);
    expect(
      verifyAgainstPlan({
        target: "mock",
        migrations: upTo(8),
        checksums,
        ledgerEntries: await readLedgerEntries(rows),
        inspected: await admin.inspect(),
      }).ok,
    ).toBe(true);
  });
});
