import { readAstrologyMode } from "@arthaveda/astrology";
import { AppError, readKey } from "@arthaveda/core";

export interface ReportFunctionEnv {
  readonly mode: "synthetic";
  readonly dataTarget: "none" | "appwrite";
  readonly endpoint?: string;
  readonly projectId?: string;
  /** Only with ARTHAVEDA_ASTROLOGY=simulated. There is no value for live use. */
  readonly calculation?: {
    readonly dataKeys: ReadonlyMap<number, Buffer>;
    readonly lookupKey: Buffer;
  };
}

function calculationKeys(input: Record<string, string | undefined>) {
  if (readAstrologyMode(input) === "off") return {};
  const dataKeys = new Map<number, Buffer>();
  for (const version of [1, 2]) {
    const text = input[`ARTHAVEDA_DATA_KEY_V${version}`];
    if (!text && version > 1) continue;
    const bytes = readKey(text);
    if (!bytes) throw new AppError("invalid_env", `ARTHAVEDA_DATA_KEY_V${version} is not a key`);
    dataKeys.set(version, bytes);
  }
  const lookupKey = readKey(input.ARTHAVEDA_LOOKUP_KEY);
  if (!lookupKey) throw new AppError("invalid_env", "ARTHAVEDA_LOOKUP_KEY is not a key");
  const all = [...dataKeys.values(), lookupKey].map((key) => key.toString("hex"));
  if (new Set(all).size !== all.length) throw new AppError("invalid_env", "Keys must differ");
  return { calculation: { dataKeys, lookupKey } };
}

export function validateReportEnvironment(
  input: Record<string, string | undefined>,
): ReportFunctionEnv {
  const mode = input.ARTHAVEDA_MODE ?? "synthetic";
  if (mode !== "synthetic") {
    throw new AppError("invalid_env", "ARTHAVEDA_MODE must be synthetic");
  }
  const dataTarget = input.ARTHAVEDA_DATA_TARGET ?? "none";
  if (dataTarget !== "none" && dataTarget !== "appwrite") {
    throw new AppError("invalid_env", "ARTHAVEDA_DATA_TARGET must be none or appwrite");
  }
  if (dataTarget === "appwrite") {
    const endpoint = input.APPWRITE_FUNCTION_API_ENDPOINT;
    if (!endpoint) {
      throw new AppError("invalid_env", "Missing required variable APPWRITE_FUNCTION_API_ENDPOINT");
    }
    const projectId = input.APPWRITE_FUNCTION_PROJECT_ID;
    if (!projectId) {
      throw new AppError("invalid_env", "Missing required variable APPWRITE_FUNCTION_PROJECT_ID");
    }
    return { mode, dataTarget, endpoint, projectId, ...calculationKeys(input) };
  }
  return { mode, dataTarget, ...calculationKeys(input) };
}
