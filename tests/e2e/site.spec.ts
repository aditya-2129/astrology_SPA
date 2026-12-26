/**
 * The look of the customer pages in both languages: narrow screens, large text, keyboard, blocked
 * fonts, a slow or lost connection, and how much is loaded. The server counts orders and sign-ins
 * of a whole run, so this file starts four sign-ins and places no order.
 * One order is placed in Hindi in checkout.spec.ts.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { en, type Texts } from "../../apps/web/src/text/en.ts";
import { fill } from "../../apps/web/src/lib/fill.ts";
import { hi } from "../../apps/web/src/text/hi.ts";
import { messageCall, signBody, simulatedAccounts } from "@arthaveda/accounts/simulated-whatsapp";

const TEXTS = { en, hi };
type Language = keyof typeof TEXTS;
const LANGUAGES: readonly Language[] = ["en", "hi"];
const SHOTS = "generated/qa/frontend";
const FORM = "/order/syn-dhan-yog";
const isDev = process.env.E2E_DEV === "1";
/** A fixture number, also on the made-up orders. Never contacted. */
const NUMBER = "9000000003";

interface Made {
  name: string;
  ref: string;
  cookie: { name: string; value: string };
}
let reports: Made[];
const offOrigin: string[] = [];
const pageErrors: string[] = [];

test.beforeAll(({}, info) => {
  mkdirSync(SHOTS, { recursive: true });
  const file = resolve(`dist/e2e-admin-state-${info.project.name}.json`);
  ({ reports } = JSON.parse(readFileSync(file, "utf8")) as { reports: Made[] });
});
test.afterAll(() => {
  expect(offOrigin).toEqual([]);
  expect(pageErrors).toEqual([]);
});

async function visitor(browser: Browser, language: Language | null, more = {}) {
  const { baseURL, viewport, isMobile, hasTouch } = test.info().project.use;
  const context = await browser.newContext({
    baseURL: baseURL!,
    viewport: viewport!,
    isMobile: isMobile ?? false,
    hasTouch: hasTouch ?? false,
    serviceWorkers: "block",
    // Otherwise a dialog is looked at while it still fades in.
    reducedMotion: "reduce",
    ...more,
  });
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === baseURL) return route.fallback();
    offOrigin.push(route.request().url());
    return route.abort();
  });
  context.on("page", (page) => page.on("pageerror", (e) => pageErrors.push(e.message)));
  const cookie = (name: string, value: string) => ({
    name,
    value,
    domain: "127.0.0.1",
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Lax" as const,
  });
  await context.addCookies([
    ...(language ? [cookie("av_lang", language)] : []),
    ...reports.map((made) => cookie(made.cookie.name, made.cookie.value)),
  ]);
  return context;
}
const refOf = (name: string) => reports.find((made) => made.name === name)!.ref;

const title = (page: Page, name: string) =>
  expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const languageLink = (page: Page, t: Texts) => button(page, t.frame.otherLanguage);

/** Too wide, or text cut off inside a part. */
const tooWide = (page: Page) =>
  page.evaluate(() => {
    const extra = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const cut = [...document.querySelectorAll("button, a, dd, dt, h1, h2, h3, legend, label, p")]
      .filter((e) => {
        const style = getComputedStyle(e);
        return style.overflow !== "visible" && e.scrollWidth > e.clientWidth + 1;
      })
      .filter((e) => !e.className.toString().includes("sr-only"))
      .map((e) => e.textContent.slice(0, 40));
    const out = [...document.querySelectorAll("body *")]
      .filter((e) => !e.closest("[role=region], .sr-only, [aria-hidden=true], svg"))
      .filter((e) => {
        const box = e.getBoundingClientRect();
        return box.width > 0 && box.right > document.documentElement.clientWidth + 1;
      })
      .map((e) => `${e.tagName} ${e.textContent.slice(0, 40)}`);
    return { extra, cut, out };
  });
const FITS = { extra: 0, cut: [], out: [] };

const smallTargets = (page: Page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll(
        "button, header a, footer a, main a, summary, label:has(input), input:not([type=radio], [type=checkbox])",
      ),
    ]
      .filter((e) => !e.closest("[aria-hidden=true]") && e.checkVisibility())
      // A link inside a sentence may be as tall as its line (WCAG 2.5.8).
      .filter((e) => getComputedStyle(e).display !== "inline")
      .filter((e) => {
        const box = e.getBoundingClientRect();
        return box.width > 1 && (box.height < 43.9 || box.width < 43.9);
      })
      .map((e) => `${e.tagName} ${e.textContent.slice(0, 40)}`),
  );

/** Everything that a finished page has to pass, and a picture of it. */
async function inspect(page: Page, name: string) {
  const project = test.info().project.name;
  const before = page.viewportSize()!;
  await page.evaluate(() => document.fonts.ready);
  expect.soft(await smallTargets(page), `${name}: small targets`).toEqual([]);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect
    .soft(
      violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target.join(" "))]),
      `${name}: axe`,
    )
    .toEqual([]);
  await page.screenshot({
    path: `${SHOTS}/${project}-site-${name}.png`,
    fullPage: true,
    animations: "disabled",
  });
  // 640 and 320 are also a computer screen at 200% and 400%.
  for (const width of [280, 320, 360, 640, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect.soft(await tooWide(page), `${name} at ${width}`).toEqual(FITS);
  }
  await page.setViewportSize({ width: 360, height: 800 });
  // Letters twice as large, then the spacing that WCAG 1.4.12 asks for.
  for (const css of [
    "html { font-size: 200% }",
    "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important } p { margin-bottom: 2em !important }",
  ]) {
    const style = await page.addStyleTag({ content: css });
    expect.soft(await tooWide(page), `${name} with ${css.slice(0, 24)}`).toEqual(FITS);
    await style.evaluate((node) => (node as Element).remove());
  }
  await page.setViewportSize(before);
}

async function fillForm(page: Page, t: Texts) {
  await expect(button(page, t.order.review)).toBeEnabled();
  await page.getByLabel(t.relations.self, { exact: true }).check();
  await page.getByLabel(t.order.buyerName).fill("Madeup Buyer");
  await page.getByLabel(t.order.phone).fill(NUMBER);
  await page.getByLabel(t.order.day, { exact: true }).fill("2");
  await page.getByLabel(t.order.month, { exact: true }).fill("1");
  await page.getByLabel(t.order.year, { exact: true }).fill("1970");
  await page.getByLabel(t.precisions.approximate, { exact: true }).check();
  await page.getByLabel(t.order.birthTime).fill("06:40");
  await page.getByLabel(t.margins[5], { exact: true }).check();
  await page.getByLabel(t.town.label).fill("Aurangabad");
  await button(page, t.town.find).click();
  await page
    .getByRole("radio", { name: "Aurangabad, Aurangabad district, Bihar, India", exact: true })
    .check();
}

test("changes the language, keeps what was typed and asks for the agreement again", async ({
  browser,
}) => {
  const context = await visitor(browser, null);
  const page = await context.newPage();
  await page.goto(FORM);
  await title(page, en.order.title);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await fillForm(page, en);
  const own = async () => (await context.cookies()).filter(({ name }) => name === "av_lang");
  expect(await own()).toEqual([]);

  await languageLink(page, en).click();
  await title(page, hi.order.title);
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
  await expect(page).toHaveTitle(`${hi.titles.order} | ArthaVeda`);
  expect(await own()).toMatchObject([
    { value: "hi", httpOnly: true, secure: true, sameSite: "Lax" },
  ]);
  await expect(page.getByLabel(hi.order.buyerName)).toHaveValue("Madeup Buyer");
  await expect(page.getByLabel(hi.order.year, { exact: true })).toHaveValue("1970");
  await expect(page.getByLabel(hi.margins[5], { exact: true })).toBeChecked();
  await expect(page.getByText(/\d जगहें मिलीं/)).toBeVisible();

  await button(page, hi.order.review).click();
  await title(page, hi.review.title);
  await expect(page.getByText("2 जनवरी 1970")).toBeVisible();
  await expect(page.getByText("06:40, 5 मिनट तक का फ़र्क")).toBeVisible();
  await page.getByRole("checkbox").check();
  // Another text was not agreed to.
  await languageLink(page, hi).click();
  await title(page, en.review.title);
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await languageLink(page, en).click();
  await title(page, hi.review.title);
  await inspect(page, "hi-review");
  await context.close();
});

for (const language of LANGUAGES) {
  const t = TEXTS[language];

  test(`shows every page well (${language})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = await visitor(browser, language);
    const page = await context.newPage();
    const visit = async (name: string, address: string, heading: string) => {
      const answer = await page.goto(address);
      await title(page, heading);
      expect(answer!.headers()["x-frame-options"]).toBe("DENY");
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      await expect(page.locator("fieldset[role=presentation]")).toBeEnabled();
      await inspect(page, `${language}-${name}`);
      return answer!;
    };
    await visit("start", "/", "ArthaVeda");
    expect((await visit("missing", "/no-such-page", t.frame.missingTitle)).status()).toBe(404);
    await visit("not-offered", "/order/unknown", t.orderProblems.product_unavailable[0]);
    await visit("form", FORM, t.order.title);
    await button(page, t.order.review).click();
    await expect(page.getByRole("alert").filter({ hasText: t.missing.place })).toBeFocused();
    await inspect(page, `${language}-form-problems`);
    await visit("order", `/my-order/${refOf("english")}`, t.status.title);
    await button(page, t.cancel.open).or(button(page, t.forget.open)).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await inspect(page, `${language}-order-dialog`);
    await visit("order-waiting", `/my-order/${refOf("waiting")}`, t.status.title);
    await visit("closed", `/my-order/${"0".repeat(32)}`, t.orderProblems.order_unavailable[0]);
    await visit("signed-out", "/account", t.accountProblems.signed_out[0]);
    await visit("sign-in", "/sign-in", t.signIn.numberTitle);
    await page.getByLabel(t.signIn.phone).fill(NUMBER);
    await button(page, t.signIn.continue).click();
    await title(page, t.signIn.sendTitle);
    await inspect(page, `${language}-sign-in-message`);
    await button(page, t.signIn.cancel).click();
    await title(page, "ArthaVeda");
    // A report keeps its own language, whatever the page around it speaks.
    for (const name of ["english", "hindi"]) {
      await page.goto(`/my-order/${refOf(name)}/report`);
      const own = name === "hindi" ? "hi" : "en";
      await expect(page.locator(`main div[lang="${own}"] h1`)).toBeVisible();
      await expect(page.locator("#chapter-chart_overview svg[role=img]")).toBeVisible();
      await expect(page).toHaveTitle(`${t.titles.report} | ArthaVeda`);
      await inspect(page, `${language}-report-${name}`);
    }
    await context.close();
  });

  test(`has a page with all parts while developing, and only then (${language})`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const context = await visitor(browser, language);
    const page = await context.newPage();
    const answer = await page.goto("/design");
    if (!isDev) {
      expect(answer!.status()).toBe(404);
      await title(page, t.frame.missingTitle);
      return context.close();
    }
    await inspect(page, `${language}-design`);
    for (const colour of ["indigo", "teal", "slate"]) {
      await page.getByRole("radio", { name: colour }).check();
      const { violations } = await new AxeBuilder({ page }).withRules("color-contrast").analyze();
      expect(violations.map(({ id }) => `${id} ${colour}`)).toEqual([]);
    }
    // The chart by keyboard: every house is a button that says what it is.
    const chart = page.getByRole("group", { name: t.houses.label }).first();
    const work = chart.getByRole("button", { name: `10: ${t.houses.h10[0]}` });
    await work.focus();
    await page.keyboard.press("Enter");
    await expect(work).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(t.houses.h10[1]).first()).toBeVisible();
    await context.close();
  });
}

test("works by keyboard: skip link, menu and back", async ({ browser }) => {
  const context = await visitor(browser, "en");
  const page = await context.newPage();
  await page.goto("/");
  await expect(languageLink(page, en)).toBeEnabled();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: en.frame.skip });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  if (test.info().project.name === "mobile") {
    const menu = button(page, en.frame.menu);
    await menu.focus();
    await page.keyboard.press("Enter");
    const sheet = page.getByRole("dialog", { name: en.frame.menu });
    await expect(sheet.getByRole("link", { name: en.frame.account })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(menu).toBeFocused();
  } else {
    await expect(page.getByRole("navigation").getByRole("link")).toHaveCount(2);
  }
  // Where typed details would be lost, no link stands in the way.
  await page.goto(FORM);
  await title(page, en.order.title);
  await expect(page.locator("header a")).toHaveCount(0);
  await context.close();
});

test("says when the connection is lost, and keeps the details", async ({ browser }) => {
  const context = await visitor(browser, "hi");
  const page = await context.newPage();
  await page.goto(FORM);
  await expect(button(page, hi.order.review)).toBeEnabled();
  await page.getByLabel(hi.order.buyerName).fill("Madeup Buyer");
  await context.setOffline(true);
  await expect(page.getByText(hi.frame.offline)).toBeInViewport();
  await languageLink(page, hi).click();
  await expect(page.getByText(hi.frame.languageFailed)).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText(hi.frame.offline)).toHaveCount(0);
  await expect(page.getByLabel(hi.order.buyerName)).toHaveValue("Madeup Buyer");
  await context.close();
});

test("can be read without our fonts and without JavaScript", async ({ browser }) => {
  for (const language of LANGUAGES) {
    const context = await visitor(browser, language);
    await context.route(/\.woff2?(\?|$)/, (route) => route.abort());
    const page = await context.newPage();
    for (const address of [FORM, `/my-order/${refOf("hindi")}/report`]) {
      await page.goto(address);
      await expect(page.locator("h1")).toBeVisible();
      await page.setViewportSize({ width: 320, height: 800 });
      expect(await tooWide(page)).toEqual(FITS);
    }
    await context.close();

    const plain = await visitor(browser, language, { javaScriptEnabled: false });
    const reader = await plain.newPage();
    await reader.goto(`/my-order/${refOf("english")}/report`);
    await expect(reader.locator("h1")).toBeVisible();
    await expect(reader.locator("#chapter-chart_overview svg[role=img]")).toBeVisible();
    await reader.goto(FORM);
    const needed = reader.locator("noscript p").first();
    await expect(needed).toBeVisible();
    await expect(needed).toHaveText(TEXTS[language].frame.loadingNeedsScript);
    await plain.close();
  }
});

/** What one address loads, in bytes as sent, and how much the page jumps meanwhile. */
async function measure(context: BrowserContext, address: string, slow: boolean) {
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send("Network.enable");
  await client.send("Network.setCacheDisabled", { cacheDisabled: true });
  if (slow) {
    await client.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 300,
      downloadThroughput: 200_000,
      uploadThroughput: 90_000,
    });
  }
  const kinds = new Map<string, string>();
  const bytes = { Script: 0, Stylesheet: 0, Font: 0 };
  client.on("Network.responseReceived", (e) => kinds.set(e.requestId, e.type));
  client.on("Network.loadingFinished", (e) => {
    const kind = kinds.get(e.requestId) as keyof typeof bytes;
    if (kind in bytes) bytes[kind] += e.encodedDataLength;
  });
  await page.addInitScript(() => {
    const state = window as unknown as { jumped: number };
    state.jumped = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const { value, hadRecentInput } = entry as unknown as {
          value: number;
          hadRecentInput: boolean;
        };
        if (!hadRecentInput) state.jumped += value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(address);
  await expect(page.locator("fieldset[role=presentation]")).toBeEnabled({ timeout: 20_000 });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  const jumped = await page.evaluate(() => (window as unknown as { jumped: number }).jumped);
  await page.close();
  return { ...bytes, jumped };
}

test("loads little and does not jump on a slow phone network", async ({ browser }) => {
  test.skip(isDev, "Development mode sends its tools along.");
  test.setTimeout(120_000);
  for (const language of LANGUAGES) {
    const context = await visitor(browser, language);
    for (const address of [FORM, "/sign-in", `/my-order/${refOf("hindi")}/report`]) {
      const found = await measure(context, address, true);
      const said = `${language} ${address.replace(/[0-9a-f]{32}/, "…")} ${JSON.stringify(found)}`;
      console.log(said);
      const needsHindi = language === "hi" || address.endsWith("/report");
      expect.soft(found.Script, said).toBeLessThanOrEqual(180_000);
      expect.soft(found.Stylesheet, said).toBeLessThanOrEqual(15_000);
      expect.soft(found.Font, said).toBeLessThanOrEqual(needsHindi ? 190_000 : 80_000);
      expect.soft(found.jumped, said).toBeLessThanOrEqual(0.1);
    }
    await context.close();
  }
});

/** Plays WhatsApp, as in accounts.spec.ts. */
async function send(text: string, from: string) {
  const { whatsapp } = simulatedAccounts(process.env.ARTHAVEDA_ADMIN_SIM_SEED!);
  const body = JSON.stringify(messageCall(whatsapp, [{ from, at: Date.now(), text }]));
  const answer = await fetch(`${test.info().project.use.baseURL}/api/webhooks/whatsapp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": signBody(whatsapp.appSecret, body),
    },
    body,
  });
  expect(answer.status).toBe(200);
}

// Last, because the made-up orders then belong to an account.
for (const language of LANGUAGES) {
  const t = TEXTS[language];

  test(`shows the account well (${language})`, async ({ browser }) => {
    test.setTimeout(120_000);
    const context = await visitor(browser, language);
    const page = await context.newPage();
    await page.goto("/sign-in");
    await expect(button(page, t.signIn.continue)).toBeEnabled();
    await page.getByLabel(t.signIn.phone).fill(NUMBER);
    await button(page, t.signIn.continue).click();
    await title(page, t.signIn.sendTitle);
    const text = (await page.getByTestId("message").textContent())!;
    await send(text, "919000000006");
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(t.signIn.sendTitle);
    await inspect(page, `${language}-account-other-sender`);
    await button(page, t.signIn.startAgain).click();
    await page.getByLabel(t.signIn.phone).fill(NUMBER);
    await button(page, t.signIn.continue).click();
    await title(page, t.signIn.sendTitle);
    await send((await page.getByTestId("message").textContent())!, `91${NUMBER}`);
    await title(page, t.signIn.confirmTitle);
    await inspect(page, `${language}-account-confirm`);
    await button(page, t.signIn.continue).click();
    await title(page, t.signIn.chooseTitle);
    await inspect(page, `${language}-account-choose`);
    await button(page, t.signIn.startNew).click();
    await title(page, t.signIn.newTitle);
    await button(page, t.signIn.create).click();
    await expect(page.getByRole("checkbox")).toBeFocused();
    await inspect(page, `${language}-account-notice`);
    await page.getByRole("checkbox").check();
    await button(page, t.signIn.create).click();
    await title(page, t.signIn.codeTitle);
    // The code is shown once, so nothing in the header may take it away.
    await expect(page.locator("header").locator("a, button")).toHaveCount(0);
    await inspect(page, `${language}-account-code`);
    await page.getByRole("checkbox").check();
    await button(page, t.signIn.toAccount).click();
    await title(page, t.account.title);
    await inspect(page, `${language}-account-empty`);
    await page.goto(`/my-order/${refOf(language === "en" ? "english" : "hindi")}`);
    await button(page, t.addOrder.add).click();
    await expect(page.getByText(t.addOrder.added)).toBeVisible();
    await inspect(page, `${language}-account-order-added`);
    await page.goto("/account");
    await expect(
      page.getByRole("link", { name: fill(t.account.readLabel, { number: "" }) }),
    ).toBeVisible();
    await inspect(page, `${language}-account`);
    await button(page, t.account.changeNumber).click();
    await inspect(page, `${language}-account-change`);
    await page.goto("/account");
    await button(page, t.account.delete).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await inspect(page, `${language}-account-delete`);
    await context.close();
  });
}
