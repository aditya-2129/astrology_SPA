/**
 * The parts of astrology-live-more.ts, kept apart so tests can run them with a stand-in for the
 * network. The list and the limits are section 16 of docs/phase-08/implementation-plan.md.
 */
import {
  OPERATIONS,
  isAstrologyError,
  mustFit,
  outlookPeriods,
  prepareCall,
  sendCall,
  type AnswerOf,
  type AstroFacts,
  type BirthInput,
  type OperationInput,
  type OperationKey,
  type Positions,
  type ProviderRequest,
  type Sender,
} from "@arthaveda/astrology";
import type { LiveInput, LiveResult } from "./astrology-live-checks.ts";

export const MORE_REQUESTS = 24;
/** Of their list prices, without GST. */
export const MORE_MICROS = 3_000_000;
const PANCHANG_MICROS = 100_000;

const at = (
  [year, month, day, hour, minute]: readonly [number, number, number, number, number],
  [latitude, longitude, timezone]: readonly [number, number, number],
): BirthInput => ({ year, month, day, hour, minute, latitude, longitude, timezone });
/** R5 of the plan. India's clocks were an hour ahead in the war. All births are made up. */
const WARTIME = at([1943, 7, 1, 8, 30], [21.15, 79.08, 6.5]);
const OTHERS = [
  at([1985, 8, 15, 0, 0], [28.65, 77.23, 5.5]),
  at([1988, 2, 29, 6, 10], [22.56, 88.36, 5.5]),
  at([1982, 7, 4, 9, 15], [40.71, -74.01, -4]),
  at([1970, 1, 15, 7, 40], [51.51, -0.13, 1]),
  at([1995, 12, 21, 22, 45], [-33.87, 151.21, 11]),
];
const OFFSETS = [
  [22.56, 88.36, "1942-06-15", 5.5],
  [40.71, -74.01, "1982-07-04", -4],
  [51.51, -0.13, "1970-01-15", 1],
  [27.7, 85.32, "1985-06-01", 5.5],
] as const;

class Stop extends Error {}

export async function runMoreLiveChecks(input: Omit<LiveInput, "wrongToken">) {
  const results: LiveResult[] = [];
  const timeoutMs = input.timeoutMs ?? 10_000;
  let requests = 0;
  let micros = 0;
  let stopped: string | null = null;
  const stop = (reason: string): never => {
    stopped = reason;
    throw new Stop();
  };
  /** Counts first. Nothing can pass the limits, whatever the list below says. */
  const counting = (costMicros: number, seen: { status?: number }): Sender => ({
    mode: input.sender.mode,
    async send(request, signal) {
      if (requests + 1 > MORE_REQUESTS || micros + costMicros > MORE_MICROS) stop("limit");
      requests += 1;
      micros += costMicros;
      const no = requests;
      input.onRequest(no, request.path);
      const reply = await input.sender.send(request, signal);
      seen.status = reply.status;
      input.onReply(no, request.path, reply);
      return reply;
    },
  });

  async function ask<K extends OperationKey>(
    key: K,
    question: OperationInput,
    known: { birth: BirthInput; astro?: AstroFacts; planets?: Positions } | null,
    look?: (value: AnswerOf<K>) => string,
  ): Promise<AnswerOf<K> | null> {
    const seen: { status?: number } = {};
    const { path, costMicros } = OPERATIONS[key];
    const call = prepareCall(key, question, {
      mode: "live",
      nowMs: Date.parse(input.nowIso),
      liveTest: true,
    });
    const add = (code: string, note?: string) =>
      results.push({ no: requests, path, code, ...seen, ...(note ? { note } : {}) });
    try {
      const { value } = await sendCall(call, counting(costMicros, seen), timeoutMs);
      if (known) mustFit(key, value, known);
      add("ok", look?.(value));
      return value;
    } catch (error) {
      if (stopped) throw error;
      if (!isAstrologyError(error)) return stop("unexpected_error");
      add(error.code, error.detail);
      if (error.code === "answer_invalid" || error.code === "request_refused") return null;
      return stop(error.code);
    }
  }
  const chart = (birth: BirthInput) => ask("planets", { kind: "birth", birth }, { birth });

  try {
    const planets = await chart(WARTIME);
    if (!planets) return stop("wartime_chart_differs");
    for (const birth of OTHERS) await chart(birth);
    for (const [latitude, longitude, date, hours] of OFFSETS) {
      const question: OperationInput = { kind: "offset", latitude, longitude, date };
      await ask("timezone_with_dst", question, null, ({ timezone }) =>
        timezone === hours ? "as expected" : "another offset",
      );
    }

    const birth: OperationInput = { kind: "birth", birth: WARTIME };
    await ask("birth_details", birth, { birth: WARTIME });
    const astro = await ask("astro_details", birth, { birth: WARTIME, planets });
    const known = { birth: WARTIME, planets, ...(astro ? { astro } : {}) };
    for (const key of [
      "horo_chart_d2",
      "horo_chart_d4",
      "horo_chart_d9",
      "horo_chart_d10",
      "shadbala",
      "bhavabala",
      "sarvashtak",
    ] as const) {
      await ask(key, birth, known);
    }
    const major = await ask("major_vdasha", birth, known);
    for (const period of major
      ? outlookPeriods(major, input.nowIso, { earlier: 0, later: 0 })
      : []) {
      await ask("sub_vdasha", { kind: "period", birth: WARTIME, period }, null);
    }

    // Not part of the product, so these two are written by hand and only looked at.
    for (const year of [2027, 2030]) {
      const { latitude: lat, longitude: lon } = WARTIME;
      const body = { day: 1, month: 1, year, hour: 12, min: 0, lat, lon, tzone: 5.5 };
      const request = { path: "planet_panchang", body } as ProviderRequest;
      const seen: { status?: number } = {};
      try {
        await counting(PANCHANG_MICROS, seen).send(request, AbortSignal.timeout(timeoutMs));
      } catch {
        return stop(stopped ?? "result_unknown");
      }
      results.push({ no: requests, path: request.path, code: "to_be_read", ...seen });
    }
  } catch (error) {
    if (!(error instanceof Stop) && !stopped) throw error;
  }
  return { results, requests, highestMicros: micros, stopped: stopped as string | null };
}
