/**
 * The real connection. Only the operator's live test may import it: a test keeps it out of the
 * website and the Functions. See docs/phase-07/implementation-plan.md section 14.
 */
import { AppError } from "@arthaveda/core";
import type { ProviderRequest } from "../catalogue.ts";
import { MAX_ANSWER_BYTES, SendFailure, type ProviderReply, type Sender } from "../connection.ts";

const ADDRESS = "https://json.astrologyapi.com/v1/";

/** The connection never existed, so nothing can have been sent. Everything else is unknown. */
const NEVER_CONNECTED = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
]);

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** The token stays inside this function. The returned object has no field that holds it. */
export function createLiveSender(options: {
  readonly token: string;
  readonly fetch?: FetchLike;
}): Sender {
  const { token } = options;
  if (typeof token !== "string" || !/^[\x21-\x7e]{8,512}$/.test(token)) {
    throw new AppError("invalid_env", "ASTROLOGY_API_KEY is missing or has the wrong form");
  }
  const request: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));

  async function send(
    { path, body }: ProviderRequest,
    signal: AbortSignal,
  ): Promise<ProviderReply> {
    if (!/^[a-z_]+(\/[A-Za-z0-9]+)?$/.test(path)) throw new SendFailure("no");
    try {
      const response = await request(ADDRESS + path, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          "accept-language": "en",
          "x-astrologyapi-key": token,
        },
        body: JSON.stringify(body),
        // Never followed, so the token and the birth details go to one address only.
        redirect: "manual",
        cache: "no-store",
        signal,
      });
      return {
        status: response.status,
        isJson: /^application\/json\b/i.test(response.headers.get("content-type") ?? ""),
        body: await readAtMost(response, MAX_ANSWER_BYTES),
      };
    } catch (error) {
      // The original error is dropped: it can name the address and the values.
      throw new SendFailure(NEVER_CONNECTED.has(networkCode(error)) ? "no" : "unknown");
    }
  }
  return Object.freeze({ mode: "live" as const, send });
}

function networkCode(error: unknown): string {
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
  return typeof cause?.code === "string" ? cause.code : "";
}

async function readAtMost(response: Response, limit: number): Promise<string | null> {
  if (!response.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop early also closes the connection.
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}
