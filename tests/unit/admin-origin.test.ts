import { describe, expect, it } from "vitest";
import { assertSameOrigin, readJsonBody } from "../../packages/admin/src/origin.ts";

const ORIGIN = "https://admin.example.test";
const good = {
  origin: ORIGIN,
  "sec-fetch-site": "same-origin",
  "content-type": "application/json; charset=utf-8",
  "x-arthaveda-admin": "1",
};
const check = (change: Record<string, string | null>) => {
  const headers = new Headers(good);
  for (const [name, value] of Object.entries(change)) {
    if (value === null) headers.delete(name);
    else headers.set(name, value);
  }
  return () => assertSameOrigin(headers, ORIGIN);
};

describe("forged requests (C-05)", () => {
  it("accepts the app's own request, with or without sec-fetch-site", () => {
    expect(check({})).not.toThrow();
    expect(check({ "sec-fetch-site": null })).not.toThrow();
  });

  it.each<Record<string, string | null>>([
    { origin: null },
    { origin: "null" },
    { origin: "https://evil.example.test" },
    { origin: `${ORIGIN}.evil.test` },
    { "sec-fetch-site": "same-site" },
    { "sec-fetch-site": "cross-site" },
    { "content-type": "text/plain" },
    { "content-type": "application/x-www-form-urlencoded" },
    { "content-type": null },
    { "x-arthaveda-admin": null },
    { "x-arthaveda-admin": "true" },
  ])("refuses %o", (change) => {
    expect(check(change)).toThrow("bad_origin");
  });
});

describe("request bodies", () => {
  const post = (body: string) =>
    readJsonBody(new Request(`${ORIGIN}/api/admin/session`, { method: "POST", body }));

  it("reads JSON up to 64 KB and refuses the rest", async () => {
    expect(await post('{"a":1}')).toEqual({ a: 1 });
    expect(await post("")).toEqual({});
    await expect(post("{")).rejects.toThrow("invalid_request");
    await expect(post(JSON.stringify("x".repeat(70_000)))).rejects.toThrow("invalid_request");
  });
});
