/** The two real AI connections with a made-up fetch, and the simulated one. No network. */
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { AiFailure, type AiRequest, type AiSender, type FreeModel } from "@arthaveda/writing";
import { createGeminiSender, createGroqSender, type FetchLike } from "@arthaveda/writing/live";
import {
  SIMULATED_WRITING_MARKER,
  createSimulatedAiSender,
} from "../../packages/writing/src/senders/simulated.ts";

const KEY = "madeup-key-4f9c2b7e1d";
const SCHEMA = {
  type: "object",
  properties: { a: { type: "string" } },
  required: ["a"],
  additionalProperties: false,
};
const ask = (model: FreeModel, input = '{"x":"made-up input"}'): AiRequest => ({
  model,
  instructions: "made-up task",
  input,
  answerSchema: SCHEMA,
});
const GEMINI = ask("gemini-3.8-flash");
const GROQ = ask("openai/gpt-oss-120b");

const geminiGood = {
  candidates: [
    {
      finishReason: "STOP",
      content: {
        parts: [{ text: "secret reasoning", thought: true }, { text: '{"a":' }, { text: '"b"}' }],
      },
    },
  ],
  usageMetadata: {
    serviceTier: "standard",
    promptTokenCount: 11,
    candidatesTokenCount: 5,
    thoughtsTokenCount: 2,
  },
};
const groqGood = {
  choices: [{ finish_reason: "stop", message: { content: '{"a":"b"}', reasoning: "secret" } }],
  usage: { prompt_tokens: 11, completion_tokens: 7 },
};

const json = (value: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof value === "string" ? value : JSON.stringify(value), { status, headers });

function setup(provider: "gemini" | "groq", respond: FetchLike = async () => json({})) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch: FetchLike = (url, init) => {
    calls.push({ url, init });
    return respond(url, init);
  };
  const create = provider === "gemini" ? createGeminiSender : createGroqSender;
  return { calls, sender: create({ key: KEY, fetch }) };
}

async function outcome(sender: AiSender, request: AiRequest, signal?: AbortSignal) {
  try {
    await sender.send(request, signal ?? new AbortController().signal);
  } catch (error) {
    if (!(error instanceof AiFailure)) return `other:${(error as Error).name}`;
    return error.detail ? `${error.code}:${error.detail}` : error.code;
  }
  return "ok";
}
const gemini = (respond: () => Response) =>
  outcome(setup("gemini", async () => respond()).sender, GEMINI);
const groq = (respond: () => Response) =>
  outcome(setup("groq", async () => respond()).sender, GROQ);

describe("what is sent", () => {
  it("to Google: fixed address, key in a header, lowest thinking, strict form, no storage", async () => {
    const { sender, calls } = setup("gemini", async () => json(geminiGood));
    const reply = await sender.send(GEMINI, new AbortController().signal);
    expect(reply).toEqual({ text: '{"a":"b"}', tokensIn: 11, tokensOut: 7, requestsADay: null });
    const { url, init } = calls[0]!;
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
    );
    expect(init).toMatchObject({ method: "POST", redirect: "manual", cache: "no-store" });
    expect(init.headers).toEqual({
      "content-type": "application/json",
      accept: "application/json",
      "x-goog-api-key": KEY,
    });
    expect(JSON.parse(init.body as string)).toEqual({
      systemInstruction: { parts: [{ text: "made-up task" }] },
      contents: [{ role: "user", parts: [{ text: GEMINI.input }] }],
      generationConfig: {
        candidateCount: 1,
        maxOutputTokens: 8000,
        thinkingConfig: { thinkingLevel: "LOW" },
        responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: SCHEMA } },
      },
      store: false,
    });
    await sender.send(ask("gemini-3.5-flash-lite"), new AbortController().signal);
    expect(calls[1]!.url).toContain("/gemini-3.5-flash-lite:generateContent");
    expect(calls[1]!.init.body).toContain('"thinkingLevel":"MINIMAL"');
  });

  it("to Groq: fixed address, key in a header, low effort, strict schema, no tier", async () => {
    const headers = { "x-ratelimit-limit-requests": "100" };
    const { sender, calls } = setup("groq", async () => json(groqGood, 200, headers));
    const reply = await sender.send(GROQ, new AbortController().signal);
    expect(reply).toEqual({ text: '{"a":"b"}', tokensIn: 11, tokensOut: 7, requestsADay: 100 });
    const { url, init } = calls[0]!;
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(init).toMatchObject({ method: "POST", redirect: "manual", cache: "no-store" });
    expect(init.headers).toEqual({
      "content-type": "application/json",
      accept: "application/json",
      authorization: `Bearer ${KEY}`,
    });
    expect(JSON.parse(init.body as string)).toEqual({
      model: "openai/gpt-oss-120b",
      messages: [
        { role: "system", content: "made-up task" },
        { role: "user", content: GROQ.input },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "answer", strict: true, schema: SCHEMA },
      },
      reasoning_effort: "low",
      include_reasoning: false,
      max_completion_tokens: 4000,
      n: 1,
      stream: false,
    });
  });
});

describe("refused before the network", () => {
  it("another provider's model, an unknown model and a too long request", async () => {
    for (const provider of ["gemini", "groq"] as const) {
      const { sender, calls } = setup(provider);
      const own = provider === "gemini" ? GEMINI.model : GROQ.model;
      const other = provider === "gemini" ? GROQ.model : GEMINI.model;
      expect(await outcome(sender, ask(other))).toBe("bad_request:model");
      expect(await outcome(sender, ask("made-up-model" as FreeModel))).toBe("bad_request:model");
      const long = "x".repeat(12_001 - "made-up task".length);
      expect(await outcome(sender, ask(own, long))).toBe("bad_request:too_long");
      expect(await outcome(sender, ask(own), AbortSignal.abort())).toBe("not_sent");
      expect(calls).toHaveLength(0);
    }
  });

  it("a missing or odd key", () => {
    for (const key of ["", "short", "with space 12345", "line\nbreak12345"]) {
      expect(() => createGeminiSender({ key })).toThrow("GEMINI_API_KEY");
      expect(() => createGroqSender({ key })).toThrow("GROQ_API_KEY");
    }
  });
});

describe("what comes back", () => {
  it("reads the status", async () => {
    const cases = [
      [204, "answer_unusable:envelope"],
      [302, "bad_request"],
      [400, "bad_request"],
      [401, "refused"],
      [402, "billing:payment_required"],
      [403, "refused"],
      [404, "model_gone"],
      [408, "lost"],
      [410, "model_gone"],
      [413, "bad_request"],
      [429, "quota"],
      [500, "unavailable"],
      [503, "unavailable"],
    ] as const;
    for (const [status, expected] of cases) {
      const respond = () => new Response(null, { status });
      expect([status, await gemini(respond)]).toEqual([status, expected]);
      expect([status, await groq(respond)]).toEqual([status, expected]);
    }
  });

  it("does not follow a redirect", async () => {
    const { sender, calls } = setup(
      "gemini",
      async () =>
        new Response(null, { status: 307, headers: { location: "https://example.test/" } }),
    );
    expect(await outcome(sender, GEMINI)).toBe("bad_request");
    expect(calls).toHaveLength(1);
  });

  it("stops on any word about money, but not on an ordinary free limit", async () => {
    const error = (message: string, status: number) => () => json({ error: { message } }, status);
    for (const message of [
      "Your prepayment credits are depleted.",
      "Please enable billing on your project.",
      "Payment required",
      // Limits that only an account with billing has.
      "Quota exceeded for metric: generate_content_paid_tier_requests",
      "GenerateRequestsPerDayPerProjectPerModel-PaidTier1",
      "This project exceeded its monthly spending cap.",
      "Your organization reached its spend limit.",
    ]) {
      for (const status of [400, 403, 429, 503]) {
        expect(await gemini(error(message, status))).toBe("billing");
      }
    }
    const googleFree =
      "You exceeded your current quota, please check your plan and billing details. For more " +
      "information, head to: https://ai.google.dev/gemini-api/docs/rate-limits. * Quota exceeded " +
      "for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests";
    expect(await gemini(error(googleFree, 429))).toBe("quota");
    const groqFree =
      "Rate limit reached for model on requests per day. Please try again in 5m. Need more " +
      "tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing";
    expect(await groq(error(groqFree, 429))).toBe("quota");
  });

  it("tells a request that never left from one that may be counted", async () => {
    const failing = (code?: string) =>
      setup("groq", async () => {
        throw new TypeError("fetch failed", { cause: { code } });
      }).sender;
    for (const code of ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"]) {
      expect(await outcome(failing(code), GROQ)).toBe("not_sent");
    }
    expect(await outcome(failing("ECONNRESET"), GROQ)).toBe("lost");
    expect(await outcome(failing(), GROQ)).toBe("lost");
  });

  it("counts a request as lost when the caller gives up", async () => {
    const controller = new AbortController();
    const { sender } = setup(
      "gemini",
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal!.addEventListener("abort", () => reject(new DOMException("", "AbortError")));
        }),
    );
    const result = outcome(sender, GEMINI, controller.signal);
    controller.abort();
    expect(await result).toBe("lost");
  });

  it("keeps the meaning of a status when the body breaks off", async () => {
    const broken = (status: number) => () =>
      new Response(new ReadableStream({ start: (c) => c.error(new Error("reset")) }), { status });
    expect(await gemini(broken(200))).toBe("lost");
    expect(await gemini(broken(429))).toBe("quota");
  });

  it("knows a 402 before its body, which may never end", async () => {
    const hanging = () => new Response(new ReadableStream({}), { status: 402 });
    expect(await gemini(hanging)).toBe("billing:payment_required");
    expect(await groq(hanging)).toBe("billing:payment_required");
  });

  it("knows every other refusal although its words never end", async () => {
    const fetch = async () => new Response(new ReadableStream({}), { status: 429 });
    const sender = createGroqSender({ key: KEY, fetch, refusalMs: 5 });
    expect(await outcome(sender, GROQ)).toBe("quota");
  });

  it.each(["hangs", "breaks off", "is too long"])(
    "sees a sign of cost at the start of a refusal that %s",
    async (how) => {
      const start = new TextEncoder().encode('{"error":{"message":"paid_tier spending cap');
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (how === "hangs") return new Promise(() => undefined);
          if (how === "breaks off") return controller.error(new Error("reset"));
          controller.enqueue(new Uint8Array(400_000).fill(32));
        },
        start: (controller) => controller.enqueue(start),
      });
      const fetch = async () => new Response(body, { status: 429 });
      const sender = createGroqSender({ key: KEY, fetch, refusalMs: 50 });
      expect(await outcome(sender, GROQ)).toBe("billing");
    },
  );

  it("asks Helium at its own address, with little thinking", async () => {
    const { calls, sender } = setup("gemini", async () => json(geminiGood));
    await sender.send(ask("gemini-helium"), new AbortController().signal);
    expect(calls[0]!.url).toMatch(/\/v1beta\/models\/gemini-helium:generateContent$/);
    expect(calls[0]!.init.body).toContain('"thinkingLevel":"LOW"');
  });

  it("does not take our own house of spending for a sign of cost", async () => {
    const error = {
      message: "Failed to generate JSON.",
      failed_generation: 'the house of \\"spending\\", billing, credit',
    };
    expect(await groq(() => json({ error }, 400))).toBe("bad_request");
    const quoted = { message: "Failed near: the lord of the house of spending stands" };
    expect(await groq(() => json({ error: quoted }, 400))).toBe("bad_request");
  });

  it("sends nothing that looks personal, whoever built the request", async () => {
    const { sender, calls } = setup("groq", async () => json(groqGood));
    const personal = { ...GROQ, input: '{"born":"10 May 1990"}' };
    expect(await outcome(sender, personal)).toBe("bad_request:looks_personal");
    expect(calls).toHaveLength(0);
  });

  it("stops reading a body that is too large", async () => {
    let cancelled = false;
    const endless = (status: number) => () =>
      new Response(
        new ReadableStream({
          pull: (c) => c.enqueue(new Uint8Array(64 * 1024)),
          cancel: () => void (cancelled = true),
        }),
        { status },
      );
    expect(await gemini(endless(200))).toBe("answer_unusable:too_large");
    expect(cancelled).toBe(true);
    expect(await groq(endless(500))).toBe("unavailable");
  });

  it("refuses a Google answer that is not a whole, usable text", async () => {
    const candidate = (finishReason: string, text = "{}") => ({
      candidates: [{ finishReason, content: { parts: [{ text }] } }],
    });
    const cases = [
      ["not json", "answer_unusable:envelope"],
      ["null", "answer_unusable:envelope"],
      [{}, "answer_unusable:empty"],
      [{ promptFeedback: { blockReason: "SAFETY" } }, "answer_unusable:blocked"],
      [candidate("MAX_TOKENS"), "answer_unusable:cut_off"],
      [candidate("SAFETY"), "answer_unusable:blocked"],
      [candidate("OTHER"), "answer_unusable:not_finished"],
      [candidate("STOP", " "), "answer_unusable:empty"],
      [candidate("STOP", "x".repeat(20_001)), "answer_unusable:too_large"],
      [{ ...geminiGood, serviceTier: "priority" }, "billing:paid_tier"],
      [{ ...geminiGood, usageMetadata: { serviceTier: "flex" } }, "billing:paid_tier"],
    ] as const;
    for (const [body, expected] of cases) expect(await gemini(() => json(body))).toBe(expected);
  });

  it("refuses a Groq answer that is not a whole, usable text", async () => {
    const choice = (finish_reason: string, content: string | null = "{}") => ({
      choices: [{ finish_reason, message: { content } }],
    });
    const cases = [
      ["not json", "answer_unusable:envelope"],
      [{}, "answer_unusable:empty"],
      [choice("length"), "answer_unusable:cut_off"],
      [choice("content_filter"), "answer_unusable:blocked"],
      [choice("tool_calls"), "answer_unusable:not_finished"],
      [choice("stop", null), "answer_unusable:empty"],
      [choice("stop", "x".repeat(20_001)), "answer_unusable:too_large"],
      [{ ...groqGood, service_tier: "flex" }, "billing:paid_tier"],
    ] as const;
    for (const [body, expected] of cases) expect(await groq(() => json(body))).toBe(expected);
  });

  it("stops when Groq names more requests a day than a free plan has", async () => {
    const limit = (value: string) => ({ "x-ratelimit-limit-requests": value });
    for (const status of [200, 429]) {
      expect(await groq(() => json(groqGood, status, limit("101")))).toBe("billing:not_free_plan");
    }
    for (const value of ["14,400", "14400.0", "", "many"]) {
      expect(await groq(() => json(groqGood, 200, limit(value)))).toBe("billing:limit_unreadable");
    }
    const { sender } = setup("groq", async () => json(groqGood));
    const reply = await sender.send(GROQ, new AbortController().signal);
    expect(reply.requestsADay).toBeNull();
  });
});

describe("the key", () => {
  it("is in no error and in nothing that shows the sender", async () => {
    for (const provider of ["gemini", "groq"] as const) {
      const request = provider === "gemini" ? GEMINI : GROQ;
      const responders: FetchLike[] = [
        async () => {
          throw new Error(`${KEY} ${request.input}`);
        },
        async () => json(`their words ${KEY}`),
        async () => json(`their words ${KEY}`, 400),
      ];
      for (const respond of responders) {
        const { sender } = setup(provider, respond);
        expect(Object.isFrozen(sender)).toBe(true);
        expect(sender).toMatchObject({ mode: "live", provider });
        expect(JSON.stringify(sender) + inspect(sender, { depth: 5 })).not.toContain(KEY);
        const error = await sender.send(request, new AbortController().signal).catch((e) => e);
        expect(error).toBeInstanceOf(AiFailure);
        const shown = inspect(error, { depth: 5 }) + JSON.stringify(error);
        for (const secret of [KEY, "their words", "made-up input", "https://"]) {
          expect(shown).not.toContain(secret);
        }
      }
    }
  });
});

describe("simulated", () => {
  const make = (fault?: Parameters<typeof createSimulatedAiSender>[0]["fault"]) =>
    createSimulatedAiSender({ provider: "groq", answer: (r) => r.input, fault });

  it("answers, counts and fails as told", async () => {
    const sender = make((_request, n) => (n === 2 ? "quota" : undefined));
    expect(sender).toMatchObject({ mode: "simulated", provider: "groq" });
    expect(SIMULATED_WRITING_MARKER).toBe("arthaveda-simulated-writing");
    const signal = new AbortController().signal;
    expect((await sender.send(GROQ, signal)).text).toBe(GROQ.input);
    expect(await outcome(sender, GROQ)).toBe("quota");
    expect(await outcome(sender, GROQ)).toBe("ok");
    expect(await outcome(sender, GEMINI)).toBe("bad_request:model");
  });

  it("gives no answer when slow, until the caller gives up", async () => {
    const controller = new AbortController();
    const result = outcome(
      make(() => "slow"),
      GROQ,
      controller.signal,
    );
    controller.abort();
    expect(await result).toBe("lost");
  });
});
