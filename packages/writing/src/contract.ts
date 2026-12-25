/**
 * What the workshop and the two AI providers agree on. A request holds general texts or made-up
 * findings, never anything of an order. See docs/phase-10/implementation-plan.md sections 4 to 9.
 */
export const AI_PROVIDERS = ["gemini", "groq"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/**
 * The only models there are for us. Each has a free tier, looked up on 25 December 2026:
 * https://aistudio.google.com/docs/pricing and https://console.groq.com/docs/rate-limits
 */
export const FREE_MODELS = {
  "gemini-3.8-flash": "gemini",
  "gemini-helium": "gemini",
  "gemini-3.5-flash-lite": "gemini",
  "openai/gpt-oss-120b": "groq",
} as const satisfies Readonly<Record<string, AiProvider>>;
export type FreeModel = keyof typeof FREE_MODELS;
export const isFreeModel = (model: string): model is FreeModel => Object.hasOwn(FREE_MODELS, model);

/**
 * More requests a day than this means that the account is not on Groq's free plan. The other way
 * round it proves nothing: their page gives 100 as the base of the paid plan. Only the account
 * page can show that the plan is free.
 */
export const GROQ_FREE_REQUESTS_A_DAY = 100;
export const MAX_REQUEST_CHARACTERS = 12_000;
export const MAX_ANSWER_CHARACTERS = 20_000;

export interface AiRequest {
  readonly model: FreeModel;
  /** The fixed task, from a prompt file. */
  readonly instructions: string;
  /** Data for the task, as JSON text. */
  readonly input: string;
  /** The form of the answer, as a strict JSON schema: every field needed, no other allowed. */
  readonly answerSchema: Readonly<Record<string, unknown>>;
}

export interface AiReply {
  /** What the model wrote. Untrusted: only `answer.ts` reads it. */
  readonly text: string;
  readonly tokensIn: number | null;
  readonly tokensOut: number | null;
  /** Requests a day that the provider names in its answer. Null when it names none. */
  readonly requestsADay: number | null;
}

export const AI_FAILURES = [
  /** The request certainly never left. */
  "not_sent",
  /** Nobody knows whether they counted it: too slow, or the connection broke. */
  "lost",
  "quota",
  /** Any sign that this account could be charged. Everything stops. */
  "billing",
  /** The key was not accepted. */
  "refused",
  "model_gone",
  "bad_request",
  "unavailable",
  /** An answer without usable text: blocked by them, cut off, empty or too large. */
  "answer_unusable",
] as const;
export type AiFailureCode = (typeof AI_FAILURES)[number];

/** Never holds the key, the address, the request or their words. */
export class AiFailure extends Error {
  readonly code: AiFailureCode;
  readonly detail: string | null;
  constructor(code: AiFailureCode, detail: string | null = null) {
    super(`AI request: ${code}`);
    this.name = "AiFailure";
    this.code = code;
    this.detail = detail !== null && /^[a-z0-9_]{1,40}$/.test(detail) ? detail : null;
  }
}

/** Throws `AiFailure` and nothing else. */
export interface AiSender {
  readonly mode: "simulated" | "live";
  readonly provider: AiProvider;
  send(request: AiRequest, signal: AbortSignal): Promise<AiReply>;
}
