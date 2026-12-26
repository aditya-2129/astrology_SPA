import { expect, test } from "@playwright/test";
import { messageCall, signBody, simulatedAccounts } from "@arthaveda/accounts/simulated-whatsapp";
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

test("linked self details are editable and cleared after sign-out in another tab", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(120000);
  const origin = new URL(baseURL!).origin;
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  const phone = "9000000006";
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const picker = page.getByRole("heading", { name: en.profiles.heading });
  const time = page.locator('input[type="time"]');
  const form = "/order/dhan-yog";
  await page.goto(form);
  await expect(button(en.order.review)).toBeEnabled();
  await expect(picker).toHaveCount(0);
  await field(en.relations.self).check();
  await page.getByLabel(en.order.buyerName).fill("Madeup Profile");
  await page.getByLabel(en.order.phone).fill(phone);
  await field(en.order.day).fill("23");
  await field(en.order.month).fill("11");
  await field(en.order.year).fill("1987");
  await page.getByLabel(en.precisions.exact).check();
  await time.fill("10:47");
  await page.getByLabel(en.town.label).fill("Mumbai");
  await button(en.town.find).click();
  await page
    .getByRole("radio", { name: /^Mumbai, Maharashtra/ })
    .first()
    .check();
  await page.getByLabel(en.order.reuse).check();
  await button(en.order.review).click();
  await expect(page.getByRole("heading", { name: en.review.title })).toBeVisible({
    timeout: 20000,
  });
  await page.getByRole("checkbox").check();
  await button(en.review.submit).click();
  await expect(page.getByRole("link", { name: en.status.read })).toBeVisible({ timeout: 60000 });

  const account = await context.newPage();
  const click = async (name: string) => account.getByRole("button", { name, exact: true }).click();
  await account.goto("/sign-in");
  await expect(account.getByRole("button", { name: "Continue" })).toBeEnabled();
  await account.getByLabel("Your mobile number").fill(phone);
  await click("Continue");
  const text = (await account.getByTestId("message").textContent())!;
  const { whatsapp } = simulatedAccounts(process.env.ARTHAVEDA_ADMIN_SIM_SEED!);
  const body = JSON.stringify(
    messageCall(whatsapp, [{ from: "91" + phone, at: Date.now(), text }]),
  );
  const sent = await context.request.post("/api/webhooks/whatsapp", {
    data: body,
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": signBody(whatsapp.appSecret, body),
    },
  });
  expect(sent.status()).toBe(200);
  await expect(account.getByRole("heading", { name: "We received your message" })).toBeVisible({
    timeout: 15000,
  });
  await click("Continue");
  await click("Start a new account");
  await account.getByRole("checkbox").check();
  await click("Create account");
  await expect(account.getByTestId("recovery-code")).toBeVisible();
  await account.getByRole("checkbox").check();
  await click("Go to my account");
  await expect(account.getByRole("heading", { name: "Your account" })).toBeVisible();
  await page.reload();
  await button("Add to my account").click();
  await expect(page.getByText("This order is in your account.")).toBeVisible();
  await page.goto(form);
  await expect(picker).toBeVisible();
  await button(en.profiles.load).click();
  await button(en.profiles.choose).click();
  await expect(field(en.order.year)).toHaveValue("1987");
  await expect(field(en.order.month)).toHaveValue("11");
  await expect(field(en.order.day)).toHaveValue("23");
  await expect(time).toHaveValue("10:47");
  await expect(page.getByLabel(en.town.label)).toHaveValue(/^Mumbai/);
  await expect(page.getByLabel(en.order.reuse)).not.toBeChecked();
  await field(en.order.day).fill("22");
  await page.getByLabel(en.order.phone).fill(phone);
  await button(en.order.review).click();
  await expect(page.getByRole("heading", { name: en.review.title })).toBeVisible();
  await expect(page.getByText(/22.*1987/)).toBeVisible();
  await button(en.review.edit).click();
  await expect(field(en.order.day)).toHaveValue("22");
  await click("Sign out");
  await expect(account.getByRole("heading", { name: "You are signed out" })).toBeVisible();
  await expect(picker).toHaveCount(0);
  for (const label of [en.order.day, en.order.month, en.order.year])
    await expect(field(label)).toHaveValue("");
  await expect(page.getByLabel(en.order.buyerName)).toHaveValue("");
  await expect(page.getByLabel(en.town.label)).toHaveValue("");
  await expect(page.locator('input[type="time"]')).toHaveCount(0);
});
