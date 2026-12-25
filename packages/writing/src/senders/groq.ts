/**
 * Groq's chat completions. Form of the request and the answer, read on 25 December 2026:
 * https://console.groq.com/docs/api-reference ("store" is not supported, so it is not sent)
 * https://console.groq.com/docs/structured-outputs (strict schema for gpt-oss-120b)
 * https://console.groq.com/docs/reasoning (lowest effort is "low")
 * https://console.groq.com/docs/rate-limits (the limit header counts requests a day)
 */
import { AiFailure, GROQ_FREE_REQUESTS_A_DAY, type AiRequest, type AiSender } from "../contract.ts";
import { count, createSender, usableText, type LiveOptions } from "./shared.ts";

const ADDRESS = "https://api.groq.com/openai/v1/chat/completions";

interface Envelope {
  readonly choices?: readonly {
    readonly finish_reason?: string;
    readonly message?: { readonly content?: unknown };
  }[];
  readonly service_tier?: unknown;
  readonly usage?: { readonly prompt_tokens?: unknown; readonly completion_tokens?: unknown };
}

function body({ model, instructions, input, answerSchema }: AiRequest) {
  return {
    model,
    messages: [
      { role: "system", content: instructions },
      { role: "user", content: input },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: "answer", strict: true, schema: answerSchema },
    },
    reasoning_effort: "low",
    include_reasoning: false,
    max_completion_tokens: 4000,
    n: 1,
    stream: false,
  };
}

/** More requests a day than the free plan has means that this account can be charged. */
function requestsADay(headers: Headers): number | null {
  const value = headers.get("x-ratelimit-limit-requests");
  if (value === null) return null;
  if (!/^\d+$/.test(value)) throw new AiFailure("billing", "limit_unreadable");
  const limit = Number(value);
  if (limit > GROQ_FREE_REQUESTS_A_DAY) throw new AiFailure("billing", "not_free_plan");
  return limit;
}

function reply(value: unknown) {
  const envelope = value as Envelope;
  // We never ask for a paid tier. If one is named, something is charging.
  if (/flex|performance/i.test(String(envelope.service_tier))) {
    throw new AiFailure("billing", "paid_tier");
  }
  const choice = envelope.choices?.[0];
  if (!choice) throw new AiFailure("answer_unusable", "empty");
  if (choice.finish_reason !== "stop") {
    const detail =
      choice.finish_reason === "length"
        ? "cut_off"
        : choice.finish_reason === "content_filter"
          ? "blocked"
          : "not_finished";
    throw new AiFailure("answer_unusable", detail);
  }
  // Only the content is read. A reasoning field, if one comes anyway, is left alone.
  const content = choice.message?.content;
  return {
    text: usableText(typeof content === "string" ? content : ""),
    tokensIn: count(envelope.usage?.prompt_tokens),
    tokensOut: count(envelope.usage?.completion_tokens),
  };
}

export const createGroqSender = (options: LiveOptions): AiSender =>
  createSender(
    {
      provider: "groq",
      keyName: "GROQ_API_KEY",
      address: () => ADDRESS,
      keyHeader: (key) => ({ authorization: `Bearer ${key}` }),
      body,
      requestsADay,
      reply,
    },
    options,
  );
