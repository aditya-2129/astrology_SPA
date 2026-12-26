/**
 * Guest orders are closed unless configuration is complete and valid. Reads the process
 * environment only, never a file. See docs/phase-05/implementation-plan.md section 10.
 */
import { resolve, sep } from "node:path";
import { createFieldCipher, createLogger, readKey, type Logger } from "@arthaveda/core";
import { DATABASE_ID } from "@arthaveda/database";
import { createCheckoutRuntime, type CheckoutRuntime } from "./runtime.ts";
import { appwriteReader } from "./site/readers.ts";

export type CheckoutEnvironment = Readonly<Record<string, string | undefined>>;

export type CheckoutSettings =
  | { readonly mode: "off"; readonly code: string | null }
  | SimulatedPlace
  | {
      readonly mode: "appwrite";
      readonly dataKeys: ReadonlyMap<number, Buffer>;
      readonly lookupKey: Buffer;
      readonly guestSecret: Buffer;
      readonly origin: string;
      readonly endpoint: string;
      readonly projectId: string;
      readonly apiKey: string;
      readonly clientAddress: string;
    };

const off = (code: string | null): CheckoutSettings => ({ mode: "off", code });
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost)(:\d{1,5})?$/;

export interface SimulatedPlace {
  readonly mode: "simulated";
  readonly seed: string;
  readonly stateFile: string;
  readonly origin: string;
}
/** The same refusals as the simulated admin area, whose made-up state it shares. */
export function simulatedPlace(
  env: CheckoutEnvironment,
  headers: Headers,
): SimulatedPlace | { readonly mode: "off"; readonly code: string } {
  const off = (code: string) => ({ mode: "off", code }) as const;
  const real = Object.entries(env).some(
    ([name, value]) =>
      (name.startsWith("APPWRITE_") || name.startsWith("ARTHAVEDA_INFRA_")) && Boolean(value),
  );
  if (real) return off("checkout_sim_real_settings");
  const target = env.ARTHAVEDA_DATA_TARGET;
  if (target && target !== "none") return off("checkout_sim_data_target");
  const seed = env.ARTHAVEDA_ADMIN_SIM_SEED;
  if (!seed || seed.length < 16) return off("checkout_sim_seed");
  const file = env.ARTHAVEDA_ADMIN_SIM_STATE;
  if (!file || !resolve(file).split(sep).includes("dist")) return off("checkout_sim_state");
  const host = headers.get("host") ?? "";
  if (!LOOPBACK_HOST.test(host)) return off("checkout_sim_host");
  return { mode: "simulated", seed, stateFile: resolve(file), origin: `http://${host}` };
}

function appwriteSettings(env: CheckoutEnvironment, headers: Headers): CheckoutSettings {
  const dataKeys = new Map<number, Buffer>();
  for (const version of [1, 2]) {
    const text = env[`ARTHAVEDA_DATA_KEY_V${version}`];
    if (!text) continue;
    const bytes = readKey(text);
    if (!bytes) return off("checkout_data_key");
    dataKeys.set(version, bytes);
  }
  if (!dataKeys.has(1)) return off("checkout_data_key");
  const lookupKey = readKey(env.ARTHAVEDA_LOOKUP_KEY);
  if (!lookupKey) return off("checkout_lookup_key");
  const guestSecret = readKey(env.ARTHAVEDA_GUEST_SECRET);
  if (!guestSecret) return off("checkout_guest_secret");
  // One leaked value must not open everything.
  const all = [...dataKeys.values(), lookupKey, guestSecret].map((k) => k.toString("hex"));
  if (new Set(all).size !== all.length) return off("checkout_keys_repeated");

  const origin = env.ARTHAVEDA_CHECKOUT_ORIGIN ?? "";
  const secure = (value: string) =>
    URL.canParse(value) && new URL(value).protocol === "https:" ? new URL(value) : null;
  if (secure(origin)?.origin !== origin) return off("checkout_origin");
  const endpoint = env.APPWRITE_SITE_API_ENDPOINT ?? "";
  if (!secure(endpoint)) return off("checkout_endpoint");
  const projectId = env.APPWRITE_SITE_PROJECT_ID;
  if (!projectId) return off("checkout_project");
  const apiKey = headers.get("x-appwrite-key");
  if (!apiKey) return off("checkout_key");
  return {
    mode: "appwrite",
    dataKeys,
    lookupKey,
    guestSecret,
    origin,
    endpoint,
    projectId,
    apiKey,
    // Set by Appwrite, replacing what a visitor sent. Other address headers can be forged.
    clientAddress: headers.get("x-appwrite-client-ip") || "unknown",
  };
}

export function readCheckoutSettings(env: CheckoutEnvironment, headers: Headers): CheckoutSettings {
  const mode = env.ARTHAVEDA_CHECKOUT || "off";
  if (mode === "off") return off(null);
  if (mode === "simulated") return simulatedPlace(env, headers);
  if (mode === "appwrite") return appwriteSettings(env, headers);
  return off("checkout_mode_unknown");
}

/** Customer accounts use the same store and keys, so they build it here too. */
export async function checkoutRuntimeFrom(
  settings: Exclude<CheckoutSettings, { mode: "off" }>,
  logger: Logger,
): Promise<CheckoutRuntime> {
  if (settings.mode === "simulated") {
    // Loaded in this branch only.
    const { createSimulatedCheckout } = await import("./simulated/runtime.ts");
    return createSimulatedCheckout(settings, logger);
  }
  const {
    createAppwriteFileStoreFromConfig,
    createAppwriteExecutionClient,
    createAppwriteRowStoreFromConfig,
  } = await import("@arthaveda/database/appwrite");
  const { endpoint, projectId, apiKey } = settings;
  return createCheckoutRuntime({
    mode: "appwrite",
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
    site: appwriteReader(settings, (code) =>
      logger.write({ time: new Date().toISOString(), level: "error", event: "site", code }),
    ),
    files: createAppwriteFileStoreFromConfig({ endpoint, projectId, apiKey }),
    keys: { cipher: createFieldCipher(settings.dataKeys), lookupKey: settings.lookupKey },
    guestSecret: settings.guestSecret,
    origin: settings.origin,
    clientAddress: settings.clientAddress,
    logger,
  });
}

/** Null means orders are paused. The rest of the website keeps working. */
export async function resolveCheckoutRuntime(
  env: CheckoutEnvironment,
  headers: Headers,
  logger: Logger = createLogger(),
): Promise<CheckoutRuntime | null> {
  const settings = readCheckoutSettings(env, headers);
  const report = (code: string) =>
    logger.write({ time: new Date().toISOString(), level: "error", event: "checkout", code });
  try {
    if (settings.mode === "off") {
      if (settings.code) report(settings.code);
      return null;
    }
    return await checkoutRuntimeFrom(settings, logger);
  } catch {
    report("checkout_setup_failed");
    return null;
  }
}
