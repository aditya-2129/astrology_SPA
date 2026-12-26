/** Steps A3 to A5 of Phase 14, run here against the in-memory store only. */
import { describe, expect, it } from "vitest";
import {
  MemoryAdminStore,
  MemoryRowStore,
  createConfigurationReader,
  importDefinitions,
  scopedStore,
} from "@arthaveda/database";
import { readDefinitionFile } from "@arthaveda/infrastructure";
import { runCli } from "../../infrastructure/appwrite/src/cli.ts";
import { draftPages, siteSteps } from "../../scripts/site-hosted-checks.ts";

const refuse = async (): Promise<never> => {
  throw Object.assign(new Error("no"), { code: 401 });
};
const anonymous = {
  getRow: refuse,
  listRows: refuse,
  createRow: refuse,
  listFiles: refuse,
  getFile: refuse,
  createFile: refuse,
  startFunction: refuse,
};

/** As the project is before these steps: the made-up settings are published, no page is there. */
async function project() {
  const admin = new MemoryAdminStore();
  const rows = new MemoryRowStore();
  const run = async (command: string, ...extra: string[]) => {
    const result = await runCli(
      [command, "--target", "hosted", "--project", "proj-stub-1", ...extra],
      {
        env: {
          ARTHAVEDA_INFRA_ENDPOINT: "https://sgp.cloud.appwrite.io/v1",
          ARTHAVEDA_INFRA_PROJECT_ID: "proj-stub-1",
          ARTHAVEDA_INFRA_API_KEY: "stub-key-never-printed",
          ARTHAVEDA_INFRA_ALLOW: "apply",
        },
        hostedClientFactory: async () => ({ admin, rows, anonymous }),
        pollIntervalMs: 0,
        retryDelayMs: 0,
      },
    );
    expect(result.exitCode, JSON.stringify(result.output)).toBe(0);
    return result.output;
  };
  const hash = async () => String((await run("plan")).planHash);
  await run("apply", "--plan-hash", await hash());
  await run("seed-config", "--plan-hash", await hash());
  const preview = await run("preview-config");
  await run(
    "publish-config",
    "--checksum",
    String(preview.checksum),
    "--expected-activation",
    String(preview.expectedActivation),
    "--plan-hash",
    await hash(),
  );
  await importDefinitions(scopedStore(rows, "definition_import"), readDefinitionFile());
  return rows;
}

describe("the website on the hosted project", () => {
  it("is brought in, tried out and measured, and a second run starts again", async () => {
    const rows = await project();
    for (const time of [1, 2]) {
      const steps = siteSteps(rows);
      const drafts = await steps.bringIn();
      expect(drafts.pages).toHaveLength(draftPages().size);
      expect(drafts.definitions.every((line) => line.endsWith("in_review"))).toBe(true);
      const result = await steps.tryOut(drafts);
      expect(
        steps.lines.filter(({ ok }) => !ok),
        `run ${time}`,
      ).toEqual([]);
      expect(result.orders).toBe("definition_missing");
      expect((await steps.measure()).pagesInRelease).toBe(draftPages().size * 2);
    }
    // Nothing was approved on the way.
    const saved = Object.values(rows.snapshot().tables.page_content ?? {});
    expect(new Set(saved.map((row) => row.status))).toEqual(new Set(["in_review"]));
    const { content } = await createConfigurationReader({
      store: scopedStore(rows, "config_admin"),
    }).current();
    expect(content.products.filter((p) => p.slug === "dhan-yog")).toHaveLength(1);
  }, 60_000);
});
