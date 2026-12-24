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
/** The last commit before Phase 07. */
const PHASE_06_COMMIT = "eee210b";

describe("0010 astrology provider migration", () => {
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

  it("leaves migrations 0001 to 0009 and their checksums unchanged", () => {
    const committed = (file: string) =>
      execFileSync(
        "git",
        ["show", `${PHASE_06_COMMIT}:infrastructure/appwrite/migrations/${file}`],
        { cwd: ROOT, encoding: "utf8" },
      );
    const old = JSON.parse(committed("checksums.json")) as Record<string, string>;
    expect(Object.keys(old)).toHaveLength(9);
    for (const [id, checksum] of Object.entries(old)) {
      expect(checksums[id]).toBe(checksum);
      const now = readFileSync(
        resolve(ROOT, `infrastructure/appwrite/migrations/${id}.json`),
        "utf8",
      );
      expect(now.replaceAll("\r\n", "\n")).toBe(committed(`${id}.json`).replaceAll("\r\n", "\n"));
    }
  });

  it("adds exactly the four approved tables with no permissions", () => {
    for (const snapshot of buildMigrationSnapshots()) {
      expect(digestCanonical(snapshot)).toBe(checksums[snapshot.id]);
    }
    const added = migrations.find((m) => m.id === "0010-astrology-provider")!;
    expect(added.order).toBe(10);
    expect(added.tables).toEqual(
      ["astrology_endpoints", "calculation_plans", "calculation_cache", "provider_usage"].map(
        (id) => getTableDefinition(id),
      ),
    );
    for (const key of ["database", "bucket", "team"]) expect(added).not.toHaveProperty(key);
    for (const table of added.tables!) {
      expect(table.permissions).toEqual([]);
      expect(table.rowSecurity).toBe(false);
    }
    const column = (table: string, key: string) =>
      getTableDefinition(table).columns.find((c) => c.key === key);
    // Every row says whether it is made up, and an answer can be emptied.
    for (const table of ["calculation_cache", "provider_usage"]) {
      expect(column(table, "mode")).toMatchObject({
        required: true,
        elements: ["simulated", "live"],
      });
    }
    expect(column("calculation_cache", "resultSealed")!.required).toBe(false);
    expect(column("calculation_cache", "birthProfileId")!.required).toBe(false);
  });

  it("upgrades an nine-migration state once, then writes nothing", async () => {
    const admin = new MemoryAdminStore();
    const rows = new MemoryRowStore({ now: () => NOW });
    const upTo = (order: number) => migrations.filter((m) => m.order <= order);
    await run(admin, rows, upTo(9));
    expect(await run(admin, rows, upTo(10))).toMatchObject({ createdCount: 4, ledgerWrites: 1 });
    const writes = [admin.writeCount, rows.writeCount];
    expect(await run(admin, rows, upTo(10))).toMatchObject({ createdCount: 0, ledgerWrites: 0 });
    expect([admin.writeCount, rows.writeCount]).toEqual(writes);
    expect(
      verifyAgainstPlan({
        target: "mock",
        migrations: upTo(10),
        checksums,
        ledgerEntries: await readLedgerEntries(rows),
        inspected: await admin.inspect(),
      }).ok,
    ).toBe(true);
  });
});
