/**
 * The parts of astrology-live-check.ts, kept apart so tests can run them with a stand-in for the
 * network. The list and the limits are section 14 of docs/phase-07/implementation-plan.md.
 */
import { canonicalJson } from "@arthaveda/core";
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
  type ProviderReply,
  type Sender,
} from "@arthaveda/astrology";

export const MAX_REQUESTS = 19;
/** Of their list prices, without GST. */
export const MAX_MICROS = 3_000_000;
/** Belongs to no customer. A variation of their own public example. */
export const LIVE_BIRTH: BirthInput = {
  year: 1990,
  month: 5,
  day: 10,
  hour: 19,
  minute: 55,
  latitude: 19.07,
  longitude: 72.88,
  timezone: 5.5,
};
const birth: OperationInput = { kind: "birth", birth: LIVE_BIRTH };

export interface LiveResult {
  readonly no: number;
  readonly path: string;
  readonly code: string;
  readonly status?: number;
  readonly note?: string;
}

export interface LiveInput {
  readonly sender: Sender;
  /** The same connection with a token that does not exist. */
  readonly wrongToken: Sender;
  readonly nowIso: string;
  readonly timeoutMs?: number;
  /** Before each request, so a run that stops leaves a trace. */
  readonly onRequest: (no: number, path: string) => void;
  /** The raw answer, for a local file only. */
  readonly onReply: (no: number, path: string, reply: ProviderReply) => void;
}

class Stop extends Error {}

export async function runLiveChecks(input: LiveInput) {
  const results: LiveResult[] = [];
  /** Answers so far. Each new one must fit them. */
  const known: { birth: BirthInput; astro?: AstroFacts; planets?: Positions } = {
    birth: LIVE_BIRTH,
  };
  let requests = 0;
  let micros = 0;
  let stopped: string | null = null;
  const stop = (reason: string): never => {
    stopped = reason;
    throw new Stop();
  };
  /** Counts first. Nothing can pass the limits, whatever the list below says. */
  const counting = (sender: Sender, costMicros: number, seen: { status?: number }): Sender => ({
    mode: sender.mode,
    async send(request, signal) {
      if (requests + 1 > MAX_REQUESTS || micros + costMicros > MAX_MICROS) stop("limit");
      requests += 1;
      micros += costMicros;
      const no = requests;
      input.onRequest(no, request.path);
      const reply = await sender.send(request, signal);
      seen.status = reply.status;
      input.onReply(no, request.path, reply);
      return reply;
    },
  });

  async function ask<K extends OperationKey>(
    key: K,
    question: OperationInput,
    options: { sender?: Sender; look?: (value: AnswerOf<K>) => string } = {},
  ): Promise<AnswerOf<K> | null> {
    const seen: { status?: number } = {};
    const { path, costMicros } = OPERATIONS[key];
    const call = prepareCall(key, question, {
      mode: "live",
      nowMs: Date.parse(input.nowIso),
      liveTest: true,
    });
    const sender = counting(options.sender ?? input.sender, costMicros, seen);
    const add = (code: string, note?: string) =>
      results.push({ no: requests, path, code, ...seen, ...(note ? { note } : {}) });
    try {
      const { value, extraFields } = await sendCall(call, sender, input.timeoutMs ?? 10_000);
      mustFit(key, value, known);
      if (key === "astro_details") known.astro = value as AnswerOf<"astro_details">;
      if (key === "planets") known.planets = value as AnswerOf<"planets">;
      add("ok", [options.look?.(value), extraFields && "extra fields"].filter(Boolean).join(", "));
      return value;
    } catch (error) {
      if (stopped) throw error;
      if (!isAstrologyError(error)) return stop("unexpected_error");
      add(error.code, error.detail);
      // A wrong answer teaches something, and the next call is another question.
      if (error.code === "answer_invalid" || error.code === "request_refused") return null;
      if (options.sender && error.code === "provider_refused") return null;
      return stop(error.code);
    }
  }

  try {
    await ask("birth_details", birth, { sender: input.wrongToken });
    if (results[0]!.code !== "provider_refused") stop("wrong_token_not_refused");
    if ((await ask("birth_details", birth)) === null) stop("first_answer_not_as_expected");

    const astro = await ask("astro_details", birth);
    const planets = await ask("planets", birth, {
      look: () => (astro ? "charts agree" : "not compared"),
    });
    for (const key of [
      "horo_chart_d2",
      "horo_chart_d4",
      "horo_chart_d9",
      "horo_chart_d10",
    ] as const) {
      await ask(key, birth);
    }
    for (const key of ["shadbala", "bhavabala", "sarvashtak"] as const) await ask(key, birth);

    const major = await ask("major_vdasha", birth);
    for (const period of major
      ? outlookPeriods(major, input.nowIso, { earlier: 0, later: 0 })
      : []) {
      await ask("sub_vdasha", { kind: "period", birth: LIVE_BIRTH, period });
    }

    for (const [latitude, longitude, date, hours] of [
      [19.07, 72.88, "1990-05-10", 5.5],
      // India's wartime offset.
      [22.57, 88.36, "1943-07-01", 6.5],
    ] as const) {
      const question: OperationInput = { kind: "offset", latitude, longitude, date };
      await ask("timezone_with_dst", question, {
        look: ({ timezone }) => (timezone === hours ? "as expected" : "another offset"),
      });
    }
    await ask(
      "geo_details",
      { kind: "place", place: "Aurangabad", rows: 6 },
      { look: (places) => `${places.length} places` },
    );
    await ask("planets", birth, {
      look: (again) =>
        planets && canonicalJson(again) === canonicalJson(planets) ? "same answer" : "different",
    });

    // Our own checks refuse month 13, so this one is written by hand.
    const seen: { status?: number } = {};
    const wrong = {
      path: "planets",
      body: {
        day: 10,
        month: 13,
        year: 1990,
        hour: 19,
        min: 55,
        lat: 19.07,
        lon: 72.88,
        tzone: 5.5,
      },
    };
    const sender = counting(input.sender, OPERATIONS.planets.costMicros, seen);
    try {
      await sender.send(wrong, AbortSignal.timeout(input.timeoutMs ?? 10_000));
      results.push({ no: requests, path: "planets", code: "month_13", ...seen });
    } catch {
      if (!stopped) results.push({ no: requests, path: "planets", code: "result_unknown" });
    }
  } catch (error) {
    if (!(error instanceof Stop) && !stopped) throw error;
  }
  return { results, requests, highestMicros: micros, stopped };
}
