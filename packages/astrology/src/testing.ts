/**
 * For tests only. The import rules refuse this entry in the product, because what it makes counts
 * as simulated whatever `send` does.
 */
import type { ProviderRequest } from "./catalogue.ts";
import type { ProviderReply } from "./connection.ts";
import { asSimulated, type SimulatedSender } from "./senders/simulated.ts";

/** Does something around each request to a simulated sender. */
export function aroundSimulated(
  inner: SimulatedSender,
  send: (request: ProviderRequest, answer: () => Promise<ProviderReply>) => Promise<ProviderReply>,
): SimulatedSender {
  return asSimulated(
    Object.freeze({
      mode: "simulated" as const,
      requests: inner.requests,
      send: (request: ProviderRequest, signal: AbortSignal) =>
        send(request, () => inner.send(request, signal)),
    }),
  );
}
