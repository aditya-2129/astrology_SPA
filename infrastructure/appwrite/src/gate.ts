import { AppError } from "@arthaveda/core";

export type HostedCommand =
  | "plan"
  | "verify"
  | "inspect"
  | "apply"
  | "seed"
  | "seed-config"
  | "preview-config"
  | "publish-config"
  | "check"
  | "check-config"
  | "restore-config"
  | "check-user"
  | "enqueue"
  | "status"
  | "provision-owner"
  | "replace-owner"
  | "provision-member"
  | "open-enrolment"
  | "check-members";

export interface HostedGateInput {
  readonly command: HostedCommand;
  readonly target: string;
  readonly project?: string;
  readonly planHash?: string;
  readonly computedPlanHash?: string;
  readonly env: Record<string, string | undefined>;
}

export interface HostedGateConfig {
  readonly endpoint: string;
  readonly projectId: string;
  readonly apiKey: string;
  readonly mode: "read" | "apply";
}

function isAllowedEndpoint(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return host === "cloud.appwrite.io" || host.endsWith(".cloud.appwrite.io");
}

function isWriteCommand(command: HostedCommand): boolean {
  return (
    command === "apply" ||
    command === "seed" ||
    command === "seed-config" ||
    command === "publish-config" ||
    command === "check-config" ||
    command === "restore-config" ||
    command === "check" ||
    command === "check-user" ||
    command === "enqueue" ||
    command === "provision-owner" ||
    command === "replace-owner" ||
    command === "provision-member" ||
    command === "open-enrolment"
  );
}

/**
 * Validates hosted access strictly without importing node-appwrite or reading .env files.
 */
export function evaluateHostedGate(input: HostedGateInput): HostedGateConfig {
  if (input.env.CI) {
    throw new AppError("gate_refused", "Hosted operations are refused when CI is set");
  }
  if (input.env.VITEST) {
    throw new AppError("gate_refused", "Hosted operations are refused when VITEST is set");
  }
  if (input.target !== "hosted") {
    throw new AppError("gate_refused", "Hosted operations require --target hosted");
  }

  const endpoint = input.env.ARTHAVEDA_INFRA_ENDPOINT;
  const projectId = input.env.ARTHAVEDA_INFRA_PROJECT_ID;
  const apiKey = input.env.ARTHAVEDA_INFRA_API_KEY;
  const allow = input.env.ARTHAVEDA_INFRA_ALLOW;

  const missing: string[] = [];
  if (!endpoint) missing.push("ARTHAVEDA_INFRA_ENDPOINT");
  if (!projectId) missing.push("ARTHAVEDA_INFRA_PROJECT_ID");
  if (!apiKey) missing.push("ARTHAVEDA_INFRA_API_KEY");
  if (!allow) missing.push("ARTHAVEDA_INFRA_ALLOW");

  if (missing.length > 0) {
    const hasLegacy = Boolean(
      input.env.APPWRITE_ENDPOINT || input.env.APPWRITE_PROJECT_ID || input.env.APPWRITE_API_KEY,
    );
    const legacyHint = hasLegacy
      ? " (legacy APPWRITE_* variables are ignored; set ARTHAVEDA_INFRA_* variables)"
      : "";
    throw new AppError(
      "gate_refused",
      `Missing required hosted variables: ${missing.join(", ")}${legacyHint}`,
    );
  }

  if (!isAllowedEndpoint(endpoint!)) {
    throw new AppError(
      "gate_refused",
      "ARTHAVEDA_INFRA_ENDPOINT must use HTTPS under cloud.appwrite.io",
    );
  }

  if (!input.project || input.project !== projectId) {
    throw new AppError("gate_refused", "--project must match ARTHAVEDA_INFRA_PROJECT_ID");
  }

  if (allow !== "read" && allow !== "apply") {
    throw new AppError("gate_refused", "ARTHAVEDA_INFRA_ALLOW must be read or apply");
  }

  if (isWriteCommand(input.command)) {
    if (allow !== "apply") {
      throw new AppError(
        "gate_refused",
        `Command "${input.command}" requires ARTHAVEDA_INFRA_ALLOW=apply`,
      );
    }
    if (!input.planHash || !input.computedPlanHash || input.planHash !== input.computedPlanHash) {
      throw new AppError(
        "gate_refused",
        "--plan-hash must match the plan hash computed in this run",
      );
    }
  }

  return {
    endpoint: endpoint!,
    projectId: projectId!,
    apiKey: apiKey!,
    mode: allow,
  };
}
