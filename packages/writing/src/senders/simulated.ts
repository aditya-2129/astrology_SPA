/** Made-up answers with the shape of a real connection, for tests and for runs without a key. */
import {
  AiFailure,
  type AiFailureCode,
  type AiProvider,
  type AiRequest,
  type AiSender,
} from "../contract.ts";
import { assertSendable, usableText } from "./shared.ts";

/** Searched for in browser files, so this code is noticed if it ever gets there. */
export const SIMULATED_WRITING_MARKER = "arthaveda-simulated-writing";

export interface SimulatedAiOptions {
  readonly provider: AiProvider;
  readonly answer: (request: AiRequest) => string;
  /** `n` counts the requests, from 1. "slow" gives no answer until the caller gives up. */
  readonly fault?: (request: AiRequest, n: number) => AiFailureCode | "slow" | undefined;
}

export function createSimulatedAiSender(options: SimulatedAiOptions): AiSender {
  const { provider, answer, fault } = options;
  let n = 0;
  return Object.freeze({
    mode: "simulated" as const,
    provider,
    // Used here so that a bundler cannot drop the marker from the built files.
    [Symbol.for(SIMULATED_WRITING_MARKER)]: true,
    async send(request: AiRequest, signal: AbortSignal) {
      assertSendable(provider, request);
      if (signal.aborted) throw new AiFailure("not_sent");
      n += 1;
      const failure = fault?.(request, n);
      if (failure === "slow") {
        await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
        throw new AiFailure("lost");
      }
      if (failure) throw new AiFailure(failure);
      return {
        text: usableText(answer(request)),
        tokensIn: null,
        tokensOut: null,
        requestsADay: null,
      };
    },
  });
}
