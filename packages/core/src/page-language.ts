/**
 * The language of the customer pages. The visitor chooses it with the link on every page. The
 * cookie holds one of two words, so it says nothing about a person.
 */
import { CONTENT_LANGUAGES, type ContentLanguage } from "./content/blocked.ts";
import { cookieHeader, readCookie, readLimitedJson } from "./http.ts";

export type PageLanguage = ContentLanguage;
export const LANGUAGE_COOKIE = "av_lang";
export const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

const known = (value: unknown): PageLanguage | null =>
  CONTENT_LANGUAGES.find((language) => language === value) ?? null;

/** English without a choice, and for anything that is not one of the two words. */
export const pageLanguage = (headers: Headers): PageLanguage =>
  known(readCookie(headers, LANGUAGE_COOKIE)) ?? "en";

/** Answers `{ "language": "hi" }` from our own page. Everything else is refused. */
export async function chooseLanguage(request: Request): Promise<Response> {
  const answer = (status: number, headers: Record<string, string> = {}) =>
    Response.json(
      { ok: status === 200 },
      { status, headers: { "cache-control": "private, no-store", ...headers } },
    );
  const site = request.headers.get("sec-fetch-site");
  const type = (request.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  // A form of another website can send neither this type nor this header.
  if ((site !== null && site !== "same-origin") || type !== "application/json") return answer(403);
  try {
    const body = (await readLimitedJson(request, 64)) as { language?: unknown } | null;
    const language = known(body?.language);
    if (!language) return answer(400);
    return answer(200, {
      "set-cookie": cookieHeader(LANGUAGE_COOKIE, language, ONE_YEAR_SECONDS, "Lax"),
    });
  } catch {
    return answer(400);
  }
}
