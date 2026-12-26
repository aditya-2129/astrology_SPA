/** Signing in to the admin area with a made-up account. */
import { expect, test, type Page } from "@playwright/test";
import { simulatedEmail, simulatedPassword } from "../../packages/admin/src/simulated/accounts.ts";
import { totpCode } from "../../packages/admin/src/simulated/totp.ts";

export const seed = process.env.ARTHAVEDA_ADMIN_SIM_SEED!;

const STEP = 30_000;

/**
 * A code is accepted once, so try this half-minute and the next, which the server also accepts.
 * If both are used up, wait like a person would: the code after the turn has never been valid
 * before. The server ends a session after five wrong codes.
 */
export async function enterCode(
  page: Page,
  secret: string,
  label: string | RegExp,
  button: string,
) {
  for (const turn of ["this", "next", "after"]) {
    const field = page.getByLabel(label);
    if (turn === "after") {
      const left = STEP - (Date.now() % STEP) + 200;
      test.info().setTimeout(test.info().timeout + left);
      await page.waitForTimeout(left);
    }
    await field.fill(totpCode(secret, Date.now() + (turn === "this" ? 0 : STEP)));
    const answered = page.waitForResponse((r) => r.url().includes("/api/admin/"));
    await page.getByRole("button", { name: button, exact: true }).click();
    if ((await answered).ok()) return;
    // The screen empties the field after a refusal. A code typed before that would be lost.
    await expect(field).toHaveValue("");
  }
  throw new Error("No code was accepted");
}

export async function passwordStep(page: Page, name: string) {
  await page.getByLabel("Email").fill(simulatedEmail(name));
  await page.getByLabel("Password", { exact: true }).fill(simulatedPassword(seed, name));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

export const title = (page: Page, name: string | RegExp) =>
  expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
