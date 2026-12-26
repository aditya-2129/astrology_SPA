/**
 * Where the public pages come from. Without a setting there is no website yet. It has settings of
 * its own, so it can be open while orders are closed, and it never holds a key for personal data.
 */
import { createLogger, type Logger } from "@arthaveda/core";
import {
  DATABASE_ID,
  createSiteReader,
  scopedStore,
  type RowStore,
  type SiteReader,
} from "@arthaveda/database";
import { simulatedPlace, type CheckoutEnvironment, type SimulatedPlace } from "../environment.ts";
import { appwriteReader, readerFor } from "./readers.ts";

export type SiteSettings =
  | { readonly mode: "off"; readonly code: string | null }
  | SimulatedPlace
  | {
      readonly mode: "appwrite";
      readonly endpoint: string;
      readonly projectId: string;
      readonly apiKey: string;
    };

const off = (code: string | null): SiteSettings => ({ mode: "off", code });
const httpsOrigin = (value: string | undefined): string | null =>
  value && URL.canParse(value) && value.startsWith("https://") && new URL(value).origin === value
    ? value
    : null;

export function readSiteSettings(env: CheckoutEnvironment, headers: Headers): SiteSettings {
  const mode = env.ARTHAVEDA_SITE || "off";
  if (mode === "off") return off(null);
  if (mode === "simulated") return simulatedPlace(env, headers);
  if (mode !== "appwrite") return off("site_mode_unknown");
  const endpoint = env.APPWRITE_SITE_API_ENDPOINT ?? "";
  if (!URL.canParse(endpoint) || new URL(endpoint).protocol !== "https:") {
    return off("site_endpoint");
  }
  const projectId = env.APPWRITE_SITE_PROJECT_ID;
  if (!projectId) return off("site_project");
  const apiKey = headers.get("x-appwrite-key");
  if (!apiKey) return off("site_key");
  return { mode, endpoint, projectId, apiKey };
}

/** Complete addresses are made of this. Null: none is set, and none is ever guessed. */
export function publicOrigin(env: CheckoutEnvironment, headers: Headers): string | null {
  const settings = readSiteSettings(env, headers);
  return settings.mode === "simulated" ? settings.origin : httpsOrigin(env.ARTHAVEDA_SITE_ORIGIN);
}

/** The second lock before search engines. The first one is the mark of the release. */
export const isOpenForSearch = (env: CheckoutEnvironment): boolean =>
  env.ARTHAVEDA_SITE === "appwrite" &&
  env.ARTHAVEDA_SITE_SEARCH === "open" &&
  httpsOrigin(env.ARTHAVEDA_SITE_ORIGIN) !== null;

export interface SiteRuntime {
  readonly simulated: boolean;
  readonly store: RowStore;
  readonly reader: SiteReader;
}

export async function resolveSiteRuntime(
  env: CheckoutEnvironment,
  headers: Headers,
  logger: Logger = createLogger(),
): Promise<SiteRuntime | null> {
  const settings = readSiteSettings(env, headers);
  const onProblem = (code: string) =>
    logger.write({ time: new Date().toISOString(), level: "error", event: "site", code });
  if (settings.mode === "off") {
    if (settings.code) onProblem(settings.code);
    return null;
  }
  if (settings.mode === "simulated") {
    // Loaded in this branch only.
    const { simulatedSiteStore } = await import("../simulated/runtime.ts");
    const { seed, stateFile } = settings;
    return {
      simulated: true,
      store: scopedStore(simulatedSiteStore(seed, stateFile), "site_reader"),
      // What was changed in the simulated admin area is seen at the next visit.
      reader: readerFor(`simulated ${seed} ${stateFile}`, () =>
        createSiteReader({ onProblem, headMs: 0, liveMs: 0 }),
      ),
    };
  }
  const { createAppwriteRowStoreFromConfig } = await import("@arthaveda/database/appwrite");
  const { endpoint, projectId, apiKey } = settings;
  const store = createAppwriteRowStoreFromConfig({
    endpoint,
    projectId,
    apiKey,
    databaseId: DATABASE_ID,
  });
  return {
    simulated: false,
    store: scopedStore(store, "site_reader"),
    reader: appwriteReader(settings, onProblem),
  };
}
