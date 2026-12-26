import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { defineConfig } from "@playwright/test";

const dev = process.env.E2E_DEV === "1";

// One server for each screen size: there is one owner account, and changes last until the server
// stops. E2E_PROJECT runs a single one. Two development servers cannot share one folder, so
// development mode always runs one, the phone unless told otherwise.
const PORTS = { mobile: 3187, desktop: 3188 } as const;
type Name = keyof typeof PORTS;
// The local hosted sign-in tool starts the built app itself, so it has no server here.
const HOSTED = "hosted-local";
const HOSTED_FILES = "admin-hosted-local.spec.ts";
const only = process.env.E2E_PROJECT ?? (dev ? "mobile" : "");
if (only && !(only in PORTS) && (only !== HOSTED || dev)) {
  throw new Error("E2E_PROJECT must be mobile, desktop or, for the built app, hosted-local");
}
const names = (Object.keys(PORTS) as Name[]).filter((name) => !only || name === only);
const address = (name: Name) => `http://127.0.0.1:${PORTS[name]}`;

// Made up for each run. The test workers inherit it.
const seed = (process.env.ARTHAVEDA_ADMIN_SIM_SEED ??= randomBytes(24).toString("hex"));
const stateFile = (name: Name) => resolve(`dist/e2e-admin-state-${name}.json`);

const SCREENS = {
  mobile: { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true },
  desktop: { viewport: { width: 1280, height: 800 } },
};

// The simulated admin refuses to run next to a real setting, so blank any this machine has.
const blanked = Object.fromEntries(
  Object.keys(process.env)
    .filter((name) => name.startsWith("APPWRITE_") || name.startsWith("ARTHAVEDA_INFRA_"))
    .map((name) => [name, ""]),
);

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  forbidOnly: true,
  reporter: "list",
  ...(only ? { outputDir: `test-results/${only}` } : {}),
  use: { serviceWorkers: "block" },
  projects: [
    ...names.map((name) => ({
      name,
      testIgnore: HOSTED_FILES,
      use: { ...SCREENS[name], baseURL: address(name) },
    })),
    ...(!only || only === HOSTED
      ? [{ name: HOSTED, testMatch: HOSTED_FILES, use: SCREENS.desktop }]
      : []),
  ],
  webServer: names.map((name) => ({
    command: `node scripts/admin-sim-state.ts "${stateFile(name)}" && npm run ${dev ? "dev" : "start"}`,
    url: address(name),
    timeout: 120000,
    reuseExistingServer: false,
    env: {
      ...blanked,
      PORT: String(PORTS[name]),
      NODE_OPTIONS:
        "--import=" +
        pathToFileURL("tests/loopback.mjs").href +
        (process.env.E2E_PROCESS_ORDERS === "1"
          ? " --import=" + pathToFileURL("scripts/simulated-workers.ts").href
          : ""),
      ARTHAVEDA_SIM_WORKERS: process.env.E2E_PROCESS_ORDERS === "1" ? "1" : "0",
      NEXT_TELEMETRY_DISABLED: "1",
      ARTHAVEDA_MODE: "synthetic",
      ARTHAVEDA_TEST_SECRET: "private-fixture-never-public",
      ARTHAVEDA_DATA_TARGET: "none",
      ARTHAVEDA_ADMIN_IDENTITY: "simulated",
      ARTHAVEDA_SITE: "simulated",
      ARTHAVEDA_CHECKOUT: "simulated",
      ARTHAVEDA_ACCOUNTS: "simulated",
      ARTHAVEDA_ADMIN_SIM_SEED: seed,
      ARTHAVEDA_ADMIN_SIM_STATE: stateFile(name),
    },
  })),
});
