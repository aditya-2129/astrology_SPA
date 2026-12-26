/** One place for the guard, errors, headers and logging of every admin endpoint. */
import {
  MAX_PAGE_BODY_BYTES,
  DownloadFile,
  backToPage,
  downloadResponse,
  isPageVisit,
} from "@arthaveda/core";
import { cookieNames, serializeCookie } from "./cookies.ts";
import { resolveAdminRuntime } from "./environment.ts";
import { AdminError, toAdminError } from "./errors.ts";
import {
  assertFresh,
  requireAdmin,
  requireCookie,
  requireMember,
  type AdminRequest,
} from "./guard.ts";
import { ROW_ID } from "./input.ts";
import { assertSameOrigin, readJsonBody } from "./origin.ts";
import { recordRefusal } from "./refusals.ts";
import { ADMIN_ROUTES, type AdminRoute, type AdminRouteName } from "./routes.ts";
import { logCode, type AdminRuntime } from "./runtime.ts";

export const ADMIN_API_HEADERS = Object.freeze({
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
  "X-Frame-Options": "DENY",
});

export interface HandlerOptions {
  /** Tests pass a runtime. Otherwise it is read from the process environment. */
  readonly runtime?: AdminRuntime | null;
}

function respond(status: number, payload: object, cookies: string[], retryAfter?: number) {
  const headers = new Headers(ADMIN_API_HEADERS);
  headers.set("Content-Type", "application/json; charset=utf-8");
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  if (retryAfter !== undefined) headers.set("Retry-After", String(retryAfter));
  return new Response(JSON.stringify(payload), { status, headers });
}

function idFrom(name: string, url: URL): string {
  const pattern = name.slice(name.indexOf(" ") + 1).split("/");
  const at = pattern.indexOf("[id]");
  if (at < 0) return "";
  const parts = url.pathname.replace(/\/+$/, "").split("/");
  const id = parts[parts.length - pattern.length + at] ?? "";
  if (!ROW_ID.test(id)) throw new AdminError("not_found");
  return id;
}

/** Only the two routes that carry the words of a page take more than usual. */
const limitOf = (name: AdminRouteName) =>
  name === "POST pages" || name === "PATCH pages/[id]" ? MAX_PAGE_BODY_BYTES : undefined;

async function dispatch(
  name: AdminRouteName,
  request: AdminRequest,
  raw: Request,
  cookies: string[],
): Promise<unknown> {
  const route: AdminRoute = ADMIN_ROUTES[name];
  const url = new URL(raw.url);
  if (request.method !== "GET") assertSameOrigin(request.headers, request.runtime.origin);
  const context = async () => ({
    request,
    body: request.method === "GET" ? {} : await readJsonBody(raw, limitOf(name)),
    query: url.searchParams,
    id: idFrom(name, url),
    setCookie: (header: string) => cookies.push(header),
  });
  // The person is established before anything they sent is read.
  if (route.access === "public") return route.run(await context());
  if (route.access === "pre_mfa") {
    const cookie = await requireCookie(request);
    if (cookie.via !== "password") throw new AdminError("invalid_transition");
    await requireMember(request, cookie);
    return recorded(cookie.userId, (ctx) => route.run(ctx, cookie));
  }
  const actor = await requireAdmin(request, route.capability);
  return recorded(
    actor.userId,
    (ctx) => route.run(ctx, actor),
    () => assertFresh(request.runtime, actor, route.fresh ?? false),
  );

  /** Runs the endpoint and records a refusal. The refusal itself goes on unchanged. */
  async function recorded(
    userId: string,
    run: (ctx: Awaited<ReturnType<typeof context>>) => unknown,
    before: () => void = () => {},
  ): Promise<unknown> {
    let ctx: Awaited<ReturnType<typeof context>> | undefined;
    try {
      before();
      ctx = await context();
      return await run(ctx);
    } catch (error) {
      const { id = "", body } = ctx ?? {};
      const known = id || pathId();
      await recordRefusal({ route: name, request, userId, id: known, body, error });
      throw error;
    }
  }

  /** The `[id]` of a refusal that came before the request was read. */
  function pathId(): string {
    try {
      return idFrom(name, url);
    } catch {
      return "";
    }
  }
}

export async function handleAdmin(
  name: AdminRouteName,
  raw: Request,
  options: HandlerOptions = {},
): Promise<Response> {
  let requestId = "req_unavailable";
  const cookies: string[] = [];
  let runtime: AdminRuntime | null = null;
  try {
    runtime =
      options.runtime !== undefined
        ? options.runtime
        : await resolveAdminRuntime(process.env, raw.headers);
    if (!runtime) {
      return respond(503, { ok: false, code: "admin_unavailable", requestId }, cookies);
    }
    requestId = `req_${runtime.ids.randomHex(16)}`;
    const request = { runtime, method: raw.method, headers: raw.headers, requestId };
    const data = await dispatch(name, request, raw, cookies);
    if (data instanceof DownloadFile) return downloadResponse(data, ADMIN_API_HEADERS);
    return respond(200, { ok: true, data }, cookies);
  } catch (error) {
    const refusal = toAdminError(error);
    if (runtime) {
      if (refusal.status >= 500) logCode(runtime, refusal.code, requestId);
      const session = cookieNames(runtime.mode).session;
      // A session that no longer counts is removed from the browser.
      if (refusal.code === "session_required" && !cookies.length) {
        cookies.push(serializeCookie(session, "", 0));
      }
    }
    if (name === "GET reports/[id]/pdf" && isPageVisit(raw.headers)) {
      const id = new URL(raw.url).pathname.replace(/\/+$/, "").split("/").at(-2) ?? "";
      if (ROW_ID.test(id)) return backToPage(`/admin/reports/${id}`, "later", ADMIN_API_HEADERS);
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
