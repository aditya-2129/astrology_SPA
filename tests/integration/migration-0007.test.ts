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
/** The last commit before Phase 04. */
const PHASE_03_COMMIT = "86d74d5";

describe("0007 audit migration", () => {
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

  it("leaves migrations 0001 to 0006 and their checksums unchanged", () => {
    const committed = (file: string) =>
      execFileSync(
        "git",
        ["show", `${PHASE_03_COMMIT}:infrastructure/appwrite/migrations/${file}`],
        { cwd: ROOT, encoding: "utf8" },
      );
    const old = JSON.parse(committed("checksums.json")) as Record<string, string>;
    expect(Object.keys(old)).toHaveLength(6);
    for (const [id, checksum] of Object.entries(old)) {
      expect(checksums[id]).toBe(checksum);
      const now = readFileSync(
        resolve(ROOT, `infrastructure/appwrite/migrations/${id}.json`),
        "utf8",
      );
      expect(now.replaceAll("\r\n", "\n")).toBe(committed(`${id}.json`).replaceAll("\r\n", "\n"));
    }
  });

  it("adds exactly the approved audit table with no permissions", () => {
    for (const snapshot of buildMigrationSnapshots()) {
      expect(digestCanonical(snapshot)).toBe(checksums[snapshot.id]);
    }
    const added = migrations.find((m) => m.id === "0007-audit")!;
    expect(added.order).toBe(7);
    expect(added.tables).toEqual([getTableDefinition("audit_logs")]);
    expect(added).not.toHaveProperty("database");
    expect(added).not.toHaveProperty("bucket");
    expect(added).not.toHaveProperty("team");
    const table = added.tables![0]!;
    expect(table.permissions).toEqual([]);
    expect(table.rowSecurity).toBe(false);
    expect(table.columns.map((c) => `${c.key}:${c.required}`)).toEqual([
      "actorType:true",
      "actorId:true",
      "actionCode:true",
      "resourceType:true",
      "resourceId:true",
      "outcome:true",
      "detailJson:false",
      "requestId:true",
      "occurredAt:true",
    ]);
    expect(table.indexes.map((i) => `${i.key}:${i.columns.join(",")}`)).toEqual([
      "ix_resource_time:resourceType,resourceId,occurredAt",
      "ix_actor_time:actorId,occurredAt",
      "ix_action_time:actionCode,occurredAt",
    ]);
  });

  it("upgrades a six-migration state once, then writes nothing", async () => {
    const admin = new MemoryAdminStore();
    const rows = new MemoryRowStore({ now: () => NOW });
    const upTo = (order: number) => migrations.filter((m) => m.order <= order);
    await run(admin, rows, upTo(6));
    expect(await run(admin, rows, upTo(7))).toMatchObject({ createdCount: 1, ledgerWrites: 1 });
    const writes = [admin.writeCount, rows.writeCount];
    expect(await run(admin, rows, upTo(7))).toMatchObject({ createdCount: 0, ledgerWrites: 0 });
    expect([admin.writeCount, rows.writeCount]).toEqual(writes);
    expect(
      verifyAgainstPlan({
        target: "mock",
        migrations: upTo(7),
        checksums,
        ledgerEntries: await readLedgerEntries(rows),
        inspected: await admin.inspect(),
      }).ok,
    ).toBe(true);
  });
});
