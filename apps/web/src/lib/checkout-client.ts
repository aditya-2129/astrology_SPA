/** The only way the order screens talk to the server. Nothing here is stored in the browser. */
import type {
  CheckoutErrorCode,
  CheckoutResponse,
  DetailProblems,
} from "@arthaveda/checkout/contract";

/** `offline` means nothing was sent. `ended` means a sent order was closed or removed elsewhere. */
export interface OrderProblem {
  readonly code: CheckoutErrorCode | "offline" | "ended";
  readonly fields?: DetailProblems | undefined;
  readonly retryAfter?: number | undefined;
}

export type OrderAnswer<T> =
  { readonly ok: true; readonly data: T } | ({ readonly ok: false } & OrderProblem);

const TIMEOUT_MS = 20_000;

export async function orderFetch<T>(path: string, body: object = {}): Promise<OrderAnswer<T>> {
  if (!navigator.onLine) return { ok: false, code: "offline" };
  try {
    const response = await fetch(`/api/${path}`, {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "content-type": "application/json", "x-arthaveda-order": "1" },
      body: JSON.stringify(body),
    });
    const answer = (await response.json()) as CheckoutResponse<T>;
    if (answer.ok) return { ok: true, data: answer.data };
    const wait = Number(response.headers.get("retry-after"));
    return {
      ok: false,
      code: answer.code,
      fields: answer.fields,
      retryAfter: wait > 0 ? wait : undefined,
    };
  } catch {
    // Once sent, a missing answer does not mean it failed.
    return { ok: false, code: "unknown_outcome" };
  }
}
