import { expect, test } from "@playwright/test";
import { en } from "../../apps/web/src/text/en.ts";
import { hi } from "../../apps/web/src/text/hi.ts";

test.skip(process.env.E2E_PROCESS_ORDERS !== "1", "Dedicated local worker run");
for (const language of ["en", "hi"] as const) {
  test(
    "guest order to private PDF and read-only transfer " + language,
    async ({ page, browser, baseURL }) => {
      test.setTimeout(120000);
      const words = language === "en" ? en : hi;
      const origin = new URL(baseURL!).origin;
      await page
        .context()
        .route("**/*", (route) =>
          new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
        );
      await page.goto((language === "hi" ? "/hi" : "") + "/reports/dhan-yog");
      await page.locator('a[href*="/order/dhan-yog"]').first().click();
      await expect(page.getByRole("button", { name: words.order.review })).toBeEnabled();
      await page.getByLabel(words.relations.self, { exact: true }).check();
      await page.getByLabel(words.order.buyerName).fill("Madeup Buyer");
      await page.getByLabel(words.order.phone).fill("9000000001");
      for (const [field, value] of [
        ["day", "23"],
        ["month", "11"],
        ["year", "1987"],
      ] as const)
        await page.getByLabel(words.order[field], { exact: true }).fill(value);
      await page.getByLabel(words.precisions.exact).check();
      await page.locator('input[type="time"]').fill("10:47");
      await page.getByLabel(words.town.label).fill("Mumbai");
      await page.getByRole("button", { name: words.town.find }).click();
      await page
        .getByRole("radio", { name: /^Mumbai, Maharashtra/ })
        .first()
        .check();
      await page.getByRole("button", { name: words.order.review }).click();
      await expect(page.getByRole("checkbox")).toHaveCount(1, { timeout: 20000 });
      await page.getByRole("checkbox").check();
      await page.getByRole("button", { name: words.review.submit }).click();
      const read = page.getByRole("link", { name: words.status.read });
      await expect(read).toBeVisible({ timeout: 60000 });
      const second = await browser.newPage({ baseURL: origin, serviceWorkers: "block" });
      try {
        await second.goto(page.url());
        await expect(second.locator('a[href$="/report"]')).toHaveCount(0);
        await page.getByRole("button", { name: words.transfer.open }).click();
        await page.getByRole("button", { name: words.transfer.confirm }).click();
        const code = await page.locator("#transfer-reference").inputValue();
        await second.goto("/my-order/open");
        await second.locator("#transfer-open-reference").fill(code);
        await second.getByRole("button", { name: en.openOrder.submit }).click();
        await second.locator('a[href$="/report"]').click();
        const pdf = second.locator('a[href$="/pdf"]').first();
        const result = await second.request.get(
          new URL((await pdf.getAttribute("href"))!, origin).href,
        );
        expect(result.headers()["content-type"]).toContain("application/pdf");
        expect((await result.body()).subarray(0, 5).toString()).toBe("%PDF-");
      } finally {
        await second.close();
      }
    },
  );
}
