/** The live test tool with a stand-in for the network. It has never been run for real. */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSimulatedSender, type SimulatedFault } from "@arthaveda/astrology";
import { createLiveSender, type FetchLike } from "@arthaveda/astrology/live";
import {
  MAX_MICROS,
  MAX_REQUESTS,
  runLiveChecks,
  type LiveInput,
} from "../../scripts/astrology-live-checks.ts";

const GOOD = "madeup-good-token";
const BAD = "madeup-wrong-token";
const MARK = join(homedir(), ".arthaveda", "astrology-live-started.txt");

/** Answers like the service, from the simulated one. */
function network(fault: (no: number) => SimulatedFault | undefined = () => undefined) {
  const requests: { path: string; token: string }[] = [];
  const answers = createSimulatedSender({ fault: () => fault(requests.length) });
  const fetch: FetchLike = async (url, init) => {
    const path = url.replace("https://json.astrologyapi.com/v1/", "");
    const token = (init.headers as Record<string, string>)["x-astrologyapi-key"]!;
    requests.push({ path, token });
    const json = { headers: { "content-type": "application/json" } };
    if (token !== GOOD) return new Response("{}", { ...json, status: 401 });
    const body = JSON.parse(String(init.body)) as Record<string, number>;
    if (body.month === 13) return new Response("{}", { ...json, status: 400 });
    const reply = await answers.send({ path, body } as never, init.signal!);
    return new Response(reply.body, { ...json, status: reply.status });
  };
  return { requests, fetch };
}
const run = (fetch: FetchLike, over: Partial<LiveInput> = {}) => {
  const seen: string[] = [];
  const report = runLiveChecks({
    sender: createLiveSender({ token: GOOD, fetch }),
    wrongToken: createLiveSender({ token: BAD, fetch }),
    nowIso: "2026-12-24T12:00:00.000Z",
    timeoutMs: 200,
    onRequest: (no, path) => void seen.push(`${no} ${path}`),
    onReply: () => undefined,
    ...over,
  });
  return report.then((r) => ({ ...r, seen }));
};

describe("live test tool", () => {
  it("asks exactly the approved list, inside both limits", async () => {
    const { requests, fetch } = network();
    const report = await run(fetch);
    expect(report.stopped).toBeNull();
    const paths = requests.map((r) => r.path);
    expect(paths.slice(0, 12)).toEqual([
      "birth_details",
      "birth_details",
      "astro_details",
      "planets",
      "horo_chart/D2",
      "horo_chart/D4",
      "horo_chart/D9",
      "horo_chart/D10",
      "shadbala",
      "bhavabala",
      "sarvashtak",
      "major_vdasha",
    ]);
    expect(paths.slice(-5)).toEqual([
      "timezone_with_dst",
      "timezone_with_dst",
      "geo_details",
      "planets",
      "planets",
    ]);
    expect(report.requests).toBe(requests.length);
    expect(requests.length).toBeGreaterThanOrEqual(18);
    expect(requests.length).toBeLessThanOrEqual(MAX_REQUESTS);
    expect(report.highestMicros).toBeLessThanOrEqual(MAX_MICROS);
    expect(report.highestMicros).toBeLessThan(1_900_000);
    expect(requests.filter((r) => r.token === BAD)).toHaveLength(1);
    // Written down before the request leaves.
    expect(report.seen).toHaveLength(requests.length);
    const notes = report.results.map((r) => r.note).filter(Boolean);
    expect(notes).toEqual([
      "charts agree",
      "as expected",
      "as expected",
      expect.stringMatching(/^\d places$/),
      "same answer",
    ]);
    expect(JSON.stringify(report)).not.toMatch(/madeup-|1990|19\.07/);
  });

  it("stops when a wrong token is accepted, or the first real answer is not as expected", async () => {
    const accepting = network();
    const all: FetchLike = (url, init) =>
      accepting.fetch(url, { ...init, headers: { "x-astrologyapi-key": GOOD } });
    expect(await run(all)).toMatchObject({ stopped: "wrong_token_not_refused", requests: 1 });
    for (const fault of [{ kind: "incomplete" }, { kind: "status", status: 402 }] as const) {
      const report = await run(network((no) => (no === 2 ? fault : undefined)).fetch);
      expect(report.requests).toBe(2);
      expect(report.stopped).toBeTruthy();
    }
  });

  it("stops at the first unknown result and never repeats", async () => {
    for (const fault of [
      { kind: "lost" },
      { kind: "slow" },
      { kind: "status", status: 500 },
      { kind: "status", status: 429 },
    ] as const) {
      const { requests, fetch } = network((no) => (no === 6 ? fault : undefined));
      const report = await run(fetch, { timeoutMs: 40 });
      expect(report.stopped).toBeTruthy();
      expect(requests).toHaveLength(6);
    }
  });

  it("goes on after an answer our checks refuse, because each question is different", async () => {
    const { requests, fetch } = network((no) => (no === 9 ? { kind: "incomplete" } : undefined));
    const report = await run(fetch);
    expect(report.stopped).toBeNull();
    expect(report.results[8]).toMatchObject({ code: "answer_invalid", status: 200 });
    expect(requests.length).toBeLessThanOrEqual(MAX_REQUESTS);
  });

  it("refuses to start without the exact approval, and without a key", () => {
    const start = (args: string[]) =>
      spawnSync(process.execPath, ["scripts/astrology-live-check.ts", ...args], {
        encoding: "utf8",
        env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH } as never,
      });
    const existed = existsSync(MARK);
    for (const args of [[], ["--hosted"], ["--paid-calls-approved-up-to-inr=30"]]) {
      const result = start(args);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Refused");
    }
    // The approval alone is not enough: this test has no key to give, so nothing can be sent.
    expect(start(["--paid-calls-approved-up-to-inr=3"]).status).toBe(1);
    expect(existsSync(MARK)).toBe(existed);
    // Nothing may start it by accident.
    for (const file of ["package.json", ".github/workflows/check.yml"]) {
      expect(readFileSync(file, "utf8")).not.toContain("astrology-live");
    }
  });
});
