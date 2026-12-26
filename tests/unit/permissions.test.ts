import { describe, expect, it } from "vitest";
import {
  ALL_TABLES,
  APPROVED_TABLE_IDS,
  MemoryRowStore,
  SERVICE_ACCESS_MATRIX,
  hasForbiddenRole,
  scopedStore,
  validateSchema,
  type ServiceIdentity,
} from "@arthaveda/database";
import {
  ADMIN_TEAM,
  ADMIN_TEAM_ROLES,
  FUNCTION_DEFINITIONS,
  PENDING_FUNCTION_SPECS,
  PRIVATE_FILES_BUCKET,
  buildPhase02Snapshots,
  buildPlan,
  validateBucketDefinition,
  validateFunctionDefinitions,
  validateTeamDefinition,
} from "@arthaveda/infrastructure";
import { digestCanonical } from "@arthaveda/core";

describe("permissions, storage, team, and function settings (T-D1 to T-D6)", () => {
  it("enforces empty permissions and disabled row/file security everywhere (T-D1)", () => {
    for (const table of ALL_TABLES) {
      expect(table.permissions).toEqual([]);
      expect(table.rowSecurity).toBe(false);
    }
    expect(PRIVATE_FILES_BUCKET.permissions).toEqual([]);
    expect(PRIVATE_FILES_BUCKET.fileSecurity).toBe(false);
  });

  it("rejects adding any role to a table, bucket, or function (T-D2)", () => {
    for (const role of [
      'read("any")',
      'read("guests")',
      'read("users")',
      'read("user:abc")',
      'read("team:arthaveda-admins")',
      'read("member:xyz")',
      'read("label:admin")',
    ]) {
      expect(hasForbiddenRole([role])).toBe(true);
      const badTables = structuredClone([...ALL_TABLES]);
      badTables[0] = { ...badTables[0]!, permissions: [role] };
      expect(validateSchema(badTables).some((i) => i.code === "non_empty_permissions")).toBe(true);
      expect(
        validateBucketDefinition({ ...PRIVATE_FILES_BUCKET, permissions: [role] }).length,
      ).toBeGreaterThan(0);
      expect(
        validateFunctionDefinitions([
          { ...FUNCTION_DEFINITIONS[0]!, execute: [role] },
          FUNCTION_DEFINITIONS[1]!,
        ]).length,
      ).toBeGreaterThan(0);
    }
  });

  it("matches private bucket settings in permissions.md section 6 (T-D3)", () => {
    expect(validateBucketDefinition(PRIVATE_FILES_BUCKET)).toEqual([]);
    expect(PRIVATE_FILES_BUCKET).toEqual({
      id: "private-files",
      name: "Private files",
      permissions: [],
      fileSecurity: false,
      enabled: true,
      maximumFileSize: 10_485_760,
      allowedFileExtensions: ["pdf", "json", "svg"],
      compression: "none",
      encryption: true,
      antivirus: true,
      transformations: false,
    });
  });

  it("matches admin team ID, roles, and empty members in permissions.md section 5 (T-D4)", () => {
    expect(validateTeamDefinition(ADMIN_TEAM)).toEqual([]);
    expect(ADMIN_TEAM.id).toBe("arthaveda-admins");
    expect(ADMIN_TEAM.name).toBe("ArthaVeda administrators");
    expect(ADMIN_TEAM.roles).toEqual([...ADMIN_TEAM_ROLES]);
    expect(ADMIN_TEAM.members).toEqual([]);
    expect(validateTeamDefinition({ ...ADMIN_TEAM, members: ["user_1"] }).length).toBeGreaterThan(
      0,
    );
  });

  it("validates function definitions and reports them as pending in the planner (T-D5)", () => {
    expect(validateFunctionDefinitions(FUNCTION_DEFINITIONS)).toEqual([]);
    const [report, delivery] = FUNCTION_DEFINITIONS;
    // Only the report engine may write files, and both need to read them.
    expect(report!.scopes).toContain("files.write");
    expect(delivery!.scopes).toContain("files.read");
    expect(delivery!.scopes).not.toContain("files.write");
    const scopes = delivery!.scopes.filter((scope) => scope !== "files.read");
    expect(validateFunctionDefinitions([report!, { ...delivery!, scopes }])).toHaveLength(1);
    expect(report?.id).toBe("report-engine");
    expect(report?.runtime).toBe("node-24");
    expect(report?.timeoutSeconds).toBe(900);
    expect(report?.intervalMinutes).toBe(0);
    expect(report?.leaseSeconds).toBe(1080);
    expect(delivery?.id).toBe("delivery-engine");
    expect(delivery?.runtime).toBe("node-24");
    expect(delivery?.timeoutSeconds).toBe(300);
    expect(delivery?.intervalMinutes).toBe(60);
    expect(delivery?.leaseSeconds).toBe(480);

    // Reject lease shorter than timeout + 180 and cron schedule.
    expect(
      validateFunctionDefinitions([{ ...report!, leaseSeconds: 900 }, delivery!]).length,
    ).toBeGreaterThan(0);
    expect(
      validateFunctionDefinitions([
        report!,
        { ...delivery!, cron: "* * * * *" } as unknown as NonNullable<typeof delivery>,
      ]).length,
    ).toBeGreaterThan(0);

    const migrations = buildPhase02Snapshots();
    const checksums: Record<string, string> = {};
    for (const m of migrations) checksums[m.id] = digestCanonical(m);
    const plan = buildPlan({
      target: "mock",
      migrations,
      checksums,
      ledgerEntries: [],
      inspected: { databases: [], tables: [], buckets: [], teams: [] },
      pendingFunctions: PENDING_FUNCTION_SPECS,
    });
    expect(plan.pendingCount).toBe(2);
    for (const act of plan.actions.filter((a) => a.kind === "pending")) {
      expect(act.reason).toBe("deployment needs separate approval");
    }
  });

  it("enforces table access per service identity (T-D6)", async () => {
    const raw = new MemoryRowStore();
    const identities: ServiceIdentity[] = [
      "web_server",
      "report_engine",
      "delivery_engine",
      "migration_operator",
      "whatsapp_webhook",
    ];
    for (const id of identities) {
      const store = scopedStore(raw, id);
      const allowedRead = new Set(SERVICE_ACCESS_MATRIX[id].read);
      const allowedWrite = new Set(SERVICE_ACCESS_MATRIX[id].write);

      for (const table of APPROVED_TABLE_IDS) {
        if (allowedRead.has(table)) {
          await expect(store.get(table, "missing")).resolves.toBeNull();
        } else {
          await expect(store.get(table, "missing")).rejects.toMatchObject({
            code: "forbidden_table",
          });
          await expect(store.list(table, {})).rejects.toMatchObject({
            code: "forbidden_table",
          });
        }

        if (!allowedWrite.has(table)) {
          await expect(
            store.commit([{ kind: "update", table, rowId: "x", data: {} }]),
          ).rejects.toMatchObject({ code: "forbidden_table" });
        }
      }
    }
  });

  it("lets the reader of birth details open one by its ID, and nothing else (Phase 08)", async () => {
    const reader = scopedStore(new MemoryRowStore(), "birth_reader");
    await expect(reader.get("birth_profiles", "missing")).resolves.toBeNull();
    for (const table of APPROVED_TABLE_IDS) {
      await expect(reader.list(table, {}), table).rejects.toMatchObject({
        code: "forbidden_table",
      });
      const change = [{ kind: "update", table, rowId: "x", data: {} }] as const;
      await expect(reader.commit(change), table).rejects.toMatchObject({ code: "forbidden_table" });
      if (table === "birth_profiles") continue;
      await expect(reader.get(table, "x"), table).rejects.toMatchObject({
        code: "forbidden_table",
      });
    }
    const correction = scopedStore(new MemoryRowStore(), "birth_correction");
    for (const table of ["customers", "consents", "access_tokens", "provider_usage"] as const) {
      await expect(correction.get(table, "x")).rejects.toMatchObject({ code: "forbidden_table" });
    }
    for (const table of ["orders", "jobs", "birth_profiles"] as const) {
      await expect(correction.list(table, {})).rejects.toMatchObject({ code: "forbidden_table" });
    }
    await expect(correction.list("calculation_cache", {})).rejects.toMatchObject({
      code: "forbidden_table",
    });
    // The engine that calculates still cannot open them.
    const engine = scopedStore(new MemoryRowStore(), "calculation");
    await expect(engine.get("birth_profiles", "x")).rejects.toMatchObject({
      code: "forbidden_table",
    });
  });
});
