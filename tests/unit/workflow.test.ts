/** GitHub runs the parts of `npm run check` side by side. None may get lost. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const workflow = read(".github/workflows/check.yml");
const { scripts } = JSON.parse(read("package.json")) as { scripts: Record<string, string> };

describe("the check on GitHub", () => {
  it("runs every part of `npm run check`", () => {
    const parts = scripts.check!.split(" && ");
    expect(parts.length).toBeGreaterThan(5);
    const runs = [...workflow.matchAll(/run: (.+)/g)].map((m) => m[1]!.replace("npm exec -- ", ""));
    for (const part of parts) expect(runs, part).toContain(part);
  });

  it("runs every browser project, on the built app and in development mode", () => {
    const projects = read("playwright.config.ts");
    const ports = /const PORTS = \{ (.+) \}/.exec(projects)![1]!;
    const sizes = [...ports.matchAll(/(\w+):/g)].map((m) => m[1]);
    expect(workflow).toContain(`project: [${sizes.join(", ")}]`);
    expect(workflow).toContain("mode: [development, built]");
    const hosted = /const HOSTED = "(.+)"/.exec(projects)![1]!;
    expect(workflow).toContain(`- mode: built\n            project: ${hosted}\n`);
  });

  it("runs the worker exercise in each development browser job", () => {
    const step = workflow.split("  browser:\n")[1]!.split("  check:\n")[0]!;
    expect(step).toContain("E2E_PROJECT: ${{ matrix.project }}");
    expect(step).toContain(`if: matrix.mode == 'development'
        run: npm run test:e2e -- processing.spec.ts
        env:
          E2E_DEV: "1"
          E2E_PROCESS_ORDERS: "1"`);
  });

  it("cannot pass when a part failed, and holds no secret", () => {
    const jobs = [...workflow.matchAll(/^ {2}([a-z]+):\n(?= {4})/gm)].map((m) => m[1]);
    const parts = jobs.filter((job) => job !== "check" && job !== "push");
    expect(parts).toEqual(["code", "browser"]);
    expect(workflow).toContain(`needs: [${parts.join(", ")}]`);
    for (const job of parts) expect(workflow).toContain(`needs.${job}.result }}" = success`);
    expect(workflow).not.toMatch(/secrets\.|continue-on-error/);
  });
});
