/** The only way the account screens talk to the server. Nothing here is stored in the browser. */
import type { AccountErrorCode, AccountResponse } from "@arthaveda/accounts/contract";

/** `offline` means nothing was sent. */
export interface AccountProblem {
  readonly code: AccountErrorCode | "offline";
  readonly retryAfter?: number | undefined;
}
export type AccountAnswer<T> =
  { readonly ok: true; readonly data: T } | ({ readonly ok: false } & AccountProblem);

const TIMEOUT_MS = 20_000;

/** With a body it changes something, without one it only reads. */
export async function accountFetch<T>(path: string, body?: object): Promise<AccountAnswer<T>> {
  if (!navigator.onLine) return { ok: false, code: "offline" };
  try {
    const response = await fetch(`/api/${path}`, {
      method: body ? "POST" : "GET",
      cache: "no-store",
      credentials: "same-origin",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(body
        ? {
            headers: { "content-type": "application/json", "x-arthaveda-account": "1" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    const answer = (await response.json()) as AccountResponse<T>;
    if (answer.ok) {
      if (
        [
          "signin/finish",
          "signin/recover",
          "account/sign-out",
          "account/delete",
          "account/orders/unlink",
        ].includes(path) &&
        typeof BroadcastChannel !== "undefined"
      ) {
        const channel = new BroadcastChannel("av-session");
        channel.postMessage("changed");
        channel.close();
      }
      return { ok: true, data: answer.data };
    }
    const wait = Number(response.headers.get("retry-after"));
    return { ok: false, code: answer.code, retryAfter: wait > 0 ? wait : undefined };
  } catch {
    // Once sent, a missing answer does not mean it failed.
    return { ok: false, code: "unknown_outcome" };
  }
}

/** Loads the page anew on purpose: the server decides again what this browser may see. */
export const openPage = (path: "/" | "/hi" | "/account" | "/sign-in") => location.assign(path);
