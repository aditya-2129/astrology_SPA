import { AppError, readDataKeys } from "@arthaveda/core";

export interface DeliveryFunctionEnv {
  readonly mode: "synthetic";
  readonly dataTarget: "none" | "appwrite";
  readonly endpoint?: string;
  readonly projectId?: string;
  /** Without keys no report can be checked, so none is delivered. */
  readonly keys?: ReturnType<typeof readDataKeys>;
}

const keysIn = (input: Record<string, string | undefined>) =>
  input.ARTHAVEDA_LOOKUP_KEY || input.ARTHAVEDA_DATA_KEY_V1 ? { keys: readDataKeys(input) } : {};

export function validateDeliveryEnvironment(
  input: Record<string, string | undefined>,
): DeliveryFunctionEnv {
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
    return { mode, dataTarget, endpoint, projectId, ...keysIn(input) };
  }
  return { mode, dataTarget, ...keysIn(input) };
}
