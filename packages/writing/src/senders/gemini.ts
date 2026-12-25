/**
 * Google's generateContent. Form of the request and the answer, read on 25 December 2026:
 * https://aistudio.google.com/api-reference/generate-content/generate-content
 * https://aistudio.google.com/docs/thinking (lowest level of each model)
 */
import { AiFailure, type AiRequest, type AiSender, type FreeModel } from "../contract.ts";
import { count, createSender, usableText, type LiveOptions } from "./shared.ts";

const ADDRESS = "https://generativelanguage.googleapis.com/v1beta/models/";

/** 3.8 Flash has no "minimal". Helium took its tasks over, so it gets the same level. */
const THINKING: Partial<Record<FreeModel, "MINIMAL" | "LOW">> = {
  "gemini-3.8-flash": "LOW",
  "gemini-helium": "LOW",
  "gemini-3.5-flash-lite": "MINIMAL",
};

interface Envelope {
  readonly candidates?: readonly {
    readonly finishReason?: string;
    readonly content?: {
      readonly parts?: readonly { readonly text?: unknown; readonly thought?: unknown }[];
    };
  }[];
  readonly promptFeedback?: { readonly blockReason?: string };
  readonly serviceTier?: unknown;
  readonly usageMetadata?: {
    readonly serviceTier?: unknown;
    readonly promptTokenCount?: unknown;
    readonly candidatesTokenCount?: unknown;
    readonly thoughtsTokenCount?: unknown;
  };
}

const BLOCKED = new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "LANGUAGE",
]);

function body({ model, instructions, input, answerSchema }: AiRequest) {
  return {
    systemInstruction: { parts: [{ text: instructions }] },
    contents: [{ role: "user", parts: [{ text: input }] }],
    generationConfig: {
      candidateCount: 1,
      maxOutputTokens: 8000,
      thinkingConfig: { thinkingLevel: THINKING[model] },
      responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: answerSchema } },
    },
    // Keeps the request out of the project's logs, whatever the project is set to.
    store: false,
  };
}

function reply(value: unknown) {
  const envelope = value as Envelope;
  const usage = envelope.usageMetadata;
  // We never ask for a paid tier. If one is named, something is charging.
  if (/flex|priority/i.test(`${usage?.serviceTier} ${envelope.serviceTier}`)) {
    throw new AiFailure("billing", "paid_tier");
  }
  if (envelope.promptFeedback?.blockReason) throw new AiFailure("answer_unusable", "blocked");
  const candidate = envelope.candidates?.[0];
  if (!candidate) throw new AiFailure("answer_unusable", "empty");
  const reason = candidate.finishReason ?? "";
  if (reason !== "STOP") {
    const detail =
      reason === "MAX_TOKENS" ? "cut_off" : BLOCKED.has(reason) ? "blocked" : "not_finished";
    throw new AiFailure("answer_unusable", detail);
  }
  // Thoughts are the model's reasoning, not its answer. They are never passed on.
  const text = (candidate.content?.parts ?? [])
    .map((part) => (!part.thought && typeof part.text === "string" ? part.text : ""))
    .join("");
  const out = count(usage?.candidatesTokenCount);
  return {
    text: usableText(text),
    tokensIn: count(usage?.promptTokenCount),
    tokensOut: out === null ? null : out + (count(usage?.thoughtsTokenCount) ?? 0),
  };
}

export const createGeminiSender = (options: LiveOptions): AiSender =>
  createSender(
    {
      provider: "gemini",
      keyName: "GEMINI_API_KEY",
      address: ({ model }) => `${ADDRESS}${model}:generateContent`,
      keyHeader: (key) => ({ "x-goog-api-key": key }),
      body,
      requestsADay: () => null,
      reply,
    },
    options,
  );
