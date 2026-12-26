/** One place for the checks, errors, headers and logging of every account endpoint. */
import { CHECKOUT_API_HEADERS } from "@arthaveda/checkout";
import {
  DownloadFile,
  MAX_ACCOUNT_BODY_BYTES,
  backToPage,
  downloadResponse,
  isOwnJsonRequest,
  isPageVisit,
  isValidRowId,
  readLimitedJson,
} from "@arthaveda/core";
import { ACCOUNT_REQUEST_HEADER } from "./contract.ts";
import { resolveAccountRuntime } from "./environment.ts";
import { AccountError, toAccountError } from "./errors.ts";
import { ACCOUNT_ROUTES, type AccountRouteName, type RouteContext } from "./routes.ts";
import { logCode, type AccountRuntime } from "./runtime.ts";

function respond(status: number, payload: object, cookies: string[], retryAfter?: number) {
  const headers = new Headers(CHECKOUT_API_HEADERS);
  headers.set("Content-Type", "application/json; charset=utf-8");
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  if (retryAfter !== undefined) headers.set("Retry-After", String(retryAfter));
  return new Response(JSON.stringify(payload), { status, headers });
}

const PDF = "GET account/orders/[ref]/pdf" satisfies AccountRouteName;

function refFrom(name: AccountRouteName, url: URL): string {
  if (!name.includes("[ref]")) return "";
  const ref = url.pathname.replace(/\/+$/, "").split("/").at(-2) ?? "";
  // The account knows an order by its ID. An order link has a random part of its own.
  if (name === PDF) {
    if (!isValidRowId(ref)) throw new AccountError("order_unavailable");
    return ref;
  }
  if (!/^[0-9a-f]{32}$/.test(ref)) throw new AccountError("order_refused");
  return ref;
}

export async function handleAccount(
  name: AccountRouteName,
  raw: Request,
  options: { /** Tests pass one. */ readonly runtime?: AccountRuntime | null } = {},
): Promise<Response> {
  let requestId = "req_unavailable";
  const cookies: string[] = [];
  let runtime: AccountRuntime | null = null;
  try {
    runtime =
      options.runtime !== undefined
        ? options.runtime
        : await resolveAccountRuntime(process.env, raw.headers);
    if (!runtime) throw new AccountError("unavailable");
    requestId = `req_${runtime.checkout.ids.randomHex(16)}`;
    const reads = raw.method === "GET";
    const { origin } = runtime.checkout;
    if (!reads && !isOwnJsonRequest(raw.headers, origin, ACCOUNT_REQUEST_HEADER)) {
      throw new AccountError("bad_origin");
    }
    const context: RouteContext = {
      runtime,
      headers: raw.headers,
      ref: refFrom(name, new URL(raw.url)),
      body: reads ? {} : await readLimitedJson(raw, MAX_ACCOUNT_BODY_BYTES),
      requestId,
      setCookie: (header) => cookies.push(header),
    };
    const data = await ACCOUNT_ROUTES[name](context);
    if (data instanceof DownloadFile) return downloadResponse(data, CHECKOUT_API_HEADERS);
    return respond(200, { ok: true, data }, cookies);
  } catch (error) {
    const refusal = toAccountError(error);
    if (runtime && refusal.status >= 500) logCode(runtime, refusal.code, requestId);
    if (name === PDF && isPageVisit(raw.headers)) {
      const id = new URL(raw.url).pathname.replace(/\/+$/, "").split("/").at(-2) ?? "";
      const code = refusal.code === "busy" ? "busy" : "later";
      if (isValidRowId(id)) {
        return backToPage(`/account/orders/${id}/report`, code, CHECKOUT_API_HEADERS);
      }
    }
    const payload = { ok: false, code: refusal.code, requestId };
    return respond(refusal.status, payload, cookies, refusal.retryAfter);
  }
}
