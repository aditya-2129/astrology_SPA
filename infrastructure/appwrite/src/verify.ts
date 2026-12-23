import { buildPlan, type BuildPlanInput, type MigrationPlan } from "./plan.ts";

export interface VerifyResult {
  readonly ok: boolean;
  readonly plan: MigrationPlan;
}

export function verifyAgainstPlan(input: BuildPlanInput): VerifyResult {
  const plan = buildPlan(input);
  return {
    ok: !plan.hasDrift && plan.createCount === 0,
    plan,
  };
}
