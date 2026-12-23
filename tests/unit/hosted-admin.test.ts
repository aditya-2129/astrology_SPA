import { describe, expect, it } from "vitest";
import { StoreError, digestCanonical } from "@arthaveda/core";
import {
  MemoryAdminStore,
  MemoryRowStore,
  getTableDefinition,
  type RowStore,
} from "@arthaveda/database";
import {
  applyMigrations,
  buildPhase02Snapshots,
  buildPlan,
  readLedgerEntries,
} from "@arthaveda/infrastructure";
import { createHostedAdminStore } from "../../infrastructure/appwrite/src/hosted/admin.ts";

describe("hosted admin and ledger safety (C2)", () => {
  it("maps unknown column types to drift instead of text", async () => {
    const admin = createHostedAdminStore({
      tablesDb: {
        list: async () => ({ databases: [{ $id: "arthaveda", name: "arthaveda", enabled: true }] }),
        listTables: async () => ({
          tables: [
            {
              $id: "settings",
              name: "settings",
              $permissions: [],
              rowSecurity: false,
              columns: [
                { key: "scope", type: "spatial_mystery", required: true, status: "available" },
              ],
              indexes: [],
            },
          ],
        }),
        create: async () => {},
        createTable: async () => {},
        createVarcharColumn: async () => {},
        createTextColumn: async () => {},
        createMediumtextColumn: async () => {},
        createIntegerColumn: async () => {},
        createBigIntColumn: async () => {},
        createBooleanColumn: async () => {},
        createDatetimeColumn: async () => {},
        createEnumColumn: async () => {},
        createIndex: async () => {},
        getColumn: async () => ({ status: "available" }),
        getIndex: async () => ({ status: "available" }),
      },
      storage: { listBuckets: async () => ({ buckets: [] }), createBucket: async () => {} },
      teams: { list: async () => ({ teams: [] }), create: async () => {} },
    });

    const m0 = buildPhase02Snapshots()[0]!;
    const plan = buildPlan({
      target: "hosted",
      projectId: "proj-1",
      migrations: [m0],
      checksums: { [m0.id]: digestCanonical(m0) },
      ledgerEntries: [],
      inspected: await admin.inspect(),
    });
    expect(plan.hasDrift).toBe(true);
    expect(plan.actions.find((a) => a.resourceKey === "column:settings.scope")?.reason).toBe(
      "unknown_column_type_spatial_mystery",
    );
  });

  it("blocks plan on failed, stuck, or deleting column/index status", () => {
    const m0 = buildPhase02Snapshots()[0]!;
    const settings = getTableDefinition("settings");
    for (const status of ["failed", "stuck", "deleting"] as const) {
      const plan = buildPlan({
        target: "mock",
        migrations: [m0],
        checksums: { [m0.id]: digestCanonical(m0) },
        ledgerEntries: [],
        inspected: {
          databases: [{ id: "arthaveda", name: "arthaveda", enabled: true }],
          tables: [{ ...settings, columnStatuses: { scope: status } }],
          buckets: [],
          teams: [],
        },
      });
      expect(plan.hasDrift).toBe(true);
      expect(plan.actions.find((a) => a.resourceKey === "column:settings.scope")?.reason).toBe(
        `column_status_${status}`,
      );
    }
  });

  it("readLedgerEntries ignores only not_found and rethrows other errors", async () => {
    const notFoundStore: RowStore = {
      get: async () => null,
      list: async () => {
        throw new StoreError("not_found", "table missing");
      },
      commit: async () => {},
    };
    expect(await readLedgerEntries(notFoundStore)).toEqual([]);

    const unavailableStore: RowStore = {
      get: async () => null,
      list: async () => {
        throw new StoreError("unavailable", "down");
      },
      commit: async () => {},
    };
    await expect(readLedgerEntries(unavailableStore)).rejects.toMatchObject({
      code: "unavailable",
    });
  });

  it("sleeps with a real delay between create retries", async () => {
    const m0 = buildPhase02Snapshots()[0]!;
    const baseAdmin = new MemoryAdminStore();
    let dbAttempts = 0;
    const flakyAdmin = {
      ...baseAdmin,
      inspect: baseAdmin.inspect.bind(baseAdmin),
      createDatabase: async (spec: Parameters<typeof baseAdmin.createDatabase>[0]) => {
        dbAttempts += 1;
        if (dbAttempts === 1) throw new StoreError("unavailable", "retry me");
        return baseAdmin.createDatabase(spec);
      },
      createTable: baseAdmin.createTable.bind(baseAdmin),
      createColumn: baseAdmin.createColumn.bind(baseAdmin),
      createIndex: baseAdmin.createIndex.bind(baseAdmin),
      createBucket: baseAdmin.createBucket.bind(baseAdmin),
      createTeam: baseAdmin.createTeam.bind(baseAdmin),
      columnStatus: baseAdmin.columnStatus.bind(baseAdmin),
      indexStatus: baseAdmin.indexStatus.bind(baseAdmin),
    };
    const delays: number[] = [];
    await applyMigrations({
      target: "mock",
      admin: flakyAdmin,
      rows: new MemoryRowStore(),
      migrations: [m0],
      checksums: { [m0.id]: digestCanonical(m0) },
      pollIntervalMs: 0,
      retryDelayMs: 250,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    expect(dbAttempts).toBe(2);
    expect(delays).toEqual([250]);
  });
});
