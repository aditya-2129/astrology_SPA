import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  AppError,
  IdentityError,
  isAppError,
  type AdminMembership,
  type Clock,
  type MemberAdminPort,
} from "@arthaveda/core";
import {
  MemoryAdminStore,
  MemoryMemberPort,
  MemoryRowStore,
  type AdminPort,
  type InspectedState,
  type MemoryRowStoreSnapshot,
  type RowStore,
} from "@arthaveda/database";
import { applyMigrations } from "./apply.ts";
import {
  runHostedChecks,
  runSignedInUserCheck,
  type AnonymousProbe,
  type UserProbe,
} from "./check.ts";
import { restoreConfiguration, runConfigChecks } from "./check-config.ts";
import { previewSeedPublication, publishSeed } from "./publish-config.ts";
import { evaluateHostedGate, type HostedCommand, type HostedGateConfig } from "./gate.ts";
import {
  DEFAULT_MIGRATIONS_DIR,
  generateMigrationSnapshots,
  loadMigrationsFromDir,
} from "./generate.ts";
import { readLedgerEntries } from "./ledger.ts";
import {
  checkMembers,
  openEnrolment,
  provisionMember,
  provisionOwner,
  replaceOwner,
  type MemberCommandDeps,
} from "./members.ts";
import { buildPlan } from "./plan.ts";
import { PENDING_FUNCTION_SPECS } from "./resources/functions.ts";
import { seedSyntheticFixtures } from "./seed.ts";
import { seedConfiguration } from "./seed-config.ts";
import { enqueueSyntheticJobs, readSyntheticJobs } from "./synthetic-jobs.ts";
import { verifyAgainstPlan } from "./verify.ts";

interface MockStateFile {
  readonly admin: InspectedState;
  readonly rows: MemoryRowStoreSnapshot;
  readonly members?: readonly AdminMembership[];
}

export interface HostedClientBundle {
  readonly admin: AdminPort;
  readonly rows: RowStore;
  readonly anonymous?: AnonymousProbe;
  readonly signedIn?: (session: string) => UserProbe;
  readonly members?: MemberAdminPort;
}

export type HostedClientFactory = (config: HostedGateConfig) => Promise<HostedClientBundle>;

export interface CliDeps {
  readonly migrationsDir?: string;
  readonly env?: Record<string, string | undefined>;
  readonly hostedClientFactory?: HostedClientFactory;
  readonly pollIntervalMs?: number;
  readonly retryDelayMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly clock?: Clock;
}

export interface CliResult {
  readonly exitCode: number;
  readonly output: Record<string, unknown>;
}

const MEMBER_COMMANDS = [
  "provision-owner",
  "replace-owner",
  "provision-member",
  "open-enrolment",
  "check-members",
];
const MEMBER_VALUE_FLAGS = [
  "--target",
  "--state",
  "--project",
  "--plan-hash",
  "--user-id",
  "--previous-user-id",
  "--role",
];
const MEMBER_SWITCHES = ["--json"];

/**
 * Member commands take nothing else, so a password can never be passed to them. The refused
 * value is not repeated.
 */
function assertMemberArgs(argv: readonly string[]): void {
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (MEMBER_SWITCHES.includes(arg)) continue;
    if (MEMBER_VALUE_FLAGS.includes(arg) && argv[i + 1] !== undefined) {
      i += 1;
      continue;
    }
    throw new AppError(
      "invalid",
      `Unsupported argument. Allowed: ${[...MEMBER_VALUE_FLAGS, ...MEMBER_SWITCHES].join(" ")}`,
    );
  }
}

async function runMemberCommand(
  args: ReturnType<typeof parseArgs>,
  deps: MemberCommandDeps,
): Promise<{ ok: boolean; data: object }> {
  const { command, userId, previousUserId, role } = args;
  if (command === "provision-owner") {
    const result = await provisionOwner(deps, { userId });
    return { ok: result.recorded, data: result };
  }
  if (command === "replace-owner") {
    const result = await replaceOwner(deps, { userId, previousUserId });
    return { ok: result.recorded, data: result };
  }
  if (command === "provision-member") {
    const result = await provisionMember(deps, { userId, role });
    return { ok: result.recorded, data: result };
  }
  if (command === "open-enrolment") {
    return { ok: true, data: await openEnrolment(deps, { userId }) };
  }
  const check = await checkMembers(deps);
  return { ok: check.ok, data: check };
}

function parseArgs(argv: readonly string[]): {
  command: string;
  target: string;
  stateFile: string | undefined;
  project: string | undefined;
  planHash: string | undefined;
  checksum: string | undefined;
  expectedActivation: number | undefined;
  toActivation: number | undefined;
  userId: string | undefined;
  previousUserId: string | undefined;
  role: string | undefined;
  json: boolean;
} {
  const command = argv[0] ?? "plan";
  let target = "mock";
  let stateFile: string | undefined;
  let project: string | undefined;
  let planHash: string | undefined;
  let checksum: string | undefined;
  let expectedActivation: number | undefined;
  let toActivation: number | undefined;
  let json = false;
  let userId: string | undefined;
  let role: string | undefined;
  let previousUserId: string | undefined;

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
    } else if (arg === "--checksum" && argv[i + 1]) {
      checksum = argv[i + 1]!;
      i += 1;
    } else if (arg === "--expected-activation" && argv[i + 1]) {
      expectedActivation = Number(argv[i + 1]);
      i += 1;
    } else if (arg === "--to-activation" && argv[i + 1]) {
      toActivation = Number(argv[i + 1]);
      i += 1;
    } else if (arg === "--user-id" && argv[i + 1]) {
      userId = argv[i + 1]!;
      i += 1;
    } else if (arg === "--role" && argv[i + 1]) {
      role = argv[i + 1]!;
      i += 1;
    } else if (arg === "--previous-user-id" && argv[i + 1]) {
      previousUserId = argv[i + 1]!;
      i += 1;
    } else if (arg === "--json") {
      json = true;
    }
  }
  return {
    command,
    target,
    stateFile,
    project,
    planHash,
    checksum,
    expectedActivation,
    toActivation,
    userId,
    previousUserId,
    role,
    json,
  };
}

function loadMockState(stateFile: string | undefined): {
  admin: MemoryAdminStore;
  rows: MemoryRowStore;
  members: MemoryMemberPort;
} {
  const admin = new MemoryAdminStore();
  const rows = new MemoryRowStore();
  let members = new MemoryMemberPort();
  if (stateFile && existsSync(stateFile)) {
    const parsed = JSON.parse(readFileSync(stateFile, "utf8")) as MockStateFile;
    admin.loadSnapshot(parsed.admin);
    rows.loadSnapshot(parsed.rows);
    members = new MemoryMemberPort({ members: parsed.members ?? [] });
  }
  return { admin, rows, members };
}

function saveMockState(
  stateFile: string | undefined,
  admin: MemoryAdminStore,
  rows: MemoryRowStore,
  members: MemoryMemberPort,
): void {
  if (!stateFile) return;
  const abs = resolve(stateFile);
  mkdirSync(dirname(abs), { recursive: true });
  const team = members.snapshot();
  const payload: MockStateFile = {
    admin: admin.snapshot(),
    rows: rows.snapshot(),
    ...(team.length > 0 ? { members: team } : {}),
  };
  writeFileSync(abs, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

async function defaultHostedClientFactory(config: HostedGateConfig): Promise<HostedClientBundle> {
  const { createHostedBundleFromConfig } = await import("./hosted/client.ts");
  return createHostedBundleFromConfig(config);
}

function approvalOf(args: ReturnType<typeof parseArgs>) {
  return {
    ...(args.checksum ? { checksum: args.checksum } : {}),
    ...(args.expectedActivation !== undefined
      ? { expectedActivation: args.expectedActivation }
      : {}),
  };
}

function restoreTarget(args: ReturnType<typeof parseArgs>): number {
  if (!Number.isSafeInteger(args.toActivation)) {
    throw new AppError("invalid", "restore-config needs --to-activation");
  }
  return args.toActivation!;
}

export async function runCli(
  argv: readonly string[],
  depsOrDir: string | CliDeps = DEFAULT_MIGRATIONS_DIR,
): Promise<CliResult> {
  const deps: CliDeps = typeof depsOrDir === "string" ? { migrationsDir: depsOrDir } : depsOrDir;
  const migrationsDir = deps.migrationsDir ?? DEFAULT_MIGRATIONS_DIR;
  const env = deps.env ?? process.env;
  const args = parseArgs(argv);

  try {
    if (args.command === "generate") {
      if (args.target === "hosted") {
        return {
          exitCode: 3,
          output: { ok: false, code: "gate_refused", message: "generate is local only" },
        };
      }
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

    if (args.target !== "mock" && args.target !== "hosted") {
      return {
        exitCode: 1,
        output: { ok: false, code: "invalid", message: `Unknown target "${args.target}"` },
      };
    }

    const memberCommand = MEMBER_COMMANDS.includes(args.command);
    if (memberCommand) assertMemberArgs(argv);

    const { migrations, checksums } = loadMigrationsFromDir(migrationsDir);

    if (args.target === "hosted") {
      const supported: HostedCommand[] = [
        "inspect",
        "plan",
        "verify",
        "apply",
        "seed",
        "seed-config",
        "preview-config",
        "publish-config",
        "check-config",
        "restore-config",
        "check",
        "check-user",
        "enqueue",
        "status",
        "provision-owner",
        "replace-owner",
        "provision-member",
        "open-enrolment",
        "check-members",
      ];
      if (!supported.includes(args.command as HostedCommand)) {
        return {
          exitCode: 1,
          output: { ok: false, code: "invalid", message: `Unknown command "${args.command}"` },
        };
      }
      const cmd = args.command as HostedCommand;

      // Step 1: Read gate before importing SDK or creating any client.
      const readConfig = evaluateHostedGate({
        command: "plan",
        target: "hosted",
        ...(args.project ? { project: args.project } : {}),
        env,
      });

      const factory = deps.hostedClientFactory ?? defaultHostedClientFactory;
      const { admin, rows, anonymous, signedIn, members } = await factory(readConfig);

      // Step 2: Inspect and plan.
      const inspected = await admin.inspect();
      const hasSettings = inspected.tables.some((t) => t.id === "settings");
      const ledgerEntries = hasSettings ? await readLedgerEntries(rows) : [];
      const plan = buildPlan({
        target: "hosted",
        projectId: readConfig.projectId,
        migrations,
        checksums,
        ledgerEntries,
        inspected,
        pendingFunctions: PENDING_FUNCTION_SPECS,
      });

      if (cmd === "inspect") {
        return {
          exitCode: 0,
          output: {
            ok: true,
            command: "inspect",
            target: "hosted",
            projectId: readConfig.projectId,
            databases: inspected.databases.map((d) => d.id),
            tables: inspected.tables.map((t) => t.id),
            buckets: inspected.buckets.map((b) => b.id),
            teams: inspected.teams.map((t) => t.id),
          },
        };
      }

      if (cmd === "plan") {
        return {
          exitCode: plan.hasDrift ? 2 : 0,
          output: {
            ok: !plan.hasDrift,
            command: "plan",
            target: "hosted",
            projectId: readConfig.projectId,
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

      if (cmd === "verify") {
        const verification = verifyAgainstPlan({
          target: "hosted",
          projectId: readConfig.projectId,
          migrations,
          checksums,
          ledgerEntries,
          inspected,
          pendingFunctions: PENDING_FUNCTION_SPECS,
        });
        return {
          exitCode: verification.plan.hasDrift ? 2 : verification.ok ? 0 : 1,
          output: {
            ok: verification.ok,
            command: "verify",
            target: "hosted",
            projectId: readConfig.projectId,
            planHash: verification.plan.planHash,
            createCount: verification.plan.createCount,
            matchCount: verification.plan.matchCount,
            hasDrift: verification.plan.hasDrift,
          },
        };
      }

      if (cmd === "status") {
        return {
          exitCode: 0,
          output: {
            ok: true,
            command: cmd,
            target: "hosted",
            projectId: readConfig.projectId,
            jobs: await readSyntheticJobs(rows),
          },
        };
      }

      const done = (ok: boolean, exitCode: number, data: object): CliResult => ({
        exitCode,
        output: {
          ok,
          command: cmd,
          target: "hosted",
          projectId: readConfig.projectId,
          planHash: plan.planHash,
          ...data,
        },
      });
      const schemaReady = !plan.hasDrift && plan.createCount === 0;

      // Read only. It still needs the configuration tables to exist.
      if (cmd === "preview-config" && schemaReady) {
        return done(true, 0, await previewSeedPublication(rows));
      }

      const runHostedMemberCommand = async (): Promise<CliResult> => {
        if (!members) throw new AppError("invalid", "Member commands are not available");
        const { ok, data } = await runMemberCommand(args, {
          members,
          rows,
          ...(deps.clock ? { clock: deps.clock } : {}),
        });
        return done(ok, ok ? 0 : 1, data);
      };

      // Read only. It needs the audit table to exist.
      if (cmd === "check-members" && schemaReady) return runHostedMemberCommand();

      // Step 3: Write gate with the computed plan hash before apply, seed or check.
      // A preview against an incomplete schema falls through to the refusal below.
      evaluateHostedGate({
        command: cmd === "preview-config" || cmd === "check-members" ? "plan" : cmd,
        target: "hosted",
        ...(args.project ? { project: args.project } : {}),
        ...(args.planHash ? { planHash: args.planHash } : {}),
        computedPlanHash: plan.planHash,
        env,
      });

      if (cmd === "apply") {
        const result = await applyMigrations({
          target: "hosted",
          projectId: readConfig.projectId,
          admin,
          rows,
          migrations,
          checksums,
          pendingFunctions: PENDING_FUNCTION_SPECS,
          ...(deps.pollIntervalMs !== undefined ? { pollIntervalMs: deps.pollIntervalMs } : {}),
          ...(deps.retryDelayMs !== undefined ? { retryDelayMs: deps.retryDelayMs } : {}),
          ...(deps.sleep ? { sleep: deps.sleep } : {}),
        });
        return {
          exitCode: 0,
          output: {
            ok: true,
            command: "apply",
            target: "hosted",
            projectId: readConfig.projectId,
            planHash: result.plan.planHash,
            createdCount: result.createdCount,
            ledgerWrites: result.ledgerWrites,
          },
        };
      }

      // Data commands: require a clean plan with nothing to create and no drift.
      if (!schemaReady) {
        return {
          exitCode: plan.hasDrift ? 2 : 1,
          output: {
            ok: false,
            command: cmd,
            target: "hosted",
            projectId: readConfig.projectId,
            planHash: plan.planHash,
            code: plan.hasDrift ? "drift" : "invalid",
            message: `Hosted ${cmd} requires a verified schema with no pending creates or drift`,
          },
        };
      }
      if (memberCommand) return runHostedMemberCommand();
      if (cmd === "enqueue") {
        return {
          exitCode: 0,
          output: {
            ok: true,
            command: cmd,
            target: "hosted",
            projectId: readConfig.projectId,
            created: await enqueueSyntheticJobs(rows),
          },
        };
      }

      if (cmd === "seed-config") {
        return done(true, 0, await seedConfiguration(rows));
      }

      if (cmd === "publish-config") {
        return done(true, 0, await publishSeed(rows, approvalOf(args)));
      }

      if (cmd === "check-config") {
        const checks = await runConfigChecks({ rows });
        const failed = checks.some((c) => c.status === "fail");
        return done(!failed, failed ? 1 : 0, { checks });
      }

      if (cmd === "restore-config") {
        const restored = await restoreConfiguration(rows, restoreTarget(args));
        return done(restored.ok, restored.ok ? 0 : 1, restored);
      }

      if (cmd === "check") {
        const checks = await runHostedChecks({ rows, ...(anonymous ? { anonymous } : {}) });
        const failed = checks.some((c) => c.status === "fail");
        return {
          exitCode: failed ? 1 : 0,
          output: {
            ok: !failed,
            command: "check",
            target: "hosted",
            projectId: readConfig.projectId,
            planHash: plan.planHash,
            checks,
          },
        };
      }

      if (cmd === "check-user") {
        const session = env.ARTHAVEDA_INFRA_TEST_SESSION;
        if (!session || !signedIn) {
          return {
            exitCode: 1,
            output: {
              ok: false,
              command: cmd,
              code: "invalid",
              message: "check-user needs ARTHAVEDA_INFRA_TEST_SESSION",
            },
          };
        }
        const checks = await runSignedInUserCheck(rows, signedIn(session));
        const failed = checks.some((c) => c.status === "fail");
        return {
          exitCode: failed ? 1 : 0,
          output: {
            ok: !failed,
            command: cmd,
            target: "hosted",
            projectId: readConfig.projectId,
            planHash: plan.planHash,
            checks,
          },
        };
      }

      const seedResult = await seedSyntheticFixtures(rows);
      const hasConflicts = seedResult.conflicts.length > 0;
      return {
        exitCode: hasConflicts ? 2 : 0,
        output: {
          ok: !hasConflicts,
          command: "seed",
          target: "hosted",
          projectId: readConfig.projectId,
          planHash: plan.planHash,
          created: seedResult.created,
          unchanged: seedResult.unchanged,
          conflicts: seedResult.conflicts,
        },
      };
    }

    // Mock target
    const { admin, rows, members } = loadMockState(args.stateFile);

    if (memberCommand) {
      const tables = (await admin.inspect()).tables;
      if (!args.stateFile || !tables.some((t) => t.id === "audit_logs")) {
        throw new AppError("invalid", "Run apply with the same --state file first");
      }
      const { ok, data } = await runMemberCommand(args, {
        members,
        rows,
        ...(deps.clock ? { clock: deps.clock } : {}),
      });
      if (args.command !== "check-members") saveMockState(args.stateFile, admin, rows, members);
      return {
        exitCode: ok ? 0 : 1,
        output: { ok, command: args.command, target: "mock", ...data },
      };
    }
    if (args.command === "inspect") {
      const inspected = await admin.inspect();
      return {
        exitCode: 0,
        output: {
          ok: true,
          command: "inspect",
          target: "mock",
          databases: inspected.databases.map((d) => d.id),
          tables: inspected.tables.map((t) => t.id),
          buckets: inspected.buckets.map((b) => b.id),
          teams: inspected.teams.map((t) => t.id),
        },
      };
    }

    if (args.command === "plan") {
      const inspected = await admin.inspect();
      const hasSettings = inspected.tables.some((t) => t.id === "settings");
      const plan = buildPlan({
        target: "mock",
        migrations,
        checksums,
        ledgerEntries: hasSettings ? await readLedgerEntries(rows) : [],
        inspected,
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
        pollIntervalMs: deps.pollIntervalMs ?? 0,
        retryDelayMs: deps.retryDelayMs ?? 0,
        ...(deps.sleep ? { sleep: deps.sleep } : {}),
        maxPolls: 5,
      });
      saveMockState(args.stateFile, admin, rows, members);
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
      const inspected = await admin.inspect();
      const hasSettings = inspected.tables.some((t) => t.id === "settings");
      const verification = verifyAgainstPlan({
        target: "mock",
        migrations,
        checksums,
        ledgerEntries: hasSettings ? await readLedgerEntries(rows) : [],
        inspected,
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
      saveMockState(args.stateFile, admin, rows, members);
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

    if (args.command === "preview-config") {
      return {
        exitCode: 0,
        output: {
          ok: true,
          command: "preview-config",
          target: "mock",
          ...(await previewSeedPublication(rows)),
        },
      };
    }

    if (args.command === "publish-config") {
      const published = await publishSeed(rows, approvalOf(args));
      saveMockState(args.stateFile, admin, rows, members);
      return {
        exitCode: 0,
        output: { ok: true, command: "publish-config", target: "mock", ...published },
      };
    }

    if (args.command === "restore-config") {
      const restored = await restoreConfiguration(rows, restoreTarget(args));
      saveMockState(args.stateFile, admin, rows, members);
      return {
        exitCode: restored.ok ? 0 : 1,
        output: { command: "restore-config", target: "mock", ...restored },
      };
    }

    if (args.command === "check-config") {
      const checks = await runConfigChecks({ rows });
      saveMockState(args.stateFile, admin, rows, members);
      const failed = checks.some((c) => c.status === "fail");
      return {
        exitCode: failed ? 1 : 0,
        output: { ok: !failed, command: "check-config", target: "mock", checks },
      };
    }

    if (args.command === "seed-config") {
      const seeded = await seedConfiguration(rows);
      saveMockState(args.stateFile, admin, rows, members);
      return {
        exitCode: 0,
        output: { ok: true, command: "seed-config", target: "mock", ...seeded },
      };
    }

    return {
      exitCode: 1,
      output: { ok: false, code: "invalid", message: `Unknown command "${args.command}"` },
    };
  } catch (error) {
    if (error instanceof IdentityError) {
      return {
        exitCode: 1,
        output: { ok: false, code: error.code, message: "The identity service refused this" },
      };
    }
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
        message:
          args.target !== "hosted" && !args.command.startsWith("check") && error instanceof Error
            ? error.message
            : "Request failed",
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
