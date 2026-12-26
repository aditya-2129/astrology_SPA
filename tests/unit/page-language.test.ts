/** The cookie that holds the language of the customer pages. */
import { describe, expect, it } from "vitest";
import { chooseLanguage, pageLanguage } from "@arthaveda/core";

const withCookie = (cookie: string) => pageLanguage(new Headers({ cookie }));
const send = (body: string, headers: Record<string, string> = {}) =>
  chooseLanguage(
    new Request("http://127.0.0.1:3187/api/language", {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...headers },
      body,
    }),
  );

describe("the language of a page", () => {
  it("is English unless one of the two was chosen", () => {
    expect(pageLanguage(new Headers({ "accept-language": "hi-IN" }))).toBe("en");
    expect(withCookie("av_lang=hi")).toBe("hi");
    expect(withCookie("other=hi; av_lang=en")).toBe("en");
    for (const odd of ["", "ta", "HI", "hi%0d%0a", "__proto__", '"><script>']) {
      expect(withCookie(`av_lang=${odd}`)).toBe("en");
    }
  });

  it("is saved from our own page only", async () => {
    const answer = await send('{"language":"hi"}');
    expect(answer.status).toBe(200);
    expect(answer.headers.get("cache-control")).toContain("no-store");
    expect(answer.headers.getSetCookie()).toEqual([
      "av_lang=hi; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax",
    ]);
    const refused = [
      send('{"language":"hi"}', { "sec-fetch-site": "cross-site" }),
      send('{"language":"hi"}', { "content-type": "text/plain" }),
      send('{"language":"ta"}'),
      send('{"language":"hi; Domain=evil.example"}'),
      send('{"language":["hi"]}'),
      send("null"),
      send("not json"),
      send(JSON.stringify({ language: "hi", more: "x".repeat(200) })),
    ];
    for (const one of await Promise.all(refused)) {
      expect(one.status).toBeGreaterThanOrEqual(400);
      expect(one.headers.getSetCookie()).toEqual([]);
    }
  });
});
