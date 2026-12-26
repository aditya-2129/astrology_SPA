/**
 * Builds the made-up state file the simulated admin reads: the mock schema, synthetic data, a
 * published seed release and the made-up team with its audit rows. It holds no credentials.
 *
 * node scripts/admin-sim-state.ts dist/admin-sim-state.json
 */
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { ADMIN_TEAM_ID, type AdminMembership } from "@arthaveda/core";
import {
  DHAN_YOG_CONTENT,
  MemoryFileStore,
  MemoryRowStore,
  SYNTHETIC_PRODUCT_VERSION_ID,
  createContentRepository,
  importDefinitions,
  scopedStore,
} from "@arthaveda/database";
import { readContentFiles, readDefinitionFile } from "@arthaveda/infrastructure";
import { SIMULATED_ACCOUNTS } from "@arthaveda/admin/simulated-accounts";
import { recordSimulatedMember } from "./admin-sim-members.ts";
import { addSimulatedReports } from "./admin-sim-reports.ts";
import { addSimulatedSite } from "./admin-sim-site.ts";
import { contentIn, definitionsIn } from "./report-hosted-shared.ts";

const file = resolve(process.argv[2] ?? "dist/admin-sim-state.json");
if (!file.split(sep).includes("dist")) throw new Error("The state file must be under dist/");
rmSync(file, { force: true });

const cli = resolve(import.meta.dirname, "../infrastructure/appwrite/src/cli.ts");
function mock(command: string, extra: string[] = []) {
  const run = spawnSync(
    process.execPath,
    [cli, command, "--target", "mock", "--state", file, "--json", ...extra],
    { encoding: "utf8" },
  );
  if (run.status !== 0) throw new Error(`Mock ${command} failed: ${run.stdout}`);
  return JSON.parse(run.stdout);
}
for (const command of ["apply", "seed"]) mock(command);

/** A made-up report with its own published texts, so that the website can take made-up orders. */
const SET = "sim-dhan-yog";
{
  const saved = JSON.parse(readFileSync(file, "utf8"));
  const store = new MemoryRowStore({ start: saved.rows });
  const { importer, approveAll, owner, approval } = contentIn(store, SET);
  await importer.importItems(readContentFiles());
  await approveAll();
  await owner.publish(await approval());
  const pins = await definitionsIn(store, SET, "dhan_yog");
  await store.commit([
    {
      kind: "update",
      table: "product_versions",
      rowId: SYNTHETIC_PRODUCT_VERSION_ID,
      data: {
        formDefinitionId: pins.form.id,
        calculationPlanId: pins.plan.id,
        reportDefinitionId: pins.report.id,
        pdfTemplateId: pins.pdf!.id,
      },
    },
  ]);
  writeFileSync(file, JSON.stringify({ ...saved, rows: store.snapshot() }));
}

mock("seed-config");
const preview = mock("preview-config");
mock("publish-config", [
  "--checksum",
  preview.checksum,
  "--expected-activation",
  String(preview.expectedActivation),
]);

const state = JSON.parse(readFileSync(file, "utf8"));
const rows = new MemoryRowStore();
rows.loadSnapshot(state.rows);
const files = new MemoryFileStore();
const members: AdminMembership[] = [];
const now = new Date().toISOString();

for (const account of SIMULATED_ACCOUNTS) {
  if (account.role === null) continue;
  members.push({
    id: `mem-${account.name}`,
    userId: account.userId,
    teamId: ADMIN_TEAM_ID,
    confirmed: account.confirmed,
    mfa: account.enrolled,
    roles: [account.role],
    displayName: `Made-up ${account.name}`,
  });
  await recordSimulatedMember(rows, account, now);
}

// The website with its notices. Without a notice nobody could order.
await addSimulatedSite(rows);

// Made-up orders with reports, for the pages that show one. Their keys come from the seed.
const seed = process.env.ARTHAVEDA_ADMIN_SIM_SEED;
const reports = seed ? await addSimulatedReports(rows, files, seed, SET) : [];

// The first rules and texts, checked by AI and waiting for the owner. None is approved.
await createContentRepository({
  store: scopedStore(rows, "content_import"),
  set: DHAN_YOG_CONTENT,
}).importItems(readContentFiles());
// The report that uses them is in review, so the Content page shows these and not the made-up set.
await importDefinitions(
  scopedStore(rows, "definition_import"),
  readDefinitionFile()
    .filter(({ kind }) => kind === "report")
    .map((item) => ({ ...item, version: item.version + 1 })),
);

writeFileSync(
  file,
  `${JSON.stringify({ ...state, rows: rows.snapshot(), files: files.snapshot(), members, reports }, null, 2)}\n`,
);
console.log(JSON.stringify({ ok: true, members: members.length, reports: reports.length }));
