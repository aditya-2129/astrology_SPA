/** The second live test tool with a stand-in for the network. It has never been run for real. */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSimulatedSender, type SimulatedFault } from "@arthaveda/astrology";
import { createLiveSender, type FetchLike } from "@arthaveda/astrology/live";
import {
  MORE_MICROS,
  MORE_REQUESTS,
  runMoreLiveChecks,
} from "../../scripts/astrology-live-more-checks.ts";

const MARK = join(homedir(), ".arthaveda", "astrology-live-more-started.txt");

async function run(fault: (no: number) => SimulatedFault | undefined = () => undefined) {
  const requests: string[] = [];
  const seen: string[] = [];
  const answers = createSimulatedSender({ fault: () => fault(requests.length) });
  const fetch: FetchLike = async (url, init) => {
    const path = url.replace("https://json.astrologyapi.com/v1/", "");
    requests.push(path);
    const json = { headers: { "content-type": "application/json" }, status: 200 };
    if (path === "planet_panchang") return new Response("[]", json);
    const body = JSON.parse(String(init.body)) as Record<string, number>;
    const reply = await answers.send({ path, body } as never, init.signal!);
    return new Response(reply.body, { ...json, status: reply.status });
  };
  const report = await runMoreLiveChecks({
    sender: createLiveSender({ token: "madeup-good-token", fetch }),
    nowIso: "2026-12-25T12:00:00.000Z",
    timeoutMs: 100,
    onRequest: (no, path) => void seen.push(`${no} ${path}`),
    onReply: () => undefined,
  });
  return { ...report, asked: requests, seen };
}

describe("second live test tool", () => {
  it("asks exactly the list of the plan, inside both limits", async () => {
    const report = await run();
    expect(report.stopped).toBeNull();
    expect(report.asked.slice(0, 6)).toEqual(Array(6).fill("planets"));
    expect(report.asked.slice(6, 10)).toEqual(Array(4).fill("timezone_with_dst"));
    expect(report.asked.slice(-2)).toEqual(["planet_panchang", "planet_panchang"]);
    expect([23, 24]).toContain(report.asked.length);
    expect(report.asked.length).toBeLessThanOrEqual(MORE_REQUESTS);
    expect(report.highestMicros).toBeLessThanOrEqual(2_400_000);
    expect(report.highestMicros).toBeLessThan(MORE_MICROS);
    expect(report.seen).toHaveLength(report.asked.length);
    const charts = report.results.filter((r) => r.path !== "timezone_with_dst").slice(0, -2);
    expect(charts.filter((r) => r.code !== "ok")).toEqual([]);
    expect(JSON.stringify(report)).not.toMatch(/madeup-|1943|79\.08/);
  });

  it("stops when the wartime chart differs, and at the first unknown result", async () => {
    expect(await run(() => ({ kind: "incomplete" }))).toMatchObject({
      stopped: "wartime_chart_differs",
      requests: 1,
    });
    for (const fault of [
      { kind: "lost" },
      { kind: "slow" },
      { kind: "status", status: 500 },
      { kind: "status", status: 402 },
    ] as const) {
      const report = await run((no) => (no === 5 ? fault : undefined));
      expect(report.stopped).toBeTruthy();
      expect(report.asked).toHaveLength(5);
    }
  });

  it("refuses to start without the exact approval, and without a key", () => {
    const start = (args: string[]) =>
      spawnSync(process.execPath, ["scripts/astrology-live-more.ts", ...args], {
        encoding: "utf8",
        env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH } as never,
      });
    const existed = existsSync(MARK);
    // The words of the first tool do not open this one.
    for (const args of [[], ["--paid-calls-approved-up-to-inr=3"], ["--hosted"]]) {
      const result = start(args);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Refused");
    }
    // This test has no key to give, so nothing can be sent.
    expect(start(["--second-paid-test-approved-up-to-inr=3"]).status).toBe(1);
    expect(existsSync(MARK)).toBe(existed);
    for (const file of ["package.json", ".github/workflows/check.yml"]) {
      expect(readFileSync(file, "utf8")).not.toContain("astrology-live");
    }
  });
});
