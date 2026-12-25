/** What both real connections and the simulated one do the same way. */
import { AppError } from "@arthaveda/core";
import {
  AiFailure,
  FREE_MODELS,
  MAX_ANSWER_CHARACTERS,
  MAX_REQUEST_CHARACTERS,
  isFreeModel,
  type AiProvider,
  type AiReply,
  type AiRequest,
  type AiSender,
} from "../contract.ts";

import { personalIn } from "../prompt.ts";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface LiveOptions {
  readonly key: string;
  readonly fetch?: FetchLike;
  /** How long the words of a refusal may take. Its status alone says enough. */
  readonly refusalMs?: number;
}

/** Far more than a good answer needs, also in Hindi with every letter escaped. */
export const MAX_ANSWER_BYTES = 512 * 1024;

/** The connection never existed, so nothing can have been sent. Everything else is unknown. */
const NEVER_CONNECTED = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
]);

/** Refused here, before any use of the network. */
export function assertSendable(provider: AiProvider, { model, instructions, input }: AiRequest) {
  if (!isFreeModel(model) || FREE_MODELS[model] !== provider) {
    throw new AiFailure("bad_request", "model");
  }
  if (instructions.length + input.length > MAX_REQUEST_CHARACTERS) {
    throw new AiFailure("bad_request", "too_long");
  }
  // The builder looked already. This is the last place before the network.
  if (personalIn(`${instructions}\n${input}`).length > 0) {
    throw new AiFailure("bad_request", "looks_personal");
  }
}

/** The text of a good answer, or the reason it cannot be used. */
export function usableText(text: string): string {
  if (!text.trim()) throw new AiFailure("answer_unusable", "empty");
  if (text.length > MAX_ANSWER_CHARACTERS) throw new AiFailure("answer_unusable", "too_large");
  return text;
}

export const count = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;

/**
 * Both providers name their billing page in an ordinary "free limit reached" answer. Those words
 * say nothing about money, so links and Google's fixed sentence are taken out before looking.
 */
const speaksOfMoney = (body: string): boolean =>
  /billing|prepay|prepaid|credit|payment|paid.?tier|monthly spend|spend(?:ing)?[ _-]?(?:cap|limit)/i.test(
    body
      // Groq repeats what the model wrote here, and our texts speak of spending.
      .replace(/"failed_generation"\s*:\s*"(?:[^"\\]|\\.)*"/g, " ")
      .replace(/https?:\/\/[^\s"\\]+/g, " ")
      .replace(/check your plan and billing details/gi, " "),
  );

function failureOf(status: number, body: string): AiFailure {
  if (speaksOfMoney(body)) return new AiFailure("billing");
  if (status === 408) return new AiFailure("lost");
  if (status === 429) return new AiFailure("quota");
  if (status === 401 || status === 403) return new AiFailure("refused");
  if (status === 404 || status === 410) return new AiFailure("model_gone");
  if (status >= 500) return new AiFailure("unavailable");
  if (status >= 200 && status < 300) return new AiFailure("answer_unusable", "envelope");
  return new AiFailure("bad_request");
}

const emptyAfter = (ms: number) =>
  new Promise<string>((resolve) => void setTimeout(() => resolve(""), ms).unref());

/** Null when the answer is larger than we take. `chunks` holds what has come so far. */
async function readAtMost(
  response: Response,
  limit: number,
  chunks: Uint8Array[],
): Promise<string | null> {
  if (!response.body) return "";
  let size = 0;
  // Leaving the loop early also closes the connection.
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function networkCode(error: unknown): string {
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
  return typeof cause?.code === "string" ? cause.code : "";
}

export interface ProviderForm {
  readonly provider: AiProvider;
  /** Name of the environment variable, for the message about a missing key. */
  readonly keyName: string;
  address(request: AiRequest): string;
  keyHeader(key: string): Record<string, string>;
  body(request: AiRequest): unknown;
  /** Looks at the headers of every answer, good or not, and throws on a sign of cost. */
  requestsADay(headers: Headers): number | null;
  /** Reads the parsed JSON of a 200 answer. */
  reply(envelope: unknown): Omit<AiReply, "requestsADay">;
}

/** The key stays inside this function. The returned object has no field that holds it. */
export function createSender(form: ProviderForm, options: LiveOptions): AiSender {
  const { key } = options;
  if (typeof key !== "string" || !/^[\x21-\x7e]{8,512}$/.test(key)) {
    throw new AppError("invalid_env", `${form.keyName} is missing or has the wrong form`);
  }
  const fetchFrom: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));

  async function send(request: AiRequest, signal: AbortSignal): Promise<AiReply> {
    assertSendable(form.provider, request);
    if (signal.aborted) throw new AiFailure("not_sent");
    const address = form.address(request);
    const body = JSON.stringify(form.body(request));

    let response: Response;
    try {
      response = await fetchFrom(address, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          ...form.keyHeader(key),
        },
        body,
        // Never followed, so the key and the texts go to one address only.
        redirect: "manual",
        cache: "no-store",
        signal,
      });
    } catch (error) {
      // The original error is dropped: it can name the address and the values.
      throw new AiFailure(NEVER_CONNECTED.has(networkCode(error)) ? "not_sent" : "lost");
    }

    // Known from the status alone. Waiting for the rest could end as "lost" and go on.
    if (response.status === 402) {
      void response.body?.cancel().catch(() => undefined);
      throw new AiFailure("billing", "payment_required");
    }
    const requestsADay = form.requestsADay(response.headers);
    let answer: string | null;
    // A sign of cost counts also when the rest of a refusal never comes.
    const chunks: Uint8Array[] = [];
    const soFar = () => Buffer.concat(chunks).toString("utf8");
    try {
      const reading = readAtMost(response, MAX_ANSWER_BYTES, chunks);
      // A refusal whose text never ends must not turn into "lost".
      answer =
        response.status === 200
          ? await reading
          : await Promise.race([reading, emptyAfter(options.refusalMs ?? 5_000)]);
    } catch {
      // A refusal stays what its status says, also when its text breaks off. A 429 must stop us.
      if (response.status !== 200) throw failureOf(response.status, soFar());
      throw new AiFailure("lost");
    }
    if (response.status !== 200) throw failureOf(response.status, answer || soFar());
    if (answer === null) throw new AiFailure("answer_unusable", "too_large");

    try {
      return { ...form.reply(JSON.parse(answer)), requestsADay };
    } catch (error) {
      // A parser's message quotes their words, so it is dropped too.
      if (error instanceof AiFailure) throw error;
      throw new AiFailure("answer_unusable", "envelope");
    }
  }
  return Object.freeze({ mode: "live" as const, provider: form.provider, send });
}
