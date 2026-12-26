import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { digestCanonical } from "@arthaveda/core";
import {
  MemoryAdminStore,
  getTableDefinition,
  str,
  unique,
  type InspectedState,
} from "@arthaveda/database";
import {
  buildPhase02Snapshots,
  buildPlan,
  generateMigrationSnapshots,
  validateMigrationSequence,
  type MigrationSnapshot,
} from "@arthaveda/infrastructure";

function makeChecksums(migrations: readonly MigrationSnapshot[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of migrations) out[m.id] = digestCanonical(m);
  return out;
}

const EMPTY_STATE: InspectedState = {
  databases: [],
  tables: [],
  buckets: [],
  teams: [],
};

describe("migration plan validation and drift (T-C3, T-C4, T-C9 to T-C11, T-C13, T-C14)", () => {
  it("validates sequence order and rejects gap, duplicate ID, and missing requirement (T-C3)", () => {
    const base = buildPhase02Snapshots();
    expect(validateMigrationSequence(base, makeChecksums(base), []).map((m) => m.id)).toEqual([
      "0001-bootstrap",
      "0002-catalogue",
      "0003-operations",
      "0004-access-usage",
      "0005-storage-teams",
    ]);

    const gap = [base[0]!, { ...base[1]!, order: 3 }];
    expect(() => validateMigrationSequence(gap, makeChecksums(gap), [])).toThrow(/gap/i);

    const dup = [base[0]!, base[0]!];
    expect(() => validateMigrationSequence(dup, makeChecksums(dup), [])).toThrow(/duplicate/i);

    const missingReq = [base[0]!, { ...base[1]!, requires: ["0099-missing"] }];
    expect(() => validateMigrationSequence(missingReq, makeChecksums(missingReq), [])).toThrow(
      /requires/i,
    );
  });

  it("plan makes zero writes (T-C4) and detects missing column/index as create (T-C11)", async () => {
    const migrations = buildPhase02Snapshots();
    const checksums = makeChecksums(migrations);
    const admin = new MemoryAdminStore();

    const plan = buildPlan({
      target: "mock",
      migrations,
      checksums,
      ledgerEntries: [],
      inspected: await admin.inspect(),
    });
    expect(plan.hasDrift).toBe(false);
    expect(plan.createCount).toBe(10); // 1 db + 7 tables + 1 bucket + 1 team
    expect(admin.writeCount).toBe(0);

    const settings = getTableDefinition("settings");
    const partialSettings = {
      ...settings,
      columns: settings.columns.slice(0, -1),
      indexes: settings.indexes.slice(0, -1),
    };
    const partialPlan = buildPlan({
      target: "mock",
      migrations: [migrations[0]!],
      checksums: makeChecksums([migrations[0]!]),
      ledgerEntries: [],
      inspected: {
        databases: [{ id: "arthaveda", name: "arthaveda", enabled: true }],
        tables: [partialSettings],
        buckets: [],
        teams: [],
      },
    });
    expect(partialPlan.hasDrift).toBe(false);
    expect(
      partialPlan.actions.filter((a) => a.kind === "create").map((a) => a.resourceKey),
    ).toEqual(["column:settings.rev", "index:settings.ix_scope_status"]);
  });

  it("detects every kind of drift and reports unmanaged resources untouched (T-C9, T-C10)", () => {
    const m0 = buildPhase02Snapshots()[0]!;
    const settings = getTableDefinition("settings");

    // Permissions / rowSecurity drift
    const permDrift = buildPlan({
      target: "mock",
      migrations: [m0],
      checksums: makeChecksums([m0]),
      ledgerEntries: [],
      inspected: {
        databases: [{ id: "arthaveda", name: "arthaveda", enabled: true }],
        tables: [{ ...settings, permissions: ['read("any")'] }],
        buckets: [],
        teams: [],
      },
    });
    expect(permDrift.hasDrift).toBe(true);

    // Column type/size drift
    const colDrift = buildPlan({
      target: "mock",
      migrations: [m0],
      checksums: makeChecksums([m0]),
      ledgerEntries: [],
      inspected: {
        databases: [{ id: "arthaveda", name: "arthaveda", enabled: true }],
        tables: [
          {
            ...settings,
            columns: settings.columns.map((c) => (c.key === "scopeId" ? str("scopeId", 64) : c)),
          },
        ],
        buckets: [],
        teams: [],
      },
    });
    expect(colDrift.hasDrift).toBe(true);

    // Index column order drift
    const idxDrift = buildPlan({
      target: "mock",
      migrations: [m0],
      checksums: makeChecksums([m0]),
      ledgerEntries: [],
      inspected: {
        databases: [{ id: "arthaveda", name: "arthaveda", enabled: true }],
        tables: [
          {
            ...settings,
            indexes: settings.indexes.map((i) =>
              i.key === "uq_setting_version"
                ? unique("uq_setting_version", ["scopeId", "scope", "settingKey", "version"])
                : i,
            ),
          },
        ],
        buckets: [],
        teams: [],
      },
    });
    expect(idxDrift.hasDrift).toBe(true);

    // Unmanaged table reported without drift
    const unmanagedPlan = buildPlan({
      target: "mock",
      migrations: [m0],
      checksums: makeChecksums([m0]),
      ledgerEntries: [],
      inspected: {
        databases: [{ id: "arthaveda", name: "arthaveda", enabled: true }],
        tables: [
          settings,
          {
            id: "legacy_extra",
            name: "legacy_extra",
            phase: 99,
            group: "measurement",
            sensitivity: "P1",
            permissions: [],
            rowSecurity: false,
            columns: [],
            indexes: [],
            dependsOn: [],
          },
        ],
        buckets: [],
        teams: [],
      },
    });
    expect(unmanagedPlan.hasDrift).toBe(false);
    expect(unmanagedPlan.unmanagedCount).toBe(1);
    expect(unmanagedPlan.actions.find((a) => a.resourceKey === "table:legacy_extra")?.kind).toBe(
      "unmanaged",
    );
  });

  it("refuses tampered snapshot/ledger checksums and generate refuses overwrite (T-C13)", () => {
    const base = buildPhase02Snapshots();
    const badChecksums = { ...makeChecksums(base), "0001-bootstrap": "0".repeat(64) };
    expect(() =>
      buildPlan({
        target: "mock",
        migrations: base,
        checksums: badChecksums,
        ledgerEntries: [],
        inspected: EMPTY_STATE,
      }),
    ).toThrow(/checksum/i);

    expect(() =>
      buildPlan({
        target: "mock",
        migrations: base,
        checksums: makeChecksums(base),
        ledgerEntries: [
          {
            migrationId: "0001-bootstrap",
            checksum: "f".repeat(64),
            toolVersion: "0.2.0",
            appliedAt: "2026-12-23T00:00:00.000Z",
          },
        ],
        inspected: EMPTY_STATE,
      }),
    ).toThrow(/ledger/i);

    const tempDir = mkdtempSync(join(tmpdir(), "av-mig-gen-"));
    try {
      const first = generateMigrationSnapshots(tempDir);
      expect(first.written.length).toBe(14);
      const second = generateMigrationSnapshots(tempDir);
      expect(second.written).toEqual([]);
      expect(second.unchanged.length).toBe(14);

      const filePath = join(tempDir, "0001-bootstrap.json");
      const content = JSON.parse(readFileSync(filePath, "utf8")) as { requires: string[] };
      content.requires = ["tampered"];
      writeFileSync(filePath, `${JSON.stringify(content, null, 2)}\n`, "utf8");
      expect(() => generateMigrationSnapshots(tempDir)).toThrow(/refusing to overwrite/i);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("AdminPort exposes no update or delete methods (T-C14)", () => {
    const admin = new MemoryAdminStore();
    const protoMethods = Object.getOwnPropertyNames(Object.getPrototypeOf(admin));
    const forbidden = protoMethods.filter((name) =>
      /^(update|delete|drop|remove|patch)/i.test(name),
    );
    expect(forbidden).toEqual([]);
  });
});
