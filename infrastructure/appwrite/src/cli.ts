import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isAppError } from "@arthaveda/core";
import {
  MemoryAdminStore,
  MemoryRowStore,
  type InspectedState,
  type MemoryRowStoreSnapshot,
} from "@arthaveda/database";
import { applyMigrations } from "./apply.ts";
import { evaluateHostedGate, type HostedCommand } from "./gate.ts";
import {
  DEFAULT_MIGRATIONS_DIR,
  generateMigrationSnapshots,
  loadMigrationsFromDir,
} from "./generate.ts";
import { readLedgerEntries } from "./ledger.ts";
import { buildPlan } from "./plan.ts";
import { PENDING_FUNCTION_SPECS } from "./resources/functions.ts";
import { seedSyntheticFixtures } from "./seed.ts";
import { verifyAgainstPlan } from "./verify.ts";

interface MockStateFile {
  readonly admin: InspectedState;
  readonly rows: MemoryRowStoreSnapshot;
}

export interface CliResult {
  readonly exitCode: number;
  readonly output: Record<string, unknown>;
}

function parseArgs(argv: readonly string[]): {
  command: string;
  target: string;
  stateFile: string | undefined;
  project: string | undefined;
  planHash: string | undefined;
  json: boolean;
} {
  const command = argv[0] ?? "plan";
  let target = "mock";
  let stateFile: string | undefined;
  let project: string | undefined;
  let planHash: string | undefined;
  let json = false;

  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--target" && argv[i + 1]) {
      target = argv[i + 1]!;
      i += 1;
    } else if (arg === "--state" && argv[i + 1]) {
      stateFile = argv[i + 1]!;
      i += 1;
    } else if (arg === "--project" && argv[i + 1]) {
      project = argv[i + 1]!;
      i += 1;
    } else if (arg === "--plan-hash" && argv[i + 1]) {
      planHash = argv[i + 1]!;
      i += 1;
    } else if (arg === "--json") {
      json = true;
    }
  }
  return { command, target, stateFile, project, planHash, json };
}

function loadMockState(stateFile: string | undefined): {
  admin: MemoryAdminStore;
  rows: MemoryRowStore;
} {
  const admin = new MemoryAdminStore();
  const rows = new MemoryRowStore();
  if (stateFile && existsSync(stateFile)) {
    const parsed = JSON.parse(readFileSync(stateFile, "utf8")) as MockStateFile;
    admin.loadSnapshot(parsed.admin);
    rows.loadSnapshot(parsed.rows);
  }
  return { admin, rows };
}

function saveMockState(
  stateFile: string | undefined,
  admin: MemoryAdminStore,
  rows: MemoryRowStore,
): void {
  if (!stateFile) return;
  const abs = resolve(stateFile);
  mkdirSync(dirname(abs), { recursive: true });
  const payload: MockStateFile = { admin: admin.snapshot(), rows: rows.snapshot() };
  writeFileSync(abs, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

export async function runCli(
  argv: readonly string[],
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): Promise<CliResult> {
  const args = parseArgs(argv);
  if (args.target === "hosted") {
    try {
      const cmd = (
        ["plan", "verify", "inspect", "apply", "seed"].includes(args.command)
          ? args.command
          : "plan"
      ) as HostedCommand;
      evaluateHostedGate({
        command: cmd,
        target: args.target,
        ...(args.project ? { project: args.project } : {}),
        ...(args.planHash ? { planHash: args.planHash } : {}),
        env: process.env,
      });
      return {
        exitCode: 3,
        output: {
          ok: false,
          code: "gate_refused",
          message: "Hosted execution requires explicit Stage 02I approval",
        },
      };
    } catch (error) {
      return {
        exitCode: 3,
        output: {
          ok: false,
          code: "gate_refused",
          message: error instanceof Error ? error.message : "Hosted gate refused",
        },
      };
    }
  }
  if (args.target !== "mock") {
    return {
      exitCode: 1,
      output: { ok: false, code: "invalid", message: `Unknown target "${args.target}"` },
    };
  }

  try {
    if (args.command === "generate") {
      const result = generateMigrationSnapshots(migrationsDir);
      return {
        exitCode: 0,
        output: {
          ok: true,
          command: "generate",
          written: result.written,
          unchanged: result.unchanged,
        },
      };
    }

    const { migrations, checksums } = loadMigrationsFromDir(migrationsDir);
    const { admin, rows } = loadMockState(args.stateFile);

    if (args.command === "plan") {
      const plan = buildPlan({
        target: "mock",
        migrations,
        checksums,
        ledgerEntries: await readLedgerEntries(rows),
        inspected: await admin.inspect(),
        pendingFunctions: PENDING_FUNCTION_SPECS,
      });
      return {
        exitCode: plan.hasDrift ? 2 : 0,
        output: {
          ok: !plan.hasDrift,
          command: "plan",
          target: plan.target,
          planHash: plan.planHash,
          createCount: plan.createCount,
          matchCount: plan.matchCount,
          unmanagedCount: plan.unmanagedCount,
          pendingCount: plan.pendingCount,
          hasDrift: plan.hasDrift,
          actions: plan.actions.map((a) => ({
            kind: a.kind,
            resourceKey: a.resourceKey,
            reason: a.reason,
          })),
        },
      };
    }

    if (args.command === "apply") {
      const result = await applyMigrations({
        target: "mock",
        admin,
        rows,
        migrations,
        checksums,
        pendingFunctions: PENDING_FUNCTION_SPECS,
        pollIntervalMs: 0,
        maxPolls: 5,
      });
      saveMockState(args.stateFile, admin, rows);
      return {
        exitCode: 0,
        output: {
          ok: true,
          command: "apply",
          target: "mock",
          planHash: result.plan.planHash,
          createdCount: result.createdCount,
          ledgerWrites: result.ledgerWrites,
          adminWrites: admin.writeCount,
          rowWrites: rows.writeCount,
        },
      };
    }

    if (args.command === "verify") {
      const verification = verifyAgainstPlan({
        target: "mock",
        migrations,
        checksums,
        ledgerEntries: await readLedgerEntries(rows),
        inspected: await admin.inspect(),
        pendingFunctions: PENDING_FUNCTION_SPECS,
      });
      return {
        exitCode: verification.plan.hasDrift ? 2 : verification.ok ? 0 : 1,
        output: {
          ok: verification.ok,
          command: "verify",
          target: "mock",
          planHash: verification.plan.planHash,
          createCount: verification.plan.createCount,
          matchCount: verification.plan.matchCount,
          hasDrift: verification.plan.hasDrift,
        },
      };
    }

    if (args.command === "seed") {
      const seedResult = await seedSyntheticFixtures(rows);
      saveMockState(args.stateFile, admin, rows);
      const hasConflicts = seedResult.conflicts.length > 0;
      return {
        exitCode: hasConflicts ? 2 : 0,
        output: {
          ok: !hasConflicts,
          command: "seed",
          target: "mock",
          created: seedResult.created,
          unchanged: seedResult.unchanged,
          conflicts: seedResult.conflicts,
        },
      };
    }

    return {
      exitCode: 1,
      output: { ok: false, code: "invalid", message: `Unknown command "${args.command}"` },
    };
  } catch (error) {
    if (isAppError(error)) {
      const exitCode = error.code === "drift" ? 2 : error.code === "gate_refused" ? 3 : 1;
      return {
        exitCode,
        output: { ok: false, code: error.code, message: error.message },
      };
    }
    return {
      exitCode: 1,
      output: {
        ok: false,
        code: "invalid",
        message: error instanceof Error ? error.message : "Error",
      },
    };
  }
}

const isDirectRun =
  process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  const args = parseArgs(process.argv.slice(2));
  const result = await runCli(process.argv.slice(2));
  if (args.json) {
    console.log(JSON.stringify(result.output));
  } else {
    console.log(JSON.stringify(result.output, null, 2));
  }
  process.exitCode = result.exitCode;
}
