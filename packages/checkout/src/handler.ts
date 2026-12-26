/** One place for the checks, errors, headers and logging of every guest endpoint. */
import { checkBurst } from "./read-limits.ts";
import {
  DownloadFile,
  MAX_CHECKOUT_BODY_BYTES,
  backToPage,
  downloadResponse,
  isOwnJsonRequest,
  isPageVisit,
  readLimitedJson,
} from "@arthaveda/core";
import { CHECKOUT_REQUEST_HEADER } from "./contract.ts";
import { resolveCheckoutRuntime } from "./environment.ts";
import { CheckoutError, toCheckoutError } from "./errors.ts";
import { REF } from "./input.ts";
import { CHECKOUT_ROUTES, type CheckoutRouteName } from "./routes.ts";
import { logCode, type CheckoutRuntime } from "./runtime.ts";

export const CHECKOUT_API_HEADERS = Object.freeze({
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
  "X-Frame-Options": "DENY",
});

function respond(status: number, payload: object, cookies: string[], retryAfter?: number) {
  const headers = new Headers(CHECKOUT_API_HEADERS);
  headers.set("Content-Type", "application/json; charset=utf-8");
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  if (retryAfter !== undefined) headers.set("Retry-After", String(retryAfter));
  return new Response(JSON.stringify(payload), { status, headers });
}

function refFrom(name: string, url: URL): string {
  const pattern = name.slice(name.indexOf(" ") + 1).split("/");
  const at = pattern.indexOf("[ref]");
  if (at < 0) return "";
  const parts = url.pathname.replace(/\/+$/, "").split("/");
  const ref = parts[parts.length - pattern.length + at] ?? "";
  if (!REF.test(ref)) throw new CheckoutError("order_unavailable");
  return ref;
}

export async function handleCheckout(
  name: CheckoutRouteName,
  raw: Request,
  options: { /** Tests pass one. */ readonly runtime?: CheckoutRuntime | null } = {},
): Promise<Response> {
  let requestId = "req_unavailable";
  const cookies: string[] = [];
  let runtime: CheckoutRuntime | null = null;
  try {
    runtime =
      options.runtime !== undefined
        ? options.runtime
        : await resolveCheckoutRuntime(process.env, raw.headers);
    if (!runtime) throw new CheckoutError("ordering_paused");
    requestId = `req_${runtime.ids.randomHex(16)}`;
    const reads = raw.method === "GET";
    if (!reads && !isOwnJsonRequest(raw.headers, runtime.origin, CHECKOUT_REQUEST_HEADER)) {
      throw new CheckoutError("bad_origin");
    }
    if (!name.endsWith("/forget") && !name.endsWith("/cancel")) {
      const action =
        name === "POST checkout/places"
          ? "search"
          : name === "POST checkout/birth"
            ? "birth"
            : name === "POST checkout/start"
              ? "form"
              : name === "POST checkout/submit"
                ? "submit"
                : reads
                  ? "status"
                  : "transfer";
      checkBurst(runtime, action);
    }
    const data = await CHECKOUT_ROUTES[name]({
      runtime,
      headers: raw.headers,
      ref: refFrom(name, new URL(raw.url)),
      body: reads ? {} : await readLimitedJson(raw, MAX_CHECKOUT_BODY_BYTES),
      requestId,
      setCookie: (header) => cookies.push(header),
    });
    if (data instanceof DownloadFile) return downloadResponse(data, CHECKOUT_API_HEADERS);
    return respond(200, { ok: true, data }, cookies);
  } catch (error) {
    const refusal = toCheckoutError(error);
    if (runtime && refusal.status >= 500) logCode(runtime, refusal.code, requestId);
    if (name === "GET orders/[ref]/pdf" && isPageVisit(raw.headers)) {
      const ref = new URL(raw.url).pathname.replace(/\/+$/, "").split("/").at(-2) ?? "";
      const code = refusal.code === "busy" ? "busy" : "later";
      // The page decides by itself what this visitor may see, and shows a stranger nothing.
      if (REF.test(ref)) return backToPage(`/my-order/${ref}/report`, code, CHECKOUT_API_HEADERS);
    }
    return respond(
      refusal.status,
      {
        ok: false,
        code: refusal.code,
        requestId,
        ...(refusal.fields ? { fields: refusal.fields } : {}),
      },
      cookies,
      refusal.retryAfter,
    );
  }
}
