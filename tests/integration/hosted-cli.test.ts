import { describe, expect, it } from "vitest";
import { MemoryAdminStore, MemoryRowStore } from "@arthaveda/database";
import { runCli } from "../../infrastructure/appwrite/src/cli.ts";

const READ_ENV = {
  ARTHAVEDA_INFRA_ENDPOINT: "https://sgp.cloud.appwrite.io/v1",
  ARTHAVEDA_INFRA_PROJECT_ID: "proj-stub-1",
  ARTHAVEDA_INFRA_API_KEY: "stub-key-never-printed",
  ARTHAVEDA_INFRA_ALLOW: "read",
};

const APPLY_ENV = { ...READ_ENV, ARTHAVEDA_INFRA_ALLOW: "apply" };

describe("hosted CLI path with stubs (C3)", () => {
  it("refuses read when gate fails and never invokes clientFactory", async () => {
    let called = false;
    const res = await runCli(["plan", "--target", "hosted", "--project", "proj-stub-1"], {
      env: {},
      hostedClientFactory: async () => {
        called = true;
        return { admin: new MemoryAdminStore(), rows: new MemoryRowStore() };
      },
    });
    expect(res.exitCode).toBe(3);
    expect(res.output.code).toBe("gate_refused");
    expect(called).toBe(false);
  });

  it("refuses apply when allow=read or plan-hash is stale, with zero writes", async () => {
    const admin = new MemoryAdminStore();
    const rows = new MemoryRowStore();
    const factory = async () => ({ admin, rows });

    const plan = await runCli(["plan", "--target", "hosted", "--project", "proj-stub-1"], {
      env: READ_ENV,
      hostedClientFactory: factory,
    });
    expect(plan.exitCode).toBe(0);
    expect(plan.output.projectId).toBe("proj-stub-1");
    const planHash = String(plan.output.planHash);

    // allow=read refuses apply
    const refusedReadOnly = await runCli(
      ["apply", "--target", "hosted", "--project", "proj-stub-1", "--plan-hash", planHash],
      { env: READ_ENV, hostedClientFactory: factory },
    );
    expect(refusedReadOnly.exitCode).toBe(3);
    expect(admin.writeCount).toBe(0);
    expect(rows.writeCount).toBe(0);

    // stale hash refuses apply
    const refusedStale = await runCli(
      ["apply", "--target", "hosted", "--project", "proj-stub-1", "--plan-hash", "stale"],
      { env: APPLY_ENV, hostedClientFactory: factory },
    );
    expect(refusedStale.exitCode).toBe(3);
    expect(admin.writeCount).toBe(0);
    expect(rows.writeCount).toBe(0);

    // seed before schema exists is refused
    const refusedSeed = await runCli(
      ["seed", "--target", "hosted", "--project", "proj-stub-1", "--plan-hash", planHash],
      { env: APPLY_ENV, hostedClientFactory: factory },
    );
    expect(refusedSeed.exitCode).toBe(1);
    expect(rows.writeCount).toBe(0);
  });

  it("runs stubbed hosted apply + repeat zero-write and seed + repeat zero-write", async () => {
    const admin = new MemoryAdminStore();
    const rows = new MemoryRowStore();
    const factory = async () => ({ admin, rows });

    const plan1 = await runCli(["plan", "--target", "hosted", "--project", "proj-stub-1"], {
      env: READ_ENV,
      hostedClientFactory: factory,
    });
    const hash1 = String(plan1.output.planHash);

    // Project ID is included in plan hash
    const otherProjPlan = await runCli(["plan", "--target", "hosted", "--project", "proj-stub-2"], {
      env: { ...READ_ENV, ARTHAVEDA_INFRA_PROJECT_ID: "proj-stub-2" },
      hostedClientFactory: factory,
    });
    expect(otherProjPlan.output.planHash).not.toBe(hash1);

    // First apply
    const apply1 = await runCli(
      ["apply", "--target", "hosted", "--project", "proj-stub-1", "--plan-hash", hash1],
      { env: APPLY_ENV, hostedClientFactory: factory, pollIntervalMs: 0, retryDelayMs: 0 },
    );
    expect(apply1.exitCode).toBe(0);
    expect(apply1.output.createdCount).toBe(31);
    expect(apply1.output.ledgerWrites).toBe(13);

    // Repeat apply -> zero writes
    const plan2 = await runCli(["plan", "--target", "hosted", "--project", "proj-stub-1"], {
      env: READ_ENV,
      hostedClientFactory: factory,
    });
    const hash2 = String(plan2.output.planHash);
    const adminWritesBefore = admin.writeCount;
    const rowWritesBefore = rows.writeCount;

    const apply2 = await runCli(
      ["apply", "--target", "hosted", "--project", "proj-stub-1", "--plan-hash", hash2],
      { env: APPLY_ENV, hostedClientFactory: factory, pollIntervalMs: 0, retryDelayMs: 0 },
    );
    expect(apply2.exitCode).toBe(0);
    expect(apply2.output.createdCount).toBe(0);
    expect(apply2.output.ledgerWrites).toBe(0);
    expect(admin.writeCount).toBe(adminWritesBefore);
    expect(rows.writeCount).toBe(rowWritesBefore);

    // Inspect and verify
    const inspect = await runCli(["inspect", "--target", "hosted", "--project", "proj-stub-1"], {
      env: READ_ENV,
      hostedClientFactory: factory,
    });
    expect(inspect.exitCode).toBe(0);
    expect(inspect.output.projectId).toBe("proj-stub-1");

    const verify = await runCli(["verify", "--target", "hosted", "--project", "proj-stub-1"], {
      env: READ_ENV,
      hostedClientFactory: factory,
    });
    expect(verify.exitCode).toBe(0);

    // First seed
    const seed1 = await runCli(
      ["seed", "--target", "hosted", "--project", "proj-stub-1", "--plan-hash", hash2],
      { env: APPLY_ENV, hostedClientFactory: factory },
    );
    expect(seed1.exitCode).toBe(0);
    expect((seed1.output.created as string[]).length).toBe(3);

    // Repeat seed -> zero writes
    const writesAfterSeed1 = rows.writeCount;
    const seed2 = await runCli(
      ["seed", "--target", "hosted", "--project", "proj-stub-1", "--plan-hash", hash2],
      { env: APPLY_ENV, hostedClientFactory: factory },
    );
    expect(seed2.exitCode).toBe(0);
    expect((seed2.output.created as string[]).length).toBe(0);
    expect((seed2.output.unchanged as string[]).length).toBe(3);
    expect(rows.writeCount).toBe(writesAfterSeed1);
  });
});
