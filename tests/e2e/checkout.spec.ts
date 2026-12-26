/**
 * Guest orders on the built app, with made-up details. The server counts orders from one address
 * for the whole run, so this file must place fewer than ten.
 */
import { mkdirSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { hi } from "../../apps/web/src/text/hi.ts";

const FORM = "/order/syn-dhan-yog";
const SHOTS = "generated/qa/frontend";
/** A fixture number. Never contacted. */
const NUMBER = "90000 00001";

test.describe.configure({ mode: "serial" });

const offOrigin: string[] = [];
const pageErrors: string[] = [];
const addresses: string[] = [];

async function visitor(browser: import("@playwright/test").Browser): Promise<BrowserContext> {
  const { baseURL, viewport, isMobile, hasTouch } = test.info().project.use;
  const context = await browser.newContext({
    baseURL: baseURL!,
    viewport: viewport!,
    isMobile: isMobile ?? false,
    hasTouch: hasTouch ?? false,
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) => {
    addresses.push(route.request().url());
    if (new URL(route.request().url()).origin === baseURL) return route.fallback();
    offOrigin.push(route.request().url());
    return route.abort();
  });
  context.on("page", (page) => page.on("pageerror", (e) => pageErrors.push(e.message)));
  return context;
}

const title = (page: Page, name: string) =>
  expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function fits(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(extra, page.url()).toBeLessThanOrEqual(0);
}

async function shot(page: Page, name: string) {
  await fits(page);
  await page.screenshot({
    path: `${SHOTS}/${test.info().project.name}-order-${name}.png`,
    fullPage: true,
    animations: "disabled",
  });
}

interface Person {
  relation?: string;
  name?: string;
  time?: string;
}

async function fill(page: Page, { relation = "Myself", name, time = "03:04" }: Person = {}) {
  await expect(button(page, "Review order")).toBeEnabled();
  await page.getByLabel(relation, { exact: true }).check();
  await page.getByLabel("Your name").fill("Madeup Buyer");
  if (name) await page.getByLabel("Their name").fill(name);
  await page.getByLabel("Your mobile number").fill(NUMBER);
  await page.getByLabel("Day", { exact: true }).fill("2");
  await page.getByLabel("Month", { exact: true }).fill("1");
  await page.getByLabel("Year", { exact: true }).fill("1970");
  await page.getByLabel("I know the exact time").check();
  await page.getByLabel("Time of birth").fill(time);
  await chooseTown(page, "Aurangabad", "Aurangabad, Aurangabad district, Bihar, India");
}

async function chooseTown(page: Page, text: string, label: string) {
  await page.getByLabel("Place of birth").fill(text);
  await button(page, "Find town").click();
  await page.getByRole("radio", { name: label, exact: true }).check();
}

async function review(page: Page) {
  await button(page, "Review order").click();
  await title(page, "Check your order");
}

async function agreeAndPlace(page: Page, name = "Place order") {
  await page.getByRole("checkbox").check();
  await button(page, name).click();
}

async function orderNumber(page: Page): Promise<string> {
  await title(page, "Your order");
  return (await page.getByText(/^AV-S-[0-9A-F]{12}$/).textContent())!;
}

let first: BrowserContext;
let earlier: { url: string; number: string; family: string };

test.beforeAll(async ({ browser }) => {
  mkdirSync(SHOTS, { recursive: true });
  first = await visitor(browser);
});
test.afterAll(async () => {
  await first?.close();
});

test("orders for oneself, then for a family member, without signing in (X-01)", async () => {
  const page = await first.newPage();
  const response = await page.goto(FORM);
  expect(response!.headers()["cache-control"]).toContain("no-store");
  expect(response!.headers()["referrer-policy"]).toBe("no-referrer");
  expect(response!.headers()["x-robots-tag"]).toBe("noindex");
  expect(response!.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  await title(page, "Order your report");
  // Nothing is chosen for the person.
  for (const box of await page.locator("input[type=checkbox], input[type=radio]").all()) {
    await expect(box).not.toBeChecked();
  }
  await expect(page.getByLabel("Email")).toHaveCount(0);
  await shot(page, "form");
  await fill(page);
  await review(page);
  await expect(page.getByText("2 January 1970")).toBeVisible();
  await expect(page.getByText("Aurangabad, Aurangabad district, Bihar, India")).toBeVisible();
  await expect(page.getByText("5 hours 30 minutes ahead of UTC")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Before you order" })).toBeVisible();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await shot(page, "review");
  await agreeAndPlace(page);
  const own = await orderNumber(page);
  await expect(page.getByText("Order received", { exact: true })).toBeVisible();
  await shot(page, "status");
  // The page shows the order, not the person.
  for (const text of ["Madeup", "90000", "1970", "03:04", "Aurangabad"]) {
    expect(await page.content()).not.toContain(text);
  }

  await page.goto(FORM);
  await fill(page, { relation: "Mother or father", name: "Madeup Parent", time: "06:40" });
  await page.getByLabel("I know it roughly").check();
  await page.getByLabel("Within 5 minutes").check();
  await review(page);
  await expect(page.getByText("06:40, within 5 minutes")).toBeVisible();
  await expect(page.getByText("your report leaves out")).toBeVisible();
  await expect(page.getByText("strengths of planets and houses")).toBeVisible();
  await shot(page, "review-rough");
  // The same browser is told about its own recent order.
  await expect(page.getByText("You placed an order for this report")).toBeVisible();
  await expect(page.getByText(own)).toBeVisible();
  await agreeAndPlace(page, "Place another order");
  await expect(page).toHaveURL(/\/my-order\//);
  const second = await orderNumber(page);
  expect(second).not.toBe(own);
  earlier = { url: page.url(), number: second, family: "Madeup Parent" };
  await page.close();
});

test("the same number in a fresh browser shows nothing from before (X-02)", async ({ browser }) => {
  const context = await visitor(browser);
  const page = await context.newPage();
  const answers: string[] = [];
  page.on("response", async (response) => {
    if (response.url().includes("/api/")) answers.push(await response.text().catch(() => ""));
  });
  await page.goto(FORM);
  await fill(page);
  await review(page);
  await expect(page.getByText("You placed an order")).toHaveCount(0);
  const seen = [await page.content()];
  // This one is placed in Hindi, and its page then speaks Hindi too.
  await button(page, "हिन्दी").click();
  await title(page, hi.review.title);
  await agreeAndPlace(page, hi.review.submit);
  await title(page, hi.status.title);
  await expect(page).toHaveTitle(`${hi.titles.myOrder} | ArthaVeda`);
  await expect(page.getByText(hi.stages.received[0], { exact: true })).toBeVisible();
  await page.reload();
  await title(page, hi.status.title);
  seen.push(await page.content());
  await button(page, "English").click();
  const number = await orderNumber(page);
  expect(number).not.toBe(earlier.number);
  const cookies = await context.cookies();
  expect(cookies).toHaveLength(2);
  expect(cookies.find(({ name }) => name === "av_lang")?.value).toBe("en");
  for (const cookie of cookies) {
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
  }
  const text = [...seen, ...answers, JSON.stringify(cookies)].join("\n");
  for (const secret of [earlier.number, earlier.family, earlier.url.split("/").pop()!]) {
    expect(text).not.toContain(secret);
  }
  expect(answers.length).toBeGreaterThanOrEqual(2);

  // The address of the other person's order opens nothing.
  await page.goto(earlier.url);
  await title(page, "This order can't be opened here");
  await expect(page.getByText(earlier.number)).toHaveCount(0);
  await shot(page, "unavailable");

  // Nothing is kept in the browser, and the secret is not readable.
  const kept = await page.evaluate(() => [
    document.cookie,
    localStorage.length,
    sessionStorage.length,
  ]);
  expect(kept).toEqual(["", 0, 0]);
  await context.close();
});

test("names every problem, by keyboard and on a narrow phone (G-01)", async () => {
  const page = await first.newPage();
  await page.goto(FORM);
  await expect(button(page, "Review order")).toBeEnabled();
  await button(page, "Review order").focus();
  await page.keyboard.press("Enter");
  const alert = page.getByRole("alert").filter({ hasText: "Please check these details" });
  await expect(alert).toBeFocused();
  await expect(alert.getByRole("link")).toHaveCount(6);
  await shot(page, "errors");
  await alert.getByRole("link", { name: "Enter your name, using letters." }).press("Enter");
  await expect(page.getByLabel("Your name")).toBeFocused();
  await expect(page.getByLabel("Your name")).toHaveAttribute("aria-invalid", "true");
  await alert.getByRole("link", { name: "Choose who the report is for." }).press("Enter");
  await expect(page.getByLabel("Myself")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.getByLabel("Myself")).toBeChecked();

  // Children are refused before anything is sent.
  await fill(page);
  await page.getByLabel("Year", { exact: true }).fill(String(new Date().getFullYear() - 5));
  await button(page, "Review order").click();
  await expect(page.getByRole("alert").getByText(/18 or older/)).toBeVisible();
  await page.getByLabel("Year", { exact: true }).fill("1970");

  // A number from abroad is refused by the server, which leads back with everything filled in.
  await page.getByLabel("Your mobile number").fill("+1 415 555 0100");
  await review(page);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await button(page, "Place another order").click();
  await expect(page.getByRole("alert").getByText(/Tick the box/)).toBeVisible();
  await agreeAndPlace(page, "Place another order");
  await title(page, "Order your report");
  await expect(page.getByRole("alert").getByText("Indian mobile numbers only")).toBeVisible();
  await expect(page.getByRole("radio", { name: /Bihar, India$/ })).toBeChecked();

  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 640 });
  await fits(page);
  await page.getByLabel("Your mobile number").fill(NUMBER);
  await review(page);
  await fits(page);
  await page.setViewportSize(size);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll("button, main a, label:has(input)")]
      .filter((e) => e.getBoundingClientRect().height > 0)
      .filter((e) => e.getBoundingClientRect().height < 44)
      .map((e) => e.textContent),
  );
  expect(small).toEqual([]);
  await page.close();
});

test("asks for the right town, a close time and the right clock, by keyboard (E)", async () => {
  const page = await first.newPage();
  await page.goto(FORM);
  await fill(page);
  const place = page.getByLabel("Place of birth");
  const matches = page.getByRole("group", { name: "Choose the right place" });

  // Enter looks for the town and does not send the form. Two towns, and none is chosen.
  await place.fill("Aurangabad");
  await place.press("Enter");
  await expect(matches.getByRole("radio")).not.toHaveCount(0);
  const names = await matches
    .getByRole("radio")
    .evaluateAll((all) => all.map((radio) => radio.closest("label")!.textContent));
  expect(names).toContain("Aurangabad, Aurangabad district, Bihar, India");
  expect(names).toContain("Aurangabad, Aurangabad district, Maharashtra, India");
  for (const radio of await matches.getByRole("radio").all()) await expect(radio).not.toBeChecked();
  await expect(page.getByRole("status").filter({ hasText: "found" })).toBeVisible();
  await shot(page, "towns");
  await button(page, "Review order").click();
  await expect(page.getByRole("alert").getByText(/Find the town/)).toBeVisible();
  await page.keyboard.press("Tab");
  await matches.getByRole("radio").first().focus();
  await page.keyboard.press("Space");
  await expect(matches.getByRole("radio").first()).toBeChecked();
  // Another text is another question.
  await place.fill("Aurangabadd");
  await expect(matches).toHaveCount(0);
  // A small mistake still finds it, and again nothing is chosen for the customer.
  await button(page, "Find town").click();
  await expect(matches.getByRole("radio")).not.toHaveCount(0);
  for (const radio of await matches.getByRole("radio").all()) await expect(radio).not.toBeChecked();
  await place.fill("Qwrtzplk");
  await button(page, "Find town").click();
  await expect(page.getByText("We found no town with this name.")).toBeVisible();

  // No time, no order: said at once, and never replaced by a guess.
  await page.getByLabel("I don't know it").check();
  await expect(page.getByText("This report needs a birth time")).toBeVisible();
  await expect(page.getByLabel("Time of birth")).toHaveCount(0);
  await shot(page, "no-time");
  await page.getByLabel("I know it roughly").check();
  await page.getByLabel("Less sure").check();
  await expect(page.getByText("This report needs a birth time")).toBeVisible();
  await page.getByLabel("Time of birth").fill("06:40");
  await page.getByLabel("Within an hour").check();
  await chooseTown(page, "Lucknow", "Lucknow, Lucknow district, Uttar Pradesh, India");
  await button(page, "Review order").click();
  await expect(page.getByRole("alert").getByText(/which sign was rising/)).toBeVisible();
  await shot(page, "too-rough");

  // 14 October 1945 in India: from midnight the clocks went back, so 23:30 came twice.
  await page.getByLabel("I know the exact time").check();
  await page.getByLabel("Time of birth").fill("23:30");
  await page.getByLabel("Day", { exact: true }).fill("14");
  await page.getByLabel("Month", { exact: true }).fill("10");
  await page.getByLabel("Year", { exact: true }).fill("1945");
  await button(page, "Review order").click();
  await expect(page.getByRole("alert").getByText(/this time came twice/)).toBeVisible();
  await shot(page, "clock-twice");
  await page.getByRole("group", { name: "Which one was it?" }).getByLabel("The second").check();
  await review(page);
  await expect(page.getByText("5 hours 30 minutes ahead of UTC")).toBeVisible();
  await expect(page.getByText("We check the clock time first")).toBeVisible();
  await shot(page, "review-unsure");
  await page.close();
});

test("keeps the details and one order when the connection fails (G-02)", async ({ browser }) => {
  const context = await visitor(browser);
  const page = await context.newPage();
  await page.goto(FORM);
  await fill(page);
  await context.setOffline(true);
  await button(page, "Review order").click();
  await expect(page.getByRole("alert").getByText("You are offline")).toBeVisible();
  await context.setOffline(false);
  // While the answer is on its way, nothing can be changed any more.
  let answer = () => {};
  const waiting = new Promise<void>((done) => (answer = done));
  await page.route("**/api/checkout/birth", async (route) => {
    await waiting;
    await route.continue();
  });
  const press = button(page, "Review order");
  await press.click();
  const waitingButton = page.getByRole("button", { name: "One moment…" });
  await expect(waitingButton).toBeFocused();
  for (const town of await page.locator('input[name="town"]').all()) {
    await expect(town).toBeDisabled();
  }
  await expect(page.getByLabel("Your name")).not.toBeEditable();
  answer();
  await title(page, "Check your order");
  await page.unroute("**/api/checkout/birth");

  // The browser's own Back keeps everything.
  await page.goBack();
  await title(page, "Order your report");
  await expect(page.getByLabel("Your name")).toHaveValue("Madeup Buyer");
  await review(page);

  // The order is saved, but its answer never arrives.
  await page.route("**/api/checkout/submit", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await agreeAndPlace(page);
  await expect(page.getByRole("alert").getByText("We could not confirm this")).toBeVisible();
  await page.unroute("**/api/checkout/submit");
  // Hours later, or on a phone with a wrong clock, the same press still finds the same order.
  await page.evaluate(() => {
    const real = Date.now;
    Date.now = () => real() + 3 * 60 * 60 * 1000;
  });
  const starts: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/checkout/start")) starts.push(r.url());
  });
  await button(page, "Place order").click();
  const number = await orderNumber(page);
  expect(starts).toEqual([]);

  // A new tab with a new form finds that one order, not two.
  const tab = await context.newPage();
  await tab.goto(FORM);
  await expect(tab.getByLabel("Your name")).toHaveValue("");
  await fill(tab);
  await review(tab);
  await expect(tab.getByText(number)).toBeVisible();
  expect(await context.cookies()).toHaveLength(2);
  await page.reload();
  expect(await orderNumber(page)).toBe(number);

  // The new form was sent, its answer lost, and the order then removed elsewhere: no dead end.
  await tab.route("**/api/checkout/submit", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await agreeAndPlace(tab, "Place another order");
  await expect(tab.getByRole("alert").getByText("We could not confirm this")).toBeVisible();
  await tab.unroute("**/api/checkout/submit");
  const opened = new URL(page.url()).pathname.split("/").pop()!;
  const kept = await context.cookies();
  const newest = kept.find((c) => !c.name.endsWith(opened))!;
  const gone = await tab.evaluate(
    async (ref) =>
      (
        await fetch(`/api/orders/${ref}/forget`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-arthaveda-order": "1" },
          body: "{}",
        })
      ).status,
    newest.name.split("_").pop()!,
  );
  expect(gone).toBe(200);
  await context.addCookies(kept);
  await button(tab, "Place another order").click();
  await expect(tab.getByRole("alert").getByText("access to it has ended")).toBeVisible();
  // The next press starts afresh and first shows the other order this browser holds.
  await button(tab, "Place order").click();
  await expect(tab.getByText("You placed an order for this report")).toBeVisible();
  await expect(tab.getByText(number)).toBeVisible();
  await expect(tab.getByText("access to it has ended")).toHaveCount(0);
  await expect(button(tab, "Place another order")).toBeEnabled();

  // Cancelling asks once more, then the order is gone for good.
  await button(page, "Cancel and delete my details").click();
  await expect(page.getByRole("dialog").getByText("It cannot be undone.")).toBeVisible();
  await shot(page, "cancel");
  // The answer is lost, so the browser never sees that its cookie was cleared. `route.fetch`
  // would apply that header, so the cookies are put back.
  const held = await context.cookies();
  await page.route("**/cancel", async (route) => {
    await route.fetch();
    await context.addCookies(held);
    await route.abort();
  });
  await button(page, "Cancel and delete").click();
  await expect(page.getByRole("alert").getByText("Repeating it is safe.")).toBeVisible();
  await page.unroute("**/cancel");
  await button(page, "Cancel and delete").click();
  await title(page, "Order cancelled");
  await page.reload();
  await title(page, "This order can't be opened here");

  await tab.close();
  await context.close();
});

test("removes access from this browser at once", async () => {
  const page = await first.newPage();
  await page.goto(earlier.url);
  await button(page, "Remove access from this device").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Your order is not cancelled.")).toBeVisible();
  await button(page, "Keep it").click();
  await expect(dialog).toHaveCount(0);
  await button(page, "Remove access from this device").click();
  await button(page, "Remove access").click();
  await title(page, "Access removed");
  await page.goto(earlier.url);
  await title(page, "This order can't be opened here");
  await page.close();
});

test("refuses an unknown report", async () => {
  const page = await first.newPage();
  await page.goto("/order/not-a-report");
  await title(page, "This report is not available");
  await page.close();
});

test("sent nothing elsewhere and put nothing personal in an address", () => {
  expect(offOrigin).toEqual([]);
  expect(pageErrors).toEqual([]);
  // Random IDs can hold any four digits, such as 1970, by chance.
  const readable = addresses.join("\n").replace(/[0-9a-f]{16,}/gi, "#");
  expect(readable).not.toMatch(/Madeup|90000|1970|Aurangabad|Kashmere|1275339/i);
});
