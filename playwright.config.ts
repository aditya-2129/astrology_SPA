import { pathToFileURL } from "node:url";
import { defineConfig } from "@playwright/test";

const dev = process.env.E2E_DEV === "1";
const baseURL = "http://127.0.0.1:3187";
export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  forbidOnly: true,
  reporter: "list",
  use: { baseURL, serviceWorkers: "block" },
  projects: [
    {
      name: "mobile",
      use: { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true },
    },
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: dev ? "npm run dev" : "npm run start",
    url: baseURL,
    timeout: 120000,
    reuseExistingServer: false,
    env: {
      PORT: "3187",
      NODE_OPTIONS: "--import=" + pathToFileURL("tests/loopback.mjs").href,
      NEXT_TELEMETRY_DISABLED: "1",
      ARTHAVEDA_MODE: "synthetic",
      ARTHAVEDA_TEST_SECRET: "private-fixture-never-public",
    },
  },
});
