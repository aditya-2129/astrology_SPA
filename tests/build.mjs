import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const marker = "private-fixture-never-public";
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
for (const folder of ["static", "server/app"]) {
  const root = join("apps/web/.next", folder);
  const assets = readdirSync(root, { recursive: true, withFileTypes: true }).filter(
    (entry) => entry.isFile() && (folder === "static" || /\.(html|rsc|body)$/.test(entry.name)),
  );
  if (!assets.length) throw new Error("No browser output found");
  for (const asset of assets) {
    if (readFileSync(join(asset.parentPath, asset.name)).includes(marker))
      throw new Error("Private build marker found in client output");
  }
  console.log("Checked", assets.length, "files in", folder);
}
