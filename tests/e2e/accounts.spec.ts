/**
 * Customer sign-in on the built app: made-up numbers, and messages signed like Meta's by the
 * test itself. The server counts sign-ins from one address for the whole run, so this file starts
 * fewer than 20. It places one order.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import {
  messageCall,
  signBody,
  simulatedAccounts,
  type SimulatedMessage,
} from "@arthaveda/accounts/simulated-whatsapp";

const SHOTS = "generated/qa/frontend";
/** Fixture numbers. Never contacted. */
const NUMBER = "9000000001";
const OTHER = "9000000002";
const { whatsapp } = simulatedAccounts(process.env.ARTHAVEDA_ADMIN_SIM_SEED!);

test.describe.configure({ mode: "serial" });

const offOrigin: string[] = [];
const pageErrors: string[] = [];
const addresses: string[] = [];

async function visitor(browser: Browser): Promise<BrowserContext> {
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
  expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible({
    timeout: 15_000,
  });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function shot(page: Page, name: string) {
  const extra = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await extra(), name).toBeLessThanOrEqual(0);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll("button, main a, label:has(input)")]
      .filter((e) => e.getBoundingClientRect().height > 0)
      .filter((e) => e.getBoundingClientRect().height < 44)
      .map((e) => e.textContent),
  );
  expect(small, name).toEqual([]);
  await page.screenshot({
    path: `${SHOTS}/${test.info().project.name}-account-${name}.png`,
    fullPage: true,
    animations: "disabled",
  });
  if (test.info().project.name !== "mobile") return;
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await extra(), `${name} at 320 px`).toBeLessThanOrEqual(0);
  await page.setViewportSize(size);
}

/** Plays WhatsApp. Returns the status that Meta would see. */
async function whatsApp(message: Partial<SimulatedMessage> & { text: string }): Promise<number> {
  const body = JSON.stringify(
    messageCall(whatsapp, [{ from: `91${NUMBER}`, at: Date.now(), ...message }]),
  );
  const response = await fetch(`${test.info().project.use.baseURL}/api/webhooks/whatsapp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": signBody(whatsapp.appSecret, body),
    },
    body,
  });
  return response.status;
}

/** Types a number and returns the text to send. */
async function start(page: Page, number = NUMBER): Promise<string> {
  await page.goto("/sign-in");
  await expect(button(page, "Continue")).toBeEnabled();
  await page.getByLabel("Your mobile number").fill(number);
  await button(page, "Continue").click();
  await title(page, "Send us this message");
  return (await page.getByTestId("message").textContent())!;
}

/** Up to the point where the message has arrived and the person pressed Continue. */
async function proven(page: Page, number = NUMBER) {
  const text = await start(page, number);
  expect(await whatsApp({ text, from: `91${number}` })).toBe(200);
  await title(page, "We received your message");
  await button(page, "Continue").click();
}

let owner: BrowserContext;
let page: Page;
let code: string;
let orderUrl: string;
let orderNumber: string;

test.beforeAll(async ({ browser }) => {
  mkdirSync(SHOTS, { recursive: true });
  owner = await visitor(browser);
  page = await owner.newPage();
});
test.afterAll(async () => {
  await owner?.close();
});

test("creates an account with a message from the typed number (X-01)", async () => {
  const response = await page.goto("/sign-in");
  expect(response!.headers()["cache-control"]).toContain("no-store");
  expect(response!.headers()["referrer-policy"]).toBe("no-referrer");
  expect(response!.headers()["x-robots-tag"]).toBe("noindex");
  expect(response!.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  await title(page, "Sign in with WhatsApp");
  await shot(page, "number");

  // A wrong number, by keyboard only.
  await expect(button(page, "Continue")).toBeEnabled();
  const field = page.getByLabel("Your mobile number");
  await field.fill("12345");
  await field.press("Enter");
  await expect(page.getByText("Enter a 10-digit Indian mobile number.")).toBeVisible();
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("aria-invalid", "true");

  await field.fill("90000 00001");
  await field.press("Enter");
  await title(page, "Send us this message");
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  const text = (await page.getByTestId("message").textContent())!;
  expect(text).toMatch(/^Sign me in to ArthaVeda\. My code: [A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}\n/);
  const qr = page.getByRole("img", { name: /QR code/ });
  if (test.info().project.name === "desktop") await expect(qr).toBeVisible();
  else await expect(qr).toBeHidden();
  await shot(page, "send");

  // Reloading keeps the same message.
  await page.reload();
  await expect(page.getByTestId("message")).toHaveText(text);
  // The local tool plays the message, as described for the owner.
  const { baseURL } = test.info().project.use;
  const said = execFileSync(
    process.execPath,
    ["scripts/whatsapp-sim.ts", "--from", NUMBER, "--text", text, "--port", new URL(baseURL!).port],
    { encoding: "utf8" },
  );
  expect(said).toContain("Delivered");
  await title(page, "We received your message");
  await expect(page.getByText("It came from the number ending 01.")).toBeVisible();
  await shot(page, "confirm");
  await button(page, "Continue").click();

  await title(page, "Have you used an account here before?");
  await shot(page, "choose");
  await button(page, "Start a new account").click();
  await title(page, "Start a new account");
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await button(page, "Create account").click();
  await expect(page.getByText("Tick the box to create an account.")).toBeVisible();
  await expect(page.getByRole("checkbox")).toBeFocused();
  await shot(page, "notice");
  await page.getByRole("checkbox").check();
  await button(page, "Create account").click();

  await title(page, "Save your recovery code");
  code = (await page.getByTestId("recovery-code").textContent())!.trim();
  expect(code).toMatch(/^([A-Z2-9]{4}-){4}[A-Z2-9]{4}$/);
  await shot(page, "code");
  await expect(button(page, "Go to my account")).toBeDisabled();
  await page.getByRole("checkbox").check();
  await button(page, "Go to my account").click();
  await title(page, "Your account");
  await expect(page.getByText("Number ending 01")).toBeVisible();
  await expect(page.getByText("No orders here yet.")).toBeVisible();
  await expect(page.getByText(/This browser is not remembered/)).toBeVisible();
  await shot(page, "account-empty");
  // The code is shown once.
  await page.reload();
  expect(await page.content()).not.toContain(code);
});

test("adds a guest order placed in this browser, and remembers the browser (X-02)", async () => {
  await page.goto("/order/syn-dhan-yog");
  await expect(button(page, "Review order")).toBeEnabled();
  await page.getByLabel("Myself", { exact: true }).check();
  await page.getByLabel("Your name").fill("Madeup Buyer");
  await page.getByLabel("Your mobile number").fill(NUMBER);
  await page.getByLabel("Day", { exact: true }).fill("2");
  await page.getByLabel("Month", { exact: true }).fill("1");
  await page.getByLabel("Year", { exact: true }).fill("1970");
  await page.getByLabel("I know the exact time").check();
  await page.getByLabel("Time of birth").fill("03:04");
  await page.getByLabel("Place of birth").fill("Nashik");
  await page.getByRole("button", { name: "Find town" }).click();
  await page
    .getByRole("radio", { name: /^Nashik, / })
    .first()
    .check();
  await button(page, "Review order").click();
  await title(page, "Check your order");
  await page.getByRole("checkbox").check();
  await button(page, "Place order").click();
  await title(page, "Your order");
  orderUrl = page.url();
  orderNumber = (await page.getByText(/^AV-S-[0-9A-F]{12}$/).textContent())!;

  await button(page, "Add to my account").click();
  await expect(page.getByText("This order is in your account.")).toBeVisible();
  await shot(page, "order");
  await page.reload();
  await expect(page.getByText("This order is in your account.")).toBeVisible();
  await page.getByRole("link", { name: "Open my account" }).click();
  await title(page, "Your account");
  await expect(page.getByText(orderNumber, { exact: true })).toBeVisible();
  expect(await page.content()).not.toMatch(/Madeup|90000|1970/);
  // Until the page's code has loaded, its buttons are locked instead of ignoring a press.
  for (const path of ["/account", "/sign-in", orderUrl]) {
    expect(await (await page.request.get(path)).text(), path).toMatch(/<fieldset[^>]* disabled/);
  }

  await button(page, "Remember this browser").click();
  await shot(page, "remember");
  await button(page, "Remember it").click();
  await expect(page.getByRole("status").getByText("This browser is remembered.")).toBeVisible();
  await shot(page, "account");

  // Signing out needs no code afterwards, only the message.
  await button(page, "Sign out").click();
  await title(page, "You are signed out");
  await page.goto("/account");
  await title(page, "You are signed out");
  await page.goto(orderUrl);
  await title(page, "Your order");
  await expect(button(page, "Add to my account")).toHaveCount(0);
  await proven(page);
  await title(page, "Your account");
  await expect(page.getByText(orderNumber, { exact: true })).toBeVisible();
});

test("a stranger who gets the message sent for them finds an empty account (X-03)", async ({
  browser,
}) => {
  const context = await visitor(browser);
  const thief = await context.newPage();
  const answers: string[] = [];
  thief.on("response", async (response) => {
    if (response.url().includes("/api/")) answers.push(await response.text().catch(() => ""));
  });
  // The owner of the number was tricked into sending the stranger's code.
  await proven(thief);
  await title(thief, "Have you used an account here before?");
  await thief.getByRole("textbox", { name: "Recovery code" }).fill("ABCD-EFGH-JKLM-NPQR-STUV");
  await button(thief, "Open my account").click();
  await expect(thief.getByRole("alert").getByText("This code did not work")).toBeVisible();
  await button(thief, "Start a new account").click();
  await thief.getByRole("checkbox").check();
  await button(thief, "Create account").click();
  await title(thief, "Save your recovery code");
  await thief.getByRole("checkbox").check();
  await button(thief, "Go to my account").click();
  await expect(thief.getByText("No orders here yet.")).toBeVisible();
  await thief.goto(orderUrl);
  await title(thief, "This order can't be opened here");
  const seen = [await thief.content(), ...answers].join("\n");
  for (const secret of [orderNumber, code]) expect(seen).not.toContain(secret);

  const cookies = await context.cookies();
  expect(cookies.map((c) => c.name)).toEqual(["av_account_sim"]);
  expect(cookies[0]).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
  const kept = await thief.evaluate(() => [
    document.cookie,
    localStorage.length,
    sessionStorage.length,
  ]);
  expect(kept).toEqual(["", 0, 0]);
  await context.close();

  await page.goto("/account");
  await expect(page.getByText(orderNumber, { exact: true })).toBeVisible();
  await expect(page.getByText("Someone asked to change your number.")).toHaveCount(0);
});

test("explains a wrong sender, a forwarded and a hidden number (X-04)", async ({ browser }) => {
  const context = await visitor(browser);
  const other = await context.newPage();
  for (const [name, change, words] of [
    ["sender", { from: `91${OTHER}` }, "The message came from a different number"],
    ["forwarded", { forwarded: "forwarded" }, "The message was forwarded"],
    ["hidden", { from: null }, "WhatsApp did not share your number with us"],
  ] as const) {
    const text = await start(other);
    expect(await whatsApp({ text, ...change })).toBe(200);
    await title(other, words);
    await shot(other, `stopped-${name}`);
    // The right message afterwards does not bring it back.
    await whatsApp({ text });
    await other.reload();
    await title(other, words);
    await button(other, "Start again").click();
    await title(other, "Sign in with WhatsApp");
  }
  // Another browser cannot use the code, and "This wasn't me" ends it.
  const text = await start(other);
  const second = await visitor(browser);
  const elsewhere = await second.newPage();
  await elsewhere.goto("/sign-in");
  await title(elsewhere, "Sign in with WhatsApp");
  await whatsApp({ text });
  await title(other, "We received your message");
  await elsewhere.reload();
  await title(elsewhere, "Sign in with WhatsApp");
  await button(other, "This wasn't me").click();
  await title(other, "Sign in with WhatsApp");
  await other.reload();
  await title(other, "Sign in with WhatsApp");
  await second.close();
  await context.close();
});

test("the recovery code opens the account elsewhere and with a delay for a new number (X-05)", async ({
  browser,
}) => {
  const context = await visitor(browser);
  const phone = await context.newPage();
  // Another number: nothing opens, and the owner is told.
  await proven(phone, OTHER);
  await phone.getByRole("textbox", { name: "Recovery code" }).fill(code.toLowerCase());
  await button(phone, "Open my account").click();
  await title(phone, "Your account opens later");
  await shot(phone, "waiting");
  await button(phone, "Use another number").click();
  await title(phone, "Sign in with WhatsApp");
  await phone.goto("/account");
  await title(phone, "You are signed out");
  await page.goto("/account");
  await expect(page.getByText("Someone asked to change your number.")).toBeVisible();
  await shot(page, "change-warning");
  await button(page, "Stop this change").click();
  // As if the sign-in was a while ago: the page explains first, because the code ends too.
  await page.route("**/api/account/cancel-change", (route) =>
    route.fulfill({ status: 403, json: { code: "recent_needed", requestId: "req_made_up" } }),
  );
  await page.getByRole("dialog").getByRole("button", { name: "Stop this change" }).click();
  await expect(button(page, "Stop it without signing in")).toBeVisible();
  await shot(page, "stop-change");
  await page.unroute("**/api/account/cancel-change");
  await button(page, "Stop it without signing in").click();
  await expect(page.getByText("You have no recovery code.")).toBeVisible();
  await expect(page.getByText("Someone asked to change your number.")).toHaveCount(0);

  await button(page, "Make a recovery code").click();
  await button(page, "Make a new code").click();
  await title(page, "Save your recovery code");
  const next = (await page.getByTestId("recovery-code").textContent())!.trim();
  expect(next).not.toBe(code);
  await button(page, "I have saved it").click();
  await title(page, "Your account");

  // The right number and the new code open it here and end it everywhere else.
  await proven(phone);
  await phone.getByRole("textbox", { name: "Recovery code" }).fill(next);
  // The answer is lost once. Pressing again gives the same result.
  await phone.route("**/api/signin/recover", async (route) => {
    const held = await context.cookies();
    await route.fetch();
    await context.clearCookies();
    await context.addCookies(held);
    await route.abort();
  });
  await button(phone, "Open my account").click();
  await expect(phone.getByRole("alert").getByText("We could not confirm this")).toBeVisible();
  await phone.unroute("**/api/signin/recover");
  await button(phone, "Open my account").click();
  await title(phone, "Save your recovery code");
  code = (await phone.getByTestId("recovery-code").textContent())!.trim();
  await phone.getByRole("checkbox").check();
  await button(phone, "Go to my account").click();
  await expect(phone.getByText(orderNumber, { exact: true })).toBeVisible();
  await button(page, "Sign out everywhere").click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out everywhere" }).click();
  await title(page, "You are signed out");
  await page.close();
  page = phone;
  await owner.close();
  owner = context;
});

test("changes the number, removes the order and deletes the account (X-06)", async () => {
  await button(page, "Change number").click();
  await page.getByLabel("New mobile number").fill(OTHER);
  await page.getByRole("textbox", { name: "Recovery code" }).fill("wrong");
  await button(page, "Continue").click();
  await expect(page.getByRole("alert").getByText("This code did not work")).toBeVisible();
  await shot(page, "change-number");
  await page.getByRole("textbox", { name: "Recovery code" }).fill(code);
  await button(page, "Continue").click();
  await title(page, "Send us this message");
  // Sent from the old number: it stops, and the way back is not a dead end.
  await whatsApp({ text: (await page.getByTestId("message").textContent())! });
  await title(page, "The message came from a different number");
  await button(page, "Back to my account").click();
  await title(page, "Your account");
  await page.goto("/sign-in");
  await expect(page.getByText("You are signed in")).toBeVisible();
  await page.getByRole("link", { name: "Open my account" }).click();
  await button(page, "Change number").click();
  await page.getByLabel("New mobile number").fill(OTHER);
  await page.getByRole("textbox", { name: "Recovery code" }).fill(code);
  await button(page, "Continue").click();
  await title(page, "Send us this message");
  const text = (await page.getByTestId("message").textContent())!;
  expect(text).toContain("Use this number for my ArthaVeda account.");
  await whatsApp({ text, from: `91${OTHER}` });
  await title(page, "We received your message");
  await button(page, "Continue").click();
  await title(page, "Save your recovery code");
  await page.getByRole("checkbox").check();
  await button(page, "Go to my account").click();
  await expect(page.getByText("Number ending 02")).toBeVisible();

  await button(page, `Remove from account, order ${orderNumber}`).click();
  await button(page, "Remove from account").click();
  await expect(page.getByText("No orders here yet.")).toBeVisible();

  // Escape closes a question and gives the focus back.
  await button(page, "Delete account").click();
  await expect(page.getByRole("dialog").getByText("It cannot be undone.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page, "Delete account")).toBeFocused();
  await button(page, "Delete account").click();
  await shot(page, "delete");
  await page.getByRole("dialog").getByRole("button", { name: "Delete account" }).click();
  await title(page, "Account deleted");
  await page.goto("/account");
  await title(page, "You are signed out");
  expect(await owner.cookies()).toEqual([]);
});

test("sent nothing elsewhere and put nothing personal in an address", () => {
  expect(offOrigin).toEqual([]);
  expect(pageErrors).toEqual([]);
  expect(addresses.join("\n")).not.toMatch(/90000|Madeup|[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/);
});
