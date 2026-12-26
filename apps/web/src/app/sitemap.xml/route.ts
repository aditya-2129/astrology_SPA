/** Only published public pages, in both languages. Empty until the website is open to search. */
import { sitemapEntries } from "@arthaveda/checkout/site";

const link = (language: string, address: string) =>
  `<xhtml:link rel="alternate" hreflang="${language}" href="${address}"/>`;

export async function GET(request: Request) {
  // Addresses are made of our own origin and of small letters, digits and hyphens.
  const entries = await sitemapEntries({ headers: request.headers });
  const urls = entries.flatMap(({ en, hi }) =>
    [en, hi].map(
      (address) =>
        `<url><loc>${address}</loc>${link("en", en)}${link("hi", hi)}${link("x-default", en)}</url>`,
    ),
  );
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join("\n")}</urlset>\n`,
    { headers: { "content-type": "application/xml; charset=utf-8" } },
  );
}
