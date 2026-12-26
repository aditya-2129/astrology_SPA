import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const marker = "private-fixture-never-public";
// Server code that must never reach the browser.
const serverOnly = [
  "arthaveda-simulated-identity",
  "arthaveda-simulated-checkout",
  "arthaveda-simulated-keys",
  "arthaveda-simulated-accounts",
  "arthaveda-simulated-astrology",
  // The town list. Searches are answered by the server.
  "geonames-20",
  // Encryption belongs to the server. Found here, the core package went to the browser.
  "aes-256-gcm",
  "crypto-browserify",
  "json.astrologyapi.com",
  "x-astrologyapi-key",
  "ASTROLOGY_API_KEY",
  "ARTHAVEDA_ASTROLOGY",
  "arthaveda-simulated-writing",
  "generativelanguage.googleapis.com",
  "api.groq.com",
  "x-goog-api-key",
  "@example.test",
  "node-appwrite",
  // The complete sample and the published pages are sent as pages, never as a program.
  "arthaveda-site-readers",
  "Asha Sample",
];
// Without this path Node runs nothing, reports success, and an old build would be checked.
if (!process.env.npm_execpath) throw new Error("Start this through npm, so that it really builds.");
const result = spawnSync(process.execPath, [process.env.npm_execpath, "run", "build"], {
  stdio: "inherit",
  env: {
    ...process.env,
    NEXT_TELEMETRY_DISABLED: "1",
    ARTHAVEDA_TEST_SECRET: marker,
    NODE_OPTIONS: `--import=${new URL("./loopback.mjs", import.meta.url).href}`,
  },
});
if (result.status !== 0) process.exit(result.status ?? 1);
// The website's own server has no reason to know the calculation service or an AI provider.
const serverFiles = readdirSync("apps/web/.next/server", { recursive: true, withFileTypes: true });
for (const file of serverFiles.filter((e) => e.isFile() && /\.[cm]?js$/.test(e.name))) {
  const code = readFileSync(join(file.parentPath, file.name));
  for (const text of [
    "json.astrologyapi.com",
    "x-astrologyapi-key",
    "arthaveda-simulated-astrology",
    "arthaveda-simulated-writing",
    "generativelanguage.googleapis.com",
    "api.groq.com",
  ])
    if (code.includes(text)) throw new Error(`"${text}" found in the website server: ${file.name}`);
}
for (const folder of ["static", "server/app"]) {
  const root = join("apps/web/.next", folder);
  const assets = readdirSync(root, { recursive: true, withFileTypes: true }).filter(
    (entry) => entry.isFile() && (folder === "static" || /\.(html|rsc|body)$/.test(entry.name)),
  );
  if (!assets.length) throw new Error("No browser output found");
  for (const asset of assets) {
    if (readFileSync(join(asset.parentPath, asset.name)).includes(marker))
      throw new Error("Private build marker found in client output");
    for (const text of serverOnly) {
      if (readFileSync(join(asset.parentPath, asset.name)).includes(text))
        throw new Error(`Server-only text "${text}" found in client output: ${asset.name}`);
    }
  }
  console.log("Checked", assets.length, "files in", folder);
}
