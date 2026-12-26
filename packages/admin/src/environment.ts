/**
 * Admin is closed unless configuration is complete and valid. Reads the process environment
 * only, never a file. See docs/phase-04/implementation-plan.md section 9.
 */
import { resolve, sep } from "node:path";
import { createFieldCipher, createLogger, readDataKeys, type Logger } from "@arthaveda/core";
import { DATABASE_ID, type PersonalKeys } from "@arthaveda/database";
import { createRuntime, type AdminRuntime } from "./runtime.ts";

export type AdminEnvironment = Readonly<Record<string, string | undefined>>;

export type AdminSettings =
  | { readonly mode: "off"; readonly code: string | null }
  | {
      readonly mode: "simulated";
      readonly seed: string;
      readonly stateFile: string;
      readonly origin: string;
    }
  | {
      readonly mode: "appwrite";
      readonly secret: Buffer;
      /** Null without the keys of the customer details: saved reports then stay closed. */
      readonly keys: PersonalKeys | null;
      readonly origin: string;
      readonly endpoint: string;
      readonly projectId: string;
      readonly apiKey: string;
      readonly clientAddress: string;
    };

const off = (code: string | null): AdminSettings => ({ mode: "off", code });
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost)(:\d{1,5})?$/;

function httpsOrigin(value: string | undefined): boolean {
  if (!value || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && url.origin === value;
}

function simulatedSettings(env: AdminEnvironment, headers: Headers): AdminSettings {
  // A real service or key anywhere in the environment rules the simulation out.
  const real = Object.entries(env).some(
    ([name, value]) =>
      (name.startsWith("APPWRITE_") || name.startsWith("ARTHAVEDA_INFRA_")) && Boolean(value),
  );
  if (real) return off("admin_sim_real_settings");
  const target = env.ARTHAVEDA_DATA_TARGET;
  if (target && target !== "none") return off("admin_sim_data_target");
  const seed = env.ARTHAVEDA_ADMIN_SIM_SEED;
  if (!seed || seed.length < 16) return off("admin_sim_seed");
  const file = env.ARTHAVEDA_ADMIN_SIM_STATE;
  if (!file || !resolve(file).split(sep).includes("dist")) return off("admin_sim_state");
  const host = headers.get("host") ?? "";
  if (!LOOPBACK_HOST.test(host)) return off("admin_sim_host");
  return { mode: "simulated", seed, stateFile: resolve(file), origin: `http://${host}` };
}

/** The same variables as the order form. Undefined: they are there but cannot be used. */
function personalKeys(env: AdminEnvironment, secret: Buffer): PersonalKeys | null | undefined {
  if (!env.ARTHAVEDA_DATA_KEY_V1 && !env.ARTHAVEDA_LOOKUP_KEY) return null;
  try {
    const { dataKeys, lookupKey } = readDataKeys(env);
    // One leaked value must not open everything.
    if ([...dataKeys.values(), lookupKey].some((key) => key.equals(secret))) return undefined;
    return { cipher: createFieldCipher(dataKeys), lookupKey };
  } catch {
    return undefined;
  }
}

function appwriteSettings(env: AdminEnvironment, headers: Headers): AdminSettings {
  const encoded = env.ARTHAVEDA_ADMIN_SECRET ?? "";
  const secret = Buffer.from(encoded, "base64");
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(encoded) || secret.length < 32) {
    return off("admin_secret");
  }
  const keys = personalKeys(env, secret);
  if (keys === undefined) return off("admin_data_keys");
  const origin = env.ARTHAVEDA_ADMIN_ORIGIN;
  if (!httpsOrigin(origin)) return off("admin_origin");
  const endpoint = env.APPWRITE_SITE_API_ENDPOINT;
  if (!endpoint || !URL.canParse(endpoint) || new URL(endpoint).protocol !== "https:") {
    return off("admin_endpoint");
  }
  const projectId = env.APPWRITE_SITE_PROJECT_ID;
  if (!projectId) return off("admin_project");
  const apiKey = headers.get("x-appwrite-key");
  if (!apiKey) return off("admin_key");
  return {
    mode: "appwrite",
    secret,
    keys,
    origin: origin!,
    endpoint,
    projectId,
    apiKey,
    // Set by Appwrite, replacing what a visitor sent. Other address headers can be forged.
    clientAddress: headers.get("x-appwrite-client-ip") || "unknown",
  };
}

export function readAdminSettings(env: AdminEnvironment, headers: Headers): AdminSettings {
  const identity = env.ARTHAVEDA_ADMIN_IDENTITY || "off";
  if (identity === "off") return off(null);
  if (identity === "simulated") return simulatedSettings(env, headers);
  if (identity === "appwrite") return appwriteSettings(env, headers);
  return off("admin_identity_unknown");
}

/** Null means the admin area is unavailable. */
export async function resolveAdminRuntime(
  env: AdminEnvironment,
  headers: Headers,
  logger: Logger = createLogger(),
): Promise<AdminRuntime | null> {
  const settings = readAdminSettings(env, headers);
  try {
    if (settings.mode === "off") {
      if (settings.code) {
        logger.write({
          time: new Date().toISOString(),
          level: "error",
          event: "admin",
          code: settings.code,
        });
      }
      return null;
    }
    if (settings.mode === "simulated") {
      // Loaded in this branch only.
      const { createSimulatedRuntime } = await import("./simulated/runtime.ts");
      return createSimulatedRuntime(settings, logger);
    }
    const {
      createAppwriteFileStoreFromConfig,
      createAppwriteIdentityFromConfig,
      createAppwriteExecutionClient,
      createAppwriteRowStoreFromConfig,
    } = await import("@arthaveda/database/appwrite");
    const { endpoint, projectId, apiKey } = settings;
    return createRuntime({
      mode: "appwrite",
      identity: createAppwriteIdentityFromConfig({
        endpoint,
        projectId,
        apiKey,
        onRefused: (type) =>
          logger.write({
            time: new Date().toISOString(),
            level: "error",
            event: "admin",
            code: `identity_refused:${type}`,
          }),
      }),
      wakeReports: () =>
        createAppwriteExecutionClient({ endpoint, projectId, apiKey }).wake({
          functionId: "report-engine",
          action: "drain",
          limit: 1,
        }),
      store: createAppwriteRowStoreFromConfig({
        endpoint,
        projectId,
        apiKey,
        databaseId: DATABASE_ID,
      }),
      files: createAppwriteFileStoreFromConfig({ endpoint, projectId, apiKey }),
      secret: settings.secret,
      keys: settings.keys,
      origin: settings.origin,
      clientAddress: settings.clientAddress,
      logger,
    });
  } catch {
    logger.write({
      time: new Date().toISOString(),
      level: "error",
      event: "admin",
      code: "admin_setup_failed",
    });
    return null;
  }
}
