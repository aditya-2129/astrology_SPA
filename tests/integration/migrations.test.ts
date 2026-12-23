import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { digestCanonical } from "@arthaveda/core";
import { MemoryAdminStore, MemoryRowStore } from "@arthaveda/database";
import {
  applyMigrations,
  buildPhase02Snapshots,
  buildPlan,
  loadMigrationsFromDir,
  readLedgerEntries,
  verifyAgainstPlan,
} from "@arthaveda/infrastructure";

const ROOT = resolve(import.meta.dirname, "../..");
const CLI = join(ROOT, "infrastructure/appwrite/src/cli.ts");
const NOW = "2026-12-23T12:00:00.000Z";
const noSleep = async () => {};

describe("migrations apply, repeat, and recovery (T-C5 to T-C8, T-C12)", () => {
  it("applies all Phase 02 snapshot migrations and verifies idempotently (T-C5, T-C8)", async () => {
    const { migrations, checksums } = loadMigrationsFromDir();
    const admin = new MemoryAdminStore();
    const rows = new MemoryRowStore({ now: () => NOW });

    const first = await applyMigrations({
      target: "mock",
      admin,
      rows,
      migrations,
      checksums,
      now: () => NOW,
      sleep: noSleep,
      pollIntervalMs: 0,
    });
    expect(first.createdCount).toBe(10);
    expect(first.ledgerWrites).toBe(5);
    expect(admin.writeCount).toBe(10);
    expect(rows.writeCount).toBe(5);

    // Adopt matching existing resources in a fresh row store without recreating them (T-C8).
    const freshRows = new MemoryRowStore({ now: () => NOW });
    const beforeAdminWrites = admin.writeCount;
    const adopted = await applyMigrations({
      target: "mock",
      admin,
      rows: freshRows,
      migrations,
      checksums,
      now: () => NOW,
      sleep: noSleep,
      pollIntervalMs: 0,
    });
    expect(adopted.createdCount).toBe(0);
    expect(admin.writeCount).toBe(beforeAdminWrites);
    expect(adopted.ledgerWrites).toBe(5);

    const verified = verifyAgainstPlan({
      target: "mock",
      migrations,
      checksums,
      ledgerEntries: await readLedgerEntries(rows),
      inspected: await admin.inspect(),
    });
    expect(verified.ok).toBe(true);
  });

  it("second apply in a separate process makes zero writes including ledger (T-C6)", () => {
    const dir = mkdtempSync(join(tmpdir(), "av-cli-state-"));
    const stateFile = join(dir, "state.json");
    try {
      const firstRaw = execFileSync(
        process.execPath,
        [CLI, "apply", "--target", "mock", "--state", stateFile, "--json"],
        { cwd: ROOT, encoding: "utf8" },
      );
      const first = JSON.parse(firstRaw) as {
        ok: boolean;
        createdCount: number;
        ledgerWrites: number;
        adminWrites: number;
        rowWrites: number;
      };
      expect(first.ok).toBe(true);
      expect(first.createdCount).toBeGreaterThan(0);
      expect(first.ledgerWrites).toBeGreaterThan(0);

      const secondRaw = execFileSync(
        process.execPath,
        [CLI, "apply", "--target", "mock", "--state", stateFile, "--json"],
        { cwd: ROOT, encoding: "utf8" },
      );
      const second = JSON.parse(secondRaw) as {
        ok: boolean;
        createdCount: number;
        ledgerWrites: number;
        adminWrites: number;
        rowWrites: number;
      };
      expect(second.ok).toBe(true);
      expect(second.createdCount).toBe(0);
      expect(second.ledgerWrites).toBe(0);
      expect(second.adminWrites).toBe(0);
      expect(second.rowWrites).toBe(0);

      // Hosted target is refused with exit code 3 in 02C
      let hostedExit = 0;
      try {
        execFileSync(process.execPath, [CLI, "plan", "--target", "hosted", "--json"], {
          cwd: ROOT,
          encoding: "utf8",
        });
      } catch (err) {
        hostedExit = (err as { status?: number }).status ?? 0;
      }
      expect(hostedExit).toBe(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("recovers from interruption after every single create (T-C7)", async () => {
    const migrations = buildPhase02Snapshots();
    const checksums: Record<string, string> = {};
    for (const m of migrations) checksums[m.id] = digestCanonical(m);

    for (let failAt = 0; failAt < 10; failAt += 1) {
      const admin = new MemoryAdminStore({ failAfterCreates: failAt });
      const rows = new MemoryRowStore({ now: () => NOW });
      await expect(
        applyMigrations({
          target: "mock",
          admin,
          rows,
          migrations,
          checksums,
          now: () => NOW,
          sleep: noSleep,
          pollIntervalMs: 0,
          maxCreateAttempts: 1,
        }),
      ).rejects.toMatchObject({ code: "unavailable" });

      const resumedAdmin = new MemoryAdminStore({ initialState: admin.snapshot() });
      const result = await applyMigrations({
        target: "mock",
        admin: resumedAdmin,
        rows,
        migrations,
        checksums,
        now: () => NOW,
        sleep: noSleep,
        pollIntervalMs: 0,
      });
      expect(result.createdCount).toBe(10 - failAt);
      const ledger = await readLedgerEntries(rows);
      expect(ledger).toHaveLength(5);
      expect(
        buildPlan({
          target: "mock",
          migrations,
          checksums,
          ledgerEntries: ledger,
          inspected: await resumedAdmin.inspect(),
        }).createCount,
      ).toBe(0);
    }
  });

  it("handles processing -> available and fails on failed, stuck, and timeout (T-C12)", async () => {
    const m0 = [buildPhase02Snapshots()[0]!];
    const checksums = { [m0[0]!.id]: digestCanonical(m0[0]!) };

    // processing -> processing -> available succeeds
    const okAdmin = new MemoryAdminStore({
      statusScript: { "column:settings.scope": ["processing", "processing", "available"] },
    });
    const okRows = new MemoryRowStore({ now: () => NOW });
    const ok = await applyMigrations({
      target: "mock",
      admin: okAdmin,
      rows: okRows,
      migrations: m0,
      checksums,
      now: () => NOW,
      sleep: noSleep,
      pollIntervalMs: 0,
      maxPolls: 5,
    });
    expect(ok.createdCount).toBe(2);

    // failed stops with resource_failed
    await expect(
      applyMigrations({
        target: "mock",
        admin: new MemoryAdminStore({ statusScript: { "column:settings.scope": ["failed"] } }),
        rows: new MemoryRowStore({ now: () => NOW }),
        migrations: m0,
        checksums,
        now: () => NOW,
        sleep: noSleep,
        pollIntervalMs: 0,
        maxPolls: 3,
      }),
    ).rejects.toMatchObject({ code: "resource_failed" });

    // stuck stops with resource_stuck
    await expect(
      applyMigrations({
        target: "mock",
        admin: new MemoryAdminStore({ statusScript: { "column:settings.scope": ["stuck"] } }),
        rows: new MemoryRowStore({ now: () => NOW }),
        migrations: m0,
        checksums,
        now: () => NOW,
        sleep: noSleep,
        pollIntervalMs: 0,
        maxPolls: 3,
      }),
    ).rejects.toMatchObject({ code: "resource_stuck" });

    // always processing stops with resource_timeout
    await expect(
      applyMigrations({
        target: "mock",
        admin: new MemoryAdminStore({
          statusScript: { "column:settings.scope": ["processing", "processing", "processing"] },
        }),
        rows: new MemoryRowStore({ now: () => NOW }),
        migrations: m0,
        checksums,
        now: () => NOW,
        sleep: noSleep,
        pollIntervalMs: 0,
        maxPolls: 2,
      }),
    ).rejects.toMatchObject({ code: "resource_timeout" });
  });
});
