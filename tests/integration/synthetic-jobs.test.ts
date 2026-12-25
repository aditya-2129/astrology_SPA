import { describe, expect, it } from "vitest";
import { MemoryAdminStore, MemoryRowStore } from "@arthaveda/database";
import { handleReportRequest } from "../../functions/report-engine/src/handler.ts";
import { handleDeliveryRequest } from "../../functions/delivery-engine/src/handler.ts";
import { runHostedChecks } from "../../infrastructure/appwrite/src/check.ts";
import { runCli } from "../../infrastructure/appwrite/src/cli.ts";

const ENV = {
  ARTHAVEDA_INFRA_ENDPOINT: "https://sgp.cloud.appwrite.io/v1",
  ARTHAVEDA_INFRA_PROJECT_ID: "proj-stub-1",
  ARTHAVEDA_INFRA_API_KEY: "stub-key-never-printed",
  ARTHAVEDA_INFRA_ALLOW: "apply",
};

describe("enqueue and status commands", () => {
  it("creates due jobs that the engine takes, and reports only those", async () => {
    const admin = new MemoryAdminStore();
    const rows = new MemoryRowStore();
    const deps = {
      env: ENV,
      hostedClientFactory: async () => ({ admin, rows }),
      pollIntervalMs: 0,
      retryDelayMs: 0,
    };
    const run = (command: string, hash?: string) =>
      runCli(
        [command, "--target", "hosted", "--project", "proj-stub-1"].concat(
          hash ? ["--plan-hash", hash] : [],
        ),
        deps,
      );
    const planHash = async () => String((await run("plan")).output.planHash);
    await run("apply", await planHash());
    await runHostedChecks({ rows });

    expect((await run("enqueue", "stale")).exitCode).toBe(3);
    const writes = rows.writeCount;
    expect((await run("status")).output.jobs).toEqual([]);
    expect(rows.writeCount).toBe(writes);

    const enqueued = await run("enqueue", await planHash());
    expect(enqueued.exitCode).toBe(0);
    expect(enqueued.output.created).toHaveLength(3);

    // They have no birth and no definitions. Without keys nothing is made, and nothing is paid.
    const req = { body: JSON.stringify({ version: 1, action: "drain", limit: 3 }) };
    await handleReportRequest(req, { store: rows });
    expect((await handleDeliveryRequest(req, { store: rows })).body.counts.claimed).toBe(0);

    const jobs = (await run("status")).output.jobs as Record<string, unknown>[];
    expect(jobs).toHaveLength(3);
    for (const job of jobs) {
      expect(job).toMatchObject({
        status: "review_hold",
        orderStatus: "review_hold",
        lastErrorCode: "engine_without_keys",
      });
    }
  });
});
