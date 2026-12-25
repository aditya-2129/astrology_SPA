/** Call plan and cost (group P), and what stops a call or ends it (group D and part of R). */
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import {
  DHAN_YOG_PLAN,
  MAX_SUB_PERIOD_SHIFT_DAYS,
  HIGHEST_LIMITS,
  MAX_ANSWER_BYTES,
  OPERATIONS,
  assertCallable,
  callTimeoutMs,
  chartsAgree,
  costOf,
  createSimulatedSender,
  estimatePlan,
  isAstrologyError,
  lowerLimits,
  momentMs,
  outlookDays,
  outlookPeriods,
  prepareCall,
  readAstrologyMode,
  readOperationSetting,
  sendCall,
  type BirthInput,
  type DashaPeriod,
  type OperationInput,
  type OperationKey,
  type SimulatedFault,
} from "@arthaveda/astrology";
import { createLiveSender, type FetchLike } from "@arthaveda/astrology/live";

const NOW_MS = Date.parse("2026-12-24T12:00:00.000Z");
const TOKEN = "madeup-token-4f9c2b7e1d";
const BIRTH: BirthInput = {
  year: 1990,
  month: 5,
  day: 10,
  hour: 19,
  minute: 55,
  latitude: 19.07,
  longitude: 72.88,
  timezone: 5.5,
};
const birth: OperationInput = { kind: "birth", birth: BIRTH };
const simulated = { mode: "simulated", nowMs: NOW_MS } as const;
const live = { mode: "live", nowMs: NOW_MS, liveTest: true } as const;

const codeOf = async (run: () => unknown): Promise<string> => {
  try {
    await run();
  } catch (error) {
    if (!isAstrologyError(error)) return `other:${(error as Error).name}`;
    return error.detail ? `${error.code}:${error.detail}` : error.code;
  }
  return "ok";
};

describe("call plan", () => {
  it("sends what was checked: nothing can be added afterwards", () => {
    const birth = { year: 1990, month: 5, day: 10, hour: 19, minute: 55 };
    const call = prepareCall(
      "planets",
      { kind: "birth", birth: { ...birth, latitude: 19.07, longitude: 72.88, timezone: 5.5 } },
      simulated,
    );
    const body = call.request.body as Record<string, unknown>;
    expect(() => (body.name = "x")).toThrow(TypeError);
    expect(() => Object.assign(call.input, { kind: "place" })).toThrow(TypeError);
  });

  it("asks for our input back first and for sub-periods last", () => {
    const slots = DHAN_YOG_PLAN.slots.map((s) => s.slot);
    expect(slots[0]).toBe("birth_details");
    expect(slots.slice(-3)).toEqual(["major_vdasha", "sub_vdasha.1", "sub_vdasha.2"]);
    expect(new Set(slots).size).toBe(13);
  });

  it("estimates exactly, from the most a report can cost down to nothing", () => {
    expect(estimatePlan(DHAN_YOG_PLAN, new Set())).toEqual({ calls: 13, micros: 1_300_000 });
    expect(estimatePlan(DHAN_YOG_PLAN, new Set(), { subPeriods: 1 }).micros).toBe(1_200_000);
    const saved = new Set(["birth_details", "planets", "sub_vdasha.1"]);
    expect(estimatePlan(DHAN_YOG_PLAN, saved)).toEqual({ calls: 10, micros: 1_000_000 });
    expect(estimatePlan(DHAN_YOG_PLAN, new Set(DHAN_YOG_PLAN.slots.map((s) => s.slot)))).toEqual({
      calls: 0,
      micros: 0,
    });
    const dearer = { planets: { isEnabled: true, costMicros: 250_000 } };
    expect(estimatePlan(DHAN_YOG_PLAN, new Set(), { settings: dearer }).micros).toBe(1_450_000);
    // With birthplace and time offset: the ₹1.46 of the plan.
    expect(1_300_000 + costOf("geo_details") + costOf("timezone_with_dst")).toBe(1_460_000);
    expect(HIGHEST_LIMITS.reportMicros).toBeGreaterThan(2 * 1_300_000);
  });

  it("estimates every call when the years touch no main period (audit 4)", () => {
    expect(estimatePlan(DHAN_YOG_PLAN, new Set(), { subPeriods: 0 }).calls).toBe(11);
  });

  it("counts a period that may touch the years, on any clock (audit 5 and 6)", () => {
    const placedAt = "2026-12-25T20:00:00.000Z";
    const periods = [
      { planet: "Mars", start: "2019-12-20T10:00", end: "2026-12-24T23:30" },
      { planet: "Rahu", start: "2026-12-24T23:30", end: "2031-12-26T09:00" },
      { planet: "Jupiter", start: "2031-12-26T09:00", end: "2047-12-26T09:00" },
    ] as unknown as readonly DashaPeriod[];
    const chosen = (list: typeof periods, earlier: number, later: number) =>
      outlookPeriods(list, placedAt, { earlier, later }).map((p) => p.planet);
    // It is still 24 December in Honolulu, and already 26 December in Kolkata.
    expect(chosen(periods.slice(0, 2), 0, 0)).toEqual(["Mars", "Rahu"]);
    expect(chosen(periods.slice(1), 0, 0)).toEqual(["Rahu", "Jupiter"]);
    // Its middle date lies 25 days before the order. Born a little later, it was still running.
    const early = [{ planet: "Mars", start: "2019-11-30T10:00", end: "2026-11-30T10:00" }];
    const list = early as unknown as typeof periods;
    expect(chosen(list, 0, 0)).toEqual([]);
    expect(chosen(list, 23, 23)).toEqual([]);
    expect(chosen(list, 24, 24)).toEqual(["Mars"]);
    expect(outlookDays(placedAt)).toEqual({ from: "2026-12-24", until: "2031-12-26" });
  });

  it("never needs more than two main periods", async () => {
    // Shorter periods are asked for when the dates move by a month at most.
    const MONTH = { earlier: MAX_SUB_PERIOD_SHIFT_DAYS, later: MAX_SUB_PERIOD_SHIFT_DAYS };
    const sender = createSimulatedSender();
    const seen = new Set<number>();
    for (let day = 1; day <= 28; day += 1) {
      const call = prepareCall(
        "major_vdasha",
        { kind: "birth", birth: { ...BIRTH, day } },
        simulated,
      );
      const { value } = await sendCall(call, sender, 1000);
      for (let year = 2026; year < 2060; year += 1) {
        const periods = outlookPeriods(value, `${year}-12-24T12:00:00.000Z`, MONTH);
        seen.add(periods.length);
        const until = Date.parse(`${year + 5}-12-24T12:00:00.000Z`);
        const touching = (value as readonly DashaPeriod[]).filter(
          (p) =>
            momentMs(p.start) < until + 32 * 864e5 &&
            momentMs(p.end) > until - (5 * 365.25 + 32) * 864e5,
        );
        expect(touching.length).toBeLessThanOrEqual(2);
      }
    }
    expect([...seen].sort()).toEqual([1, 2]);
  });
});

describe("simulated answers", () => {
  it("fit together and pass every check for many births", async () => {
    const sender = createSimulatedSender();
    for (let n = 0; n < 60; n += 1) {
      const input: OperationInput = {
        kind: "birth",
        birth: {
          ...BIRTH,
          year: 1930 + n,
          month: (n % 12) + 1,
          hour: n % 24,
          minute: (n * 7) % 60,
          latitude: 8 + (n % 25),
        },
      };
      const run = async <K extends OperationKey>(key: K, with_: OperationInput = input) =>
        (await sendCall(prepareCall(key, with_, simulated), sender, 1000)).value;
      for (const { operation, periodIndex } of DHAN_YOG_PLAN.slots) {
        if (periodIndex === undefined) await run(operation);
      }
      chartsAgree(await run("astro_details"), await run("planets"));
      for (const period of await run("major_vdasha")) {
        await run("sub_vdasha", { kind: "period", birth: input.birth, period });
      }
    }
    const place: OperationInput = { kind: "place", place: "Aurangabad", rows: 3 };
    const found = await sendCall(prepareCall("geo_details", place, simulated), sender, 1000);
    expect(found.value).toHaveLength(3);
    const offset = async (date: string) => {
      const input: OperationInput = { kind: "offset", latitude: 22.57, longitude: 88.36, date };
      return (await sendCall(prepareCall("timezone_with_dst", input, simulated), sender, 1000))
        .value;
    };
    expect(await offset("1943-07-01")).toEqual({ timezone: 6.5 });
    expect(await offset("1990-05-10")).toEqual({ timezone: 5.5 });
  });

  it("are the same for the same birth and different for another", async () => {
    const sender = createSimulatedSender();
    const ask = async (minute: number) =>
      JSON.stringify(
        (
          await sendCall(
            prepareCall("planets", { kind: "birth", birth: { ...BIRTH, minute } }, simulated),
            sender,
            1000,
          )
        ).value,
      );
    expect(await ask(1)).toBe(await ask(1));
    expect(await ask(1)).not.toBe(await ask(2));
  });
});

describe("nothing is sent (group D)", () => {
  it("for operations that are unknown, switched off or not checked", async () => {
    const sender = createSimulatedSender();
    const attempt = (key: string, options: object) =>
      codeOf(() =>
        sendCall(prepareCall(key as "planets", birth, options as typeof simulated), sender, 1000),
      );
    expect(await attempt("western_horoscope", simulated)).toBe("operation_disabled:unknown");
    expect(await attempt("__proto__", simulated)).toBe("operation_disabled:unknown");
    const off = { planets: { isEnabled: false, costMicros: 100_000 } };
    expect(await attempt("planets", { ...simulated, settings: off })).toBe(
      "operation_disabled:switched_off",
    );
    // A real answer passed every check. That is no permission to use the service.
    for (const key of Object.keys(OPERATIONS)) {
      expect(await codeOf(() => assertCallable(key, "live")), key).toBe(
        "operation_disabled:live_not_approved",
      );
    }
    expect(await attempt("planets", { ...live, liveTest: undefined })).toBe(
      "operation_disabled:live_not_approved",
    );
    expect(await attempt("planets", { ...live, settings: off })).toBe(
      "operation_disabled:switched_off",
    );
    expect(sender.requests).toEqual([]);
  });

  it("for a wrong input, a call made by hand or a call prepared for the other mode", async () => {
    const sender = createSimulatedSender();
    const noTime = { ...BIRTH, hour: null } as unknown as BirthInput;
    expect(
      await codeOf(() => prepareCall("planets", { kind: "birth", birth: noTime }, simulated)),
    ).toBe("input_invalid:time_missing");
    const good = prepareCall("planets", birth, simulated);
    expect(await codeOf(() => sendCall({ ...good }, sender, 1000))).toBe(
      "operation_disabled:not_prepared",
    );
    expect(await codeOf(() => sendCall(prepareCall("planets", birth, live), sender, 1000))).toBe(
      "operation_disabled:not_prepared",
    );
    expect(sender.requests).toEqual([]);
  });

  it("accepts only off and simulated as a setting", () => {
    expect(readAstrologyMode({})).toBe("off");
    expect(readAstrologyMode({ ARTHAVEDA_ASTROLOGY: "simulated" })).toBe("simulated");
    for (const value of ["live", "LIVE", "on", "", " simulated"]) {
      expect(() => readAstrologyMode({ ARTHAVEDA_ASTROLOGY: value })).toThrow(/off or simulated/);
    }
  });

  it("lets settings lower a limit or raise a price, never the other way round", () => {
    expect(lowerLimits()).toEqual(HIGHEST_LIMITS);
    expect(lowerLimits({ dayMicros: 1, monthMicros: 10 ** 12 })).toEqual({
      ...HIGHEST_LIMITS,
      dayMicros: 1,
    });
    expect(lowerLimits({ dayMicros: Number.NaN, reportMicros: -5 })).toMatchObject({
      dayMicros: 0,
      reportMicros: 0,
    });
    expect(costOf("planets", { planets: { isEnabled: true, costMicros: 1 } })).toBe(100_000);
    const row = { status: "published", isEnabled: true, costMicros: 100_000 };
    expect(readOperationSetting(row).isEnabled).toBe(true);
    for (const bad of [
      { status: "draft" },
      { isEnabled: "true" },
      { costMicros: -1 },
      { costMicros: "x" },
    ]) {
      expect(readOperationSetting({ ...row, ...bad }).isEnabled).toBe(false);
    }
    expect(callTimeoutMs()).toBe(10_000);
    expect(callTimeoutMs(30)).toBe(30_000);
    for (const seconds of [0, 31, Number.NaN]) expect(() => callTimeoutMs(seconds)).toThrow();
  });
});

describe("what an answer means", () => {
  const FAULTS: [SimulatedFault, string][] = [
    [{ kind: "status", status: 400 }, "request_refused"],
    [{ kind: "status", status: 404 }, "request_refused"],
    [{ kind: "status", status: 301 }, "request_refused:redirect"],
    [{ kind: "status", status: 401 }, "provider_refused"],
    [{ kind: "status", status: 402 }, "provider_refused"],
    [{ kind: "status", status: 403 }, "provider_refused"],
    [{ kind: "status", status: 429 }, "provider_busy"],
    [{ kind: "status", status: 408 }, "result_unknown"],
    [{ kind: "status", status: 500 }, "result_unknown"],
    [{ kind: "status", status: 503 }, "result_unknown"],
    [{ kind: "status", status: 202 }, "answer_invalid:status"],
    [{ kind: "status", status: 200 }, "ok"],
    [{ kind: "not_sent" }, "not_sent"],
    [{ kind: "lost" }, "result_unknown"],
    [{ kind: "slow" }, "result_unknown:time_limit"],
    [{ kind: "cut" }, "answer_invalid:not_json"],
    [{ kind: "incomplete" }, "answer_invalid:birth_fields"],
    [{ kind: "other_birth" }, "answer_invalid:birth_repeat"],
    [{ kind: "not_json" }, "answer_invalid:not_json"],
    [{ kind: "too_large" }, "answer_invalid:too_large"],
  ];
  it.each(FAULTS)("%o gives %s after one request", async (fault, expected) => {
    // A status of 200 with their error body has no documented fields.
    const code = expected === "ok" ? "answer_invalid:birth_fields" : expected;
    const sender = createSimulatedSender({ fault: () => fault });
    const call = prepareCall("birth_details", birth, simulated);
    expect(await codeOf(() => sendCall(call, sender, 30))).toBe(code);
    expect(sender.requests).toEqual(["birth_details"]);
  });

  it("gives up even when a sender ignores the time limit or throws something odd", async () => {
    const call = prepareCall("planets", birth, simulated);
    const deaf = { mode: "simulated" as const, send: () => new Promise<never>(() => undefined) };
    expect(await codeOf(() => sendCall(call, deaf, 20))).toBe("result_unknown:time_limit");
    const odd = {
      mode: "simulated" as const,
      send: async () => {
        throw new Error(`secret ${BIRTH.latitude}`);
      },
    };
    expect(await codeOf(() => sendCall(call, odd, 20))).toBe("result_unknown");
  });
});

describe("live sender with a stand-in for the network", () => {
  const seen: { url: string; init: RequestInit }[] = [];
  const answer = (body: BodyInit | null, init: ResponseInit = {}): FetchLike => {
    return async (url, request) => {
      seen.push({ url, init: request });
      return new Response(body, { headers: { "content-type": "application/json" }, ...init });
    };
  };
  const failing =
    (code: string | undefined): FetchLike =>
    async () => {
      throw Object.assign(new TypeError(`fetch failed ${TOKEN} 19.07`), { cause: { code } });
    };
  const ask = (fetch: FetchLike, key: OperationKey = "planets") =>
    codeOf(() =>
      sendCall(prepareCall(key, birth, live), createLiveSender({ token: TOKEN, fetch }), 50),
    );

  it("sends the token to the fixed address only and never follows a redirect", async () => {
    seen.length = 0;
    const headers = { location: "https://elsewhere.invalid/" };
    expect(await ask(answer(null, { status: 302, headers }))).toBe("request_refused:redirect");
    expect(seen).toHaveLength(1);
    const { url, init } = seen[0]!;
    expect(url).toBe("https://json.astrologyapi.com/v1/planets");
    expect(init).toMatchObject({ method: "POST", redirect: "manual" });
    expect(init.headers).toMatchObject({ "x-astrologyapi-key": TOKEN });
    expect(JSON.parse(String(init.body))).toEqual({
      day: 10,
      month: 5,
      year: 1990,
      hour: 19,
      min: 55,
      lat: 19.07,
      lon: 72.88,
      tzone: 5.5,
    });
  });

  it("accepts a good answer, and refuses HTML and answers without end", async () => {
    const good = await createSimulatedSender().send(
      prepareCall("planets", birth, simulated).request,
      new AbortController().signal,
    );
    expect(await ask(answer(good.body))).toBe("ok");
    const html = { headers: { "content-type": "text/html" } };
    expect(await ask(answer(good.body, html))).toBe("answer_invalid:not_json");
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(16 * 1024));
      },
    });
    expect(await ask(answer(endless))).toBe("answer_invalid:too_large");
    expect(sent * 16 * 1024).toBeLessThan(MAX_ANSWER_BYTES * 2);
  });

  it("calls a request unsent only when there was no connection at all", async () => {
    for (const code of ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"]) {
      expect(await ask(failing(code)), code).toBe("not_sent");
    }
    for (const code of ["ECONNRESET", "UND_ERR_SOCKET", "ETIMEDOUT", "EPIPE", undefined]) {
      expect(await ask(failing(code)), code).toBe("result_unknown");
    }
    const broken = new ReadableStream({
      start: (controller) => controller.error(new Error("reset")),
    });
    expect(await ask(answer(broken))).toBe("result_unknown");
    const waits: FetchLike = (_url, { signal }) =>
      new Promise((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason)));
    expect(await ask(waits)).toBe("result_unknown:time_limit");
  });

  it("hides the token and the values in the object and in every error", async () => {
    const sender = createLiveSender({ token: TOKEN, fetch: failing("ECONNRESET") });
    const shown = (value: unknown) =>
      `${inspect(value, { showHidden: true, depth: 9 })}${JSON.stringify(value)}${String(value)}`;
    expect(shown(sender)).not.toContain(TOKEN);
    for (const fetch of [
      failing("ECONNRESET"),
      failing("ENOTFOUND"),
      answer("{", { status: 200 }),
    ]) {
      const error = await sendCall(
        prepareCall("planets", birth, live),
        createLiveSender({ token: TOKEN, fetch }),
        50,
      ).catch((e: unknown) => e);
      expect(isAstrologyError(error)).toBe(true);
      const text = shown(error) + (error as Error).stack;
      for (const secret of [TOKEN, "19.07", "72.88", "1990", "json.astrologyapi"]) {
        expect(text).not.toContain(secret);
      }
      expect((error as Error).cause).toBeUndefined();
    }
  });

  it("refuses to start without a proper token", () => {
    for (const token of ["", "short", "with space inside", "line\nbreak-token", undefined]) {
      expect(() => createLiveSender({ token: token as string })).toThrow(/ASTROLOGY_API_KEY/);
    }
  });
});
