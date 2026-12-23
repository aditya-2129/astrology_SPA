import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { packageAllFunctions } from "../../scripts/package-functions.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const LOOPBACK_URL = pathToFileURL(join(ROOT, "tests/loopback.mjs")).href;

describe("function packaging (T-F8 to T-F10)", () => {
  it("builds reproducibly within 5 MB with no forbidden modules or secrets (T-F8, T-F9)", async () => {
    const dirA = mkdtempSync(join(tmpdir(), "av-pkg-a-"));
    const dirB = mkdtempSync(join(tmpdir(), "av-pkg-b-"));
    try {
      const mA = await packageAllFunctions(dirA);
      const mB = await packageAllFunctions(dirB);
      expect(mA).toHaveLength(2);
      expect(mA).toEqual(mB);

      for (const m of mA) {
        expect(m.totalBytes).toBeLessThanOrEqual(5 * 1024 * 1024);
        const pkg = JSON.parse(readFileSync(join(dirA, m.name, "package.json"), "utf8")) as {
          dependencies?: Record<string, string>;
        };
        expect(pkg.dependencies).toBeUndefined();
        for (const src of m.sourceInputs) {
          expect(src).not.toMatch(/^apps\/web\//);
          expect(src).not.toMatch(/^infrastructure\//);
          expect(src).not.toMatch(/typst/i);
          expect(src).not.toMatch(/\.(node|ttf|otf|woff2?)$/i);
        }
      }

      // Copy report-engine outside the repo and run under the loopback network guard (T-F10)
      const isolated = mkdtempSync(join(tmpdir(), "av-pkg-iso-"));
      try {
        cpSync(join(dirA, "report-engine"), isolated, { recursive: true });
        const entryUrl = pathToFileURL(join(isolated, "index.mjs")).href;
        const script = `
          const mod = await import(${JSON.stringify(entryUrl)});
          let out;
          await mod.default({
            req: { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 1 }) },
            res: { json(body, status) { out = { status, body }; return out; } },
            log() {},
          });
          console.log(JSON.stringify(out));
        `;
        const stdout = execFileSync(
          process.execPath,
          [`--import=${LOOPBACK_URL}`, "--input-type=module", "-e", script],
          {
            cwd: isolated,
            encoding: "utf8",
            env: { ...process.env, ARTHAVEDA_MODE: "synthetic", ARTHAVEDA_DATA_TARGET: "none" },
          },
        );
        const parsed = JSON.parse(stdout.trim()) as {
          status: number;
          body: { ok: boolean; counts: { claimed: number } };
        };
        expect(parsed.status).toBe(200);
        expect(parsed.body.ok).toBe(true);
        expect(parsed.body.counts.claimed).toBe(0);
      } finally {
        rmSync(isolated, { recursive: true, force: true });
      }
    } finally {
      rmSync(dirA, { recursive: true, force: true });
      rmSync(dirB, { recursive: true, force: true });
    }
  });
});
