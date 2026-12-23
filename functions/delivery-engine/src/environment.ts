import { AppError } from "@arthaveda/core";

export interface DeliveryFunctionEnv {
  readonly mode: "synthetic";
  readonly dataTarget: "none" | "appwrite";
  readonly endpoint?: string;
  readonly projectId?: string;
}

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
    return { mode, dataTarget, endpoint, projectId };
  }
  return { mode, dataTarget };
}
