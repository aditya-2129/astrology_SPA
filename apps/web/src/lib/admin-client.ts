/** The only way the admin screens talk to the server. Nothing here is stored in the browser. */
import type { AdminResponse } from "@arthaveda/admin/contract";

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** `offline` means nothing was sent. */
export interface Problem {
  readonly code: string;
  readonly fields?: readonly string[] | undefined;
  readonly retryAfter?: number | undefined;
  readonly requestId?: string | undefined;
}

export type Answer<T> =
  { readonly ok: true; readonly data: T } | ({ readonly ok: false } & Problem);

const TIMEOUT_MS = 15_000;

export function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function adminFetch<T>(
  method: Method,
  path: string,
  body?: object,
): Promise<Answer<T>> {
  if (!navigator.onLine) return { ok: false, code: "offline" };
  // Once a change has been sent, a missing answer does not mean it failed.
  const lost = method === "GET" ? "unavailable" : "unknown_outcome";
  try {
    const response = await fetch(`/api/admin/${path}`, {
      method,
      cache: "no-store",
      credentials: "same-origin",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(method === "GET"
        ? {}
        : {
            headers: { "content-type": "application/json", "x-arthaveda-admin": "1" },
            body: JSON.stringify(body ?? {}),
          }),
    });
    const answer = (await response.json()) as AdminResponse<T>;
    if (answer.ok) return { ok: true, data: answer.data };
    const wait = Number(response.headers.get("retry-after"));
    return {
      ok: false,
      code: answer.code,
      fields: answer.fields,
      requestId: answer.requestId,
      retryAfter: wait > 0 ? wait : undefined,
    };
  } catch {
    return { ok: false, code: lost };
  }
}

/** Only an address inside the admin area is ever followed after signing in. */
export function safeNext(value: unknown): string {
  return typeof value === "string" &&
    /^\/admin(\/[A-Za-z0-9/_.-]*)?(\?[A-Za-z0-9=&_.-]*)?$/.test(value) &&
    !value.includes("..")
    ? value
    : "/admin";
}
