/** Works through the approved list with simulated answers, and with everything that can go wrong. */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FREE_MODELS, MOST_REQUESTS, type AiRequest } from "@arthaveda/writing";
import { readWorkshop } from "../../scripts/ai-writing-files.ts";
import { STEPS, approvedList } from "../../scripts/ai-writing-list.ts";
import { runList, type RunInput, type SavedAnswer } from "../../scripts/ai-writing-runs.ts";
import { copiedAnswer, copyingSender } from "../../scripts/ai-writing-simulated.ts";

const { library, keys, settings, planted, prompts } = readWorkshop();
const list = approvedList(prompts, library, keys, planted);
const START = Date.parse("2026-12-26T10:00:00.000Z");
type Fault = NonNullable<Parameters<typeof copyingSender>[1]>["fault"];

let dir: string;
let time: number;
let sent: { request: AiRequest; at: number }[];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "writing-"));
  time = START;
  sent = [];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const places = () => join(dir, "places");
const answers = () => join(dir, "answers");
function run(over: Partial<RunInput> & { fault?: Fault; answer?: typeof copiedAnswer } = {}) {
  const { fault, answer = copiedAnswer, ...rest } = over;
  const sender = (provider: "gemini" | "groq") =>
    copyingSender(provider, {
      answer,
      fault: (request, n) => {
        sent.push({ request, at: time });
        return fault?.(request, n);
      },
    });
  return runList({
    list,
    settings,
    steps: STEPS,
    senders: { gemini: sender("gemini"), groq: sender("groq") },
    places: places(),
    answers: answers(),
    now: () => time,
    sleep: async (ms) => void (time += ms),
    say: () => undefined,
    ...rest,
  });
}
const saved = () =>
  readdirSync(answers()).map(
    (f) => JSON.parse(readFileSync(join(answers(), f), "utf8")) as SavedAnswer,
  );
const taken = () => readdirSync(places()).filter((f) => /^\d\d\.json$/.test(f));
const isHello = (r: AiRequest) => r.input.includes('"task":"hello"');
const of = (model: string) => sent.filter((s) => s.request.model === model).length;

describe("the approved list", () => {
  it("is asked once, and a second run reads what is saved and sends nothing", async () => {
    expect(await run()).toBe("complete");
    expect(sent).toHaveLength(47);
    expect(saved()).toHaveLength(47);
    const chapters = saved().filter((s) => s.line.startsWith("L2"));
    expect(chapters).toHaveLength(18);
    for (const { result, line } of chapters) {
      expect(result, line).toMatchObject({ verdict: { passed: true } });
    }
    expect(saved()[0]).toMatchObject({ mode: "simulated", promptVersion: 1, tokensIn: null });
    // Also after the project was cleaned.
    rmSync(answers(), { recursive: true });
    expect(await run()).toBe("complete");
    expect(sent).toHaveLength(47);
    expect(existsSync(join(places(), "running.txt"))).toBe(false);
  });

  it("goes on from the 31 places used before Helium joined", async () => {
    mkdirSync(places(), { recursive: true });
    const startedAt = new Date(time - 3_600_000).toISOString();
    const put = (no: number, line: string, outcome: string) => {
      const name = `${String(no).padStart(2, "0")}.json`;
      writeFileSync(join(places(), name), JSON.stringify({ no, line, startedAt, outcome }));
    };
    for (const no of [1, 20, 21]) put(no, "L1 gemini-3.8-flash", "lost");
    const isOld = (no: number) => (no >= 23 && no <= 31) || (no >= 34 && no <= 52);
    for (const { no, id } of list.lines.filter((l) => isOld(l.no))) put(no, id, "answered");
    expect(taken()).toHaveLength(31);
    expect(await run()).toBe("complete");
    expect(of("gemini-helium")).toBe(19);
    expect(sent).toHaveLength(19);
    expect(taken()).toHaveLength(50);
  });

  it("keeps the pace of each provider", async () => {
    await run({ senders: { groq: copyingSender("groq", { fault: slowly }) } });
    function slowly(request: AiRequest) {
      sent.push({ request, at: time });
      return undefined;
    }
    const gaps = sent.slice(1).map((s, i) => s.at - sent[i]!.at);
    expect(sent).toHaveLength(19);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(60_000);
  });

  it("never passes the maximum, however often it runs and whatever fails", async () => {
    for (const fault of ["lost", "answer_unusable", "not_sent", undefined] as const) {
      for (let day = 0; day < 3; day += 1) {
        await run({ fault: (r) => (isHello(r) ? undefined : fault) });
        time += 86_400_000;
      }
    }
    expect(sent.length).toBeLessThanOrEqual(55);
    for (const model of Object.keys(FREE_MODELS) as (keyof typeof FREE_MODELS)[]) {
      expect(of(model), model).toBeLessThanOrEqual(MOST_REQUESTS[model]);
    }
    expect(taken().length).toBe(sent.length);
  });

  it("asks nothing else before the first harmless request was answered", async () => {
    expect(await run({ steps: ["L2", "L5"] })).toBe("partly");
    expect(sent).toHaveLength(0);
    expect(await run({ fault: () => "answer_unusable" })).toBe("partly");
    expect(sent.every((s) => isHello(s.request))).toBe(true);
    // The smaller Google model has no reserve.
    expect(sent).toHaveLength(5);
    expect(of("gemini-3.8-flash")).toBe(0);
  });
});

describe("when something goes wrong", () => {
  it("lost, slow and broken answers get one more try from the reserve", async () => {
    const main = "gemini-helium";
    const quick = { ...settings, waitSeconds: 0.02 };
    let n = 0;
    const fault: Fault = (r) =>
      r.model === main && r.input.includes('"chapter"') && !isHello(r) && (n += 1) === 1
        ? "slow"
        : undefined;
    expect(await run({ steps: ["L1", "L2"], settings: quick, fault })).toBe("complete");
    expect(of(main)).toBe(8);
    expect(taken()).toContain("32.json");
    const first = JSON.parse(readFileSync(join(places(), "03.json"), "utf8")) as object;
    expect(first).toMatchObject({ outcome: "lost" });
  });

  it("an answer of the wrong form is kept, counted, and asked once more", async () => {
    let n = 0;
    const answer = (r: AiRequest) =>
      r.model === "openai/gpt-oss-120b" && !isHello(r) && (n += 1) <= 2
        ? "Here is your chapter: {"
        : copiedAnswer(r);
    expect(await run({ steps: ["L1", "L2"], answer })).toBe("partly");
    const broken = saved().filter((s) => s.result === null);
    expect(broken.map((s) => s.no)).toEqual([35, 54]);
    expect(of("openai/gpt-oss-120b")).toBe(8);
  });

  it("an answer refused by the checks is a result and not asked again", async () => {
    const answer = (r: AiRequest) => copiedAnswer(r).replaceAll("considerable", "enormous");
    expect(await run({ steps: ["L1", "L2"], answer })).toBe("complete");
    expect(sent).toHaveLength(21);
    const refused = saved().filter((s) => JSON.stringify(s.result).includes('"passed":false'));
    expect(refused).toHaveLength(3);
  });

  it("a used-up quota stops this provider for the day, and no other model steps in", async () => {
    const fault: Fault = (r) => (r.model === "gemini-helium" && !isHello(r) ? "quota" : undefined);
    expect(await run({ steps: ["L1", "L2"], fault })).toBe("partly");
    expect(of("gemini-helium")).toBe(2);
    expect(of("gemini-3.5-flash-lite")).toBe(0);
    expect(of("openai/gpt-oss-120b")).toBe(7);
    const before = sent.length;
    expect(await run({ steps: ["L1", "L2"] })).toBe("partly");
    expect(sent).toHaveLength(before);
    time = Date.parse("2026-12-27T08:01:00.000Z");
    await run({ steps: ["L1", "L2"] });
    expect(of("gemini-3.5-flash-lite")).toBe(7);
    // The line that was refused is not lost. It takes a place of the reserve.
    expect(of("gemini-helium")).toBe(8);
    expect(taken()).toContain("32.json");
  });

  it("any sign of billing stops everything, also the other provider and later runs", async () => {
    const fault: Fault = (r) => (r.model === "gemini-helium" ? "billing" : undefined);
    expect(await run({ fault })).toBe("stopped");
    expect(of("gemini-helium")).toBe(1);
    expect(of("openai/gpt-oss-120b")).toBeLessThanOrEqual(1);
    const before = sent.length;
    time += 7 * 86_400_000;
    expect(await run()).toBe("stopped");
    expect(sent).toHaveLength(before);
  });

  it("a provider that is down is tried once more after a minute, then left alone", async () => {
    const fault: Fault = (r) => (r.model.startsWith("gemini") ? "unavailable" : undefined);
    expect(await run({ steps: ["L1"], fault })).toBe("partly");
    const google = sent.filter((s) => s.request.model.startsWith("gemini"));
    expect(google).toHaveLength(2);
    expect(google[1]!.at - google[0]!.at).toBeGreaterThanOrEqual(60_000);
    expect(of("openai/gpt-oss-120b")).toBe(1);
  });

  it("a provider that was down may be asked by a later run, from the reserve only", async () => {
    const fault: Fault = (r) => (r.model === "gemini-helium" ? "unavailable" : undefined);
    for (let day = 0; day < 6; day += 1) await run({ steps: ["L1"], fault });
    // Its own place and the three of the reserve.
    expect(of("gemini-helium")).toBe(4);
    rmSync(places(), { recursive: true });
    sent = [];
    await run({ steps: ["L1"], fault });
    expect(await run({ steps: ["L1"] })).toBe("complete");
    expect(of("gemini-helium")).toBe(3);
  });

  it("a refused key, a wrong request and a withdrawn model stop the provider at once", async () => {
    for (const code of ["refused", "bad_request", "model_gone"] as const) {
      rmSync(places(), { recursive: true, force: true });
      sent = [];
      const fault: Fault = (r) => (r.model.startsWith("gemini") ? code : undefined);
      expect(await run({ steps: ["L1"], fault }), code).toBe("partly");
      expect(
        sent.filter((s) => s.request.model.startsWith("gemini")),
        code,
      ).toHaveLength(1);
    }
  });

  it("two runs at the same moment: only one works", async () => {
    const both = await Promise.allSettled([run(), run()]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(sent).toHaveLength(47);
  });

  it("a broken run still counts, and its lock waits for a person", async () => {
    await run({ steps: ["L1"] });
    const lockFile = join(places(), "running.txt");
    writeFileSync(lockFile, "999999999");
    const started = { no: 3, line: list.lines[1]!.id, startedAt: new Date(time).toISOString() };
    writeFileSync(join(places(), "03.json"), JSON.stringify(started));
    const kept = readFileSync(join(places(), "03.json"), "utf8");
    await expect(run({ steps: ["L2"] })).rejects.toThrow("another run is at work");
    expect(sent).toHaveLength(3);
    rmSync(lockFile);
    expect(await run({ steps: ["L2"] })).toBe("complete");
    expect(readFileSync(join(places(), "03.json"), "utf8")).toBe(kept);
    expect(taken()).toContain("32.json");
  });

  it("a stop holds when its file cannot be written, for both providers and later runs", async () => {
    await run({ steps: ["L1"] });
    const fault: Fault = (r) => {
      if (r.model !== "gemini-helium") return undefined;
      // A folder stands where the file should go, so writing it fails.
      mkdirSync(join(places(), "stopped.txt"));
      return "billing";
    };
    expect(await run({ fault })).toBe("stopped");
    const after = sent.length;
    expect(after).toBeLessThanOrEqual(5);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent).toHaveLength(after);
    rmSync(join(places(), "stopped.txt"), { recursive: true });
    expect(await run()).toBe("stopped");
    expect(sent).toHaveLength(after);
  });

  it("a stop that cannot be written anywhere keeps the lock", async () => {
    await run({ steps: ["L1"] });
    const fault: Fault = (r) => {
      if (r.model !== "gemini-helium") return undefined;
      mkdirSync(join(places(), "stopped.txt"));
      rmSync(join(places(), "03.json"));
      mkdirSync(join(places(), "03.json"));
      return "billing";
    };
    expect(await run({ fault })).toBe("stopped");
    const after = sent.length;
    rmSync(join(places(), "stopped.txt"), { recursive: true });
    rmSync(join(places(), "03.json"), { recursive: true });
    await expect(run()).rejects.toThrow("Refused");
    expect(sent).toHaveLength(after);
  });

  it("a file error in one provider stops the other before the lock is gone", async () => {
    await run({ steps: ["L1"] });
    const fault: Fault = (r) => {
      if (r.model.startsWith("gemini")) rmSync(answers(), { recursive: true, force: true });
      return undefined;
    };
    await expect(run({ fault })).rejects.toThrow();
    const after = sent.length;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent).toHaveLength(after);
    expect(after).toBeLessThanOrEqual(6);
  });

  it("a real run asks the rest only when the first request was answered in an earlier run", async () => {
    expect(await run({ isFirstSeparate: true })).toBe("partly");
    expect(sent).toHaveLength(3);
    expect(await run({ isFirstSeparate: true })).toBe("complete");
    expect(sent).toHaveLength(47);
  });

  it("a pause that cannot be read counts as a pause", async () => {
    await run({ steps: ["L1"] });
    writeFileSync(join(places(), "paused-gemini.txt"), "");
    expect(await run({ steps: ["L2"] })).toBe("partly");
    expect(sent.filter((s) => s.request.model.startsWith("gemini"))).toHaveLength(2);
  });

  it("settings can lower the limits and never raise them", async () => {
    const lower = {
      ...settings,
      requestsAtMost: { ...MOST_REQUESTS, "gemini-helium": 3 },
    };
    expect(await run({ settings: lower })).toBe("partly");
    expect(of("gemini-helium")).toBe(3);
  });
});

describe("the operator's command", () => {
  const command = (...args: string[]) =>
    spawnSync(process.execPath, ["scripts/ai-writing.ts", ...args], {
      encoding: "utf8",
      env: { ...process.env, GEMINI_API_KEY: "", GROQ_API_KEY: "", HOME: dir, USERPROFILE: dir },
    });

  it("sends nothing real without both looks at the account, and without a key", () => {
    for (const [args, says] of [
      [["--live"], "no account was shown to be free"],
      [["--live", "--account-shown-free=gemini"], "not seen on the same account"],
      [["--live", "--steps=L1", "--account-shown-free=gemini"], "GEMINI_API_KEY is missing"],
      [["--live", "--steps=L1", "--account-shown-free=groq"], "GROQ_API_KEY is missing"],
      [["--live", "--steps=L9", "--account-shown-free=groq"], "It stopped with an error."],
    ] as const) {
      const result = command(...args);
      expect(result.status, args.join(" ")).toBe(1);
      expect(result.stderr).toContain(says);
    }
    expect(existsSync(join(dir, ".arthaveda"))).toBe(false);
  });

  it("does not start while another list on the same accounts was stopped or is at work", async () => {
    const other = join(dir, "other");
    mkdirSync(other);
    for (const file of ["stopped.txt", "running.txt"]) {
      writeFileSync(join(other, file), "x");
      await expect(run({ otherPlaces: [other] })).rejects.toThrow(/Refused: another list/);
      expect(sent).toEqual([]);
      rmSync(join(other, file));
    }
    // Our own lock was given back.
    await run({ otherPlaces: [other] });
    expect(sent.length).toBeGreaterThan(0);
  });
});
