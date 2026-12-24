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
/** The last commit before Phase 06. */
const PHASE_05_COMMIT = "54414ce";

describe("0009 customer accounts migration", () => {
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

  it("leaves migrations 0001 to 0008 and their checksums unchanged", () => {
    const committed = (file: string) =>
      execFileSync(
        "git",
        ["show", `${PHASE_05_COMMIT}:infrastructure/appwrite/migrations/${file}`],
        { cwd: ROOT, encoding: "utf8" },
      );
    const old = JSON.parse(committed("checksums.json")) as Record<string, string>;
    expect(Object.keys(old)).toHaveLength(8);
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
    const added = migrations.find((m) => m.id === "0009-customer-accounts")!;
    expect(added.order).toBe(9);
    expect(added.tables).toEqual(
      ["signin_challenges", "customer_access", "account_orders"].map((id) =>
        getTableDefinition(id),
      ),
    );
    for (const key of ["database", "bucket", "team"]) expect(added).not.toHaveProperty(key);
    for (const table of added.tables!) {
      expect(table.permissions).toEqual([]);
      expect(table.rowSecurity).toBe(false);
      // Whatever leads to a person can be emptied.
      for (const column of table.columns) {
        if (/Hash$|Lookup$|^accountId$|^label$/.test(column.key)) {
          expect(column.required, `${table.id}.${column.key}`).toBe(false);
        }
      }
    }
  });

  it("upgrades an eight-migration state once, then writes nothing", async () => {
    const admin = new MemoryAdminStore();
    const rows = new MemoryRowStore({ now: () => NOW });
    const upTo = (order: number) => migrations.filter((m) => m.order <= order);
    await run(admin, rows, upTo(8));
    expect(await run(admin, rows, upTo(9))).toMatchObject({ createdCount: 3, ledgerWrites: 1 });
    const writes = [admin.writeCount, rows.writeCount];
    expect(await run(admin, rows, upTo(9))).toMatchObject({ createdCount: 0, ledgerWrites: 0 });
    expect([admin.writeCount, rows.writeCount]).toEqual(writes);
    expect(
      verifyAgainstPlan({
        target: "mock",
        migrations: upTo(9),
        checksums,
        ledgerEntries: await readLedgerEntries(rows),
        inspected: await admin.inspect(),
      }).ok,
    ).toBe(true);
  });
});
