import type { PendingFunctionSpec } from "../plan.ts";

export interface FunctionDefinition {
  readonly id: "report-engine" | "delivery-engine";
  readonly runtime: "node-24";
  readonly entrypoint: "index.mjs";
  readonly buildCommand: null;
  readonly timeoutSeconds: number;
  readonly intervalMinutes: number;
  readonly cron: null;
  readonly leaseSeconds: number;
  readonly execute: readonly string[];
  readonly scopes: readonly string[];
}

export const REQUIRED_FUNCTION_SCOPES = ["rows.read", "rows.write", "executions.write"] as const;
export const MIN_LEASE_MARGIN_SECONDS = 180;

export const FUNCTION_DEFINITIONS: readonly FunctionDefinition[] = [
  {
    id: "report-engine",
    runtime: "node-24",
    entrypoint: "index.mjs",
    buildCommand: null,
    timeoutSeconds: 900,
    intervalMinutes: 0,
    cron: null,
    leaseSeconds: 1_080,
    execute: [],
    scopes: [...REQUIRED_FUNCTION_SCOPES],
  },
  {
    id: "delivery-engine",
    runtime: "node-24",
    entrypoint: "index.mjs",
    buildCommand: null,
    timeoutSeconds: 300,
    intervalMinutes: 60,
    cron: null,
    leaseSeconds: 480,
    execute: [],
    scopes: [...REQUIRED_FUNCTION_SCOPES],
  },
];

export const PENDING_FUNCTION_SPECS: readonly PendingFunctionSpec[] = FUNCTION_DEFINITIONS.map(
  (fn) => ({
    id: fn.id,
    note: "deployment needs separate approval",
  }),
);

export function validateFunctionDefinitions(functions: readonly FunctionDefinition[]): string[] {
  const issues: string[] = [];
  if (functions.length !== 2) {
    issues.push(`Expected exactly 2 functions, got ${functions.length}`);
  }
  const expectedScopes = [...REQUIRED_FUNCTION_SCOPES].sort().join(",");
  for (const fn of functions) {
    if (fn.execute.length !== 0) {
      issues.push(`Function "${fn.id}" execute access must be empty`);
    }
    if (fn.cron !== null) {
      issues.push(`Function "${fn.id}" must not define a cron schedule`);
    }
    if (fn.intervalMinutes !== 0 && fn.intervalMinutes < 60) {
      issues.push(`Function "${fn.id}" interval must be 0 or >= 60 minutes`);
    }
    if (fn.leaseSeconds < fn.timeoutSeconds + MIN_LEASE_MARGIN_SECONDS) {
      issues.push(
        `Function "${fn.id}" lease (${fn.leaseSeconds}s) must be >= timeout + ${MIN_LEASE_MARGIN_SECONDS}s`,
      );
    }
    const actualScopes = [...fn.scopes].sort().join(",");
    if (actualScopes !== expectedScopes) {
      issues.push(`Function "${fn.id}" scopes mismatch: got [${actualScopes}]`);
    }
  }
  return issues;
}
