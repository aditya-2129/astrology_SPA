/**
 * Search engines may open the pages, because they can obey "do not list" only on a page that they
 * may read. This protects nothing: private pages have their own access checks.
 */
import { isOpenForSearch, publicOrigin } from "@arthaveda/checkout/site";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const origin = isOpenForSearch(process.env) ? publicOrigin(process.env, request.headers) : null;
  const lines = [
    "User-agent: *",
    "Allow: /",
    ...(origin ? [`Sitemap: ${origin}/sitemap.xml`] : []),
  ];
  return new Response(`${lines.join("\n")}\n`, {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
