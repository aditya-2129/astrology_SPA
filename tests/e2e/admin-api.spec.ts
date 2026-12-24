/** Signs in on the built app with a made-up account and checks what the browser stored. */
import { expect, test, type Page } from "@playwright/test";
import {
  simulatedCode,
  simulatedEmail,
  simulatedPassword,
} from "../../packages/admin/src/simulated/accounts.ts";

const seed = process.env.ARTHAVEDA_ADMIN_SIM_SEED!;

function post(page: Page, path: string, body: object) {
  return page.evaluate(
    async ([url, json]) => {
      const response = await fetch(url!, {
        method: "POST",
        headers: { "content-type": "application/json", "x-arthaveda-admin": "1" },
        body: json!,
      });
      return {
        status: response.status,
        cache: response.headers.get("cache-control"),
        body: (await response.json()) as { ok: boolean; code?: string },
      };
    },
    [`/api/admin/${path}`, JSON.stringify(body)],
  );
}

test("admin sign-in keeps the session in a sealed, strict cookie", async ({ page }) => {
  // Not an account the screen tests use: a code is accepted once.
  const name = "administrator";
  await page.goto("/");
  const guest = await page.request.get("/api/admin/me");
  expect(guest.status()).toBe(401);
  expect(guest.headers()["cache-control"]).toBe("private, no-store");
  expect(guest.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");

  const password = simulatedPassword(seed, name);
  const first = await post(page, "session", { email: simulatedEmail(name), password });
  expect(first.status).toBe(200);
  expect(first.cache).toBe("private, no-store");
  const verified = await post(page, "session/verify", {
    factor: "totp",
    code: simulatedCode(seed, name),
  });
  expect(verified.body.ok).toBe(true);

  const cookies = await page.context().cookies();
  expect(cookies.map((c) => c.name).sort()).toEqual(["av_admin_device_sim", "av_admin_sim"]);
  for (const cookie of cookies) {
    expect(cookie).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "Strict",
      path: "/",
      domain: "127.0.0.1",
    });
    expect(cookie.value).not.toContain(name);
  }
  expect(await page.evaluate(() => document.cookie)).toBe("");
  const me = await page.evaluate(async () => (await fetch("/api/admin/me")).json());
  expect(me).toMatchObject({ ok: true, data: { simulated: true, via: "totp" } });
});
