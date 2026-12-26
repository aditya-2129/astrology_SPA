/**
 * The step from a public page to the order form, the account or the sign-in. Those pages have one
 * address for both languages, so this sets the language first. It leads to fixed places inside
 * this website only, and changes nothing but the language.
 */
import { LANGUAGE_COOKIE, ONE_YEAR_SECONDS, SITE_SLUG, cookieHeader } from "@arthaveda/core";

/** Null: there is no such step. `path` is what stands behind `/go/`. */
export function goTo(path: readonly string[]): Response | null {
  const [language, place, slug, ...rest] = path;
  if ((language !== "en" && language !== "hi") || rest.length > 0) return null;
  let to: string;
  if (place === "order" && slug !== undefined && slug.length <= 60 && SITE_SLUG.test(slug)) {
    to = `/order/${slug}`;
  } else if ((place === "account" || place === "sign-in") && slug === undefined) {
    to = `/${place}`;
  } else return null;
  return new Response(null, {
    status: 303,
    headers: {
      location: to,
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
      "set-cookie": cookieHeader(LANGUAGE_COOKIE, language, ONE_YEAR_SECONDS, "Lax"),
    },
  });
}
