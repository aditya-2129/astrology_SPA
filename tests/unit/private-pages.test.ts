/** Pages about one person, and the admin site, are never stored, framed or indexed. */
import { readdirSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

const APP = resolve(import.meta.dirname, "../../apps/web/src/app");
/** All others are about a person, an order or the admin site. The webhook answers only with codes. */
const PUBLIC = [
  // Every public page of the website. It shows published pages and nothing about a person.
  "/abc",
  "/robots.txt",
  "/sitemap.xml",
  "/api/health",
  "/api/webhooks/whatsapp",
];
interface Config {
  headers(): Promise<{ source: string; headers: { key: string; value: string }[] }[]>;
}

const addresses = readdirSync(APP, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /^(page|route)\.tsx?$/.test(entry.name))
  .map((entry) => {
    const parts = relative(APP, entry.parentPath).split(sep).join("/").split("/");
    const names = parts.filter((part) => part && !part.startsWith("("));
    return `/${names.map((part) => part.replace(/^\[.*\]$/, "abc")).join("/")}`;
  });

describe("private pages", () => {
  it("all get the private headers, also one that is added later", async () => {
    // By its path only: the types of Next.js would change those of every other script.
    const path = new URL("../../apps/web/next.config.ts", import.meta.url).href;
    const { default: config } = (await import(/* @vite-ignore */ path)) as { default: Config };
    const rules = await config.headers();
    const isCovered = (address: string) =>
      rules.some(({ source, headers }) => {
        const pattern = new RegExp(`^${source.replace("/:path*", "(/.*)?")}$`);
        const names = headers.map(({ key, value }) => `${key}: ${value}`.toLowerCase());
        return pattern.test(address) && names.some((h) => /^cache-control: .*no-store/.test(h));
      });
    // Every other address, also an unknown one, at least cannot be framed.
    expect(rules[0]!.source).toBe("/((?!_next/static/).*)");
    expect(rules[0]!.headers.map(({ key }) => key)).toEqual(
      expect.arrayContaining(["X-Frame-Options", "Content-Security-Policy", "Referrer-Policy"]),
    );
    expect(addresses).toContain("/account/orders/abc/report");
    expect(addresses.filter((a) => !isCovered(a) && !PUBLIC.includes(a))).toEqual([]);
  });
});
