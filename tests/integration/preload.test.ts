import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

it("rejects external TCP in Next's preload before connecting", () => {
  const child = spawnSync(
    process.execPath,
    [
      "--import",
      "./tests/loopback.mjs",
      "-e",
      'require("node:net").connect({host:"provider.invalid",port:443})',
    ],
    { encoding: "utf8" },
  );
  expect(child.status).toBe(1);
  expect(child.stderr).toContain("External TCP disabled in Next tests");
});
