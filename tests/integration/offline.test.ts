import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "node:net";
import { expect, it } from "vitest";
import { loadEnvironment } from "../../apps/web/environment";

it("loads only the root mode and gives explicit environment settings precedence", () => {
  const dir = mkdtempSync(join(tmpdir(), "arthaveda-"));
  try {
    const file = join(dir, ".env.local");
    expect(loadEnvironment(file, {}).mode).toBe("synthetic");
    writeFileSync(file, "ARTHAVEDA_MODE=live\nNEXT_PUBLIC_FIXTURE=private-fixture");
    expect(() => loadEnvironment(file, {})).toThrow("ARTHAVEDA_MODE");
    expect(loadEnvironment(file, { ARTHAVEDA_MODE: "synthetic" })).toEqual({
      mode: "synthetic",
      liveServices: false,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
it("blocks fetch and TCP before any connection", async () => {
  await expect(fetch("https://provider.invalid")).rejects.toThrow("Network disabled");
  expect(() => connect(443, "provider.invalid")).toThrow("Network disabled");
});
