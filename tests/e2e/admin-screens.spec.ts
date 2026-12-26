/**
 * The admin screens on the built app, with made-up accounts.
 *
 * The server keeps its attempt limits for the whole run, so each account signs in once per
 * project and the browser keeps its cookies between the steps.
 */
import { mkdirSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  simulatedAuthenticatorSecret,
  simulatedEmail,
  simulatedPassword,
} from "../../packages/admin/src/simulated/accounts.ts";
import { totpCode } from "../../packages/admin/src/simulated/totp.ts";

const seed = process.env.ARTHAVEDA_ADMIN_SIM_SEED!;
const SHOTS = "generated/qa/frontend";

test.describe.configure({ mode: "serial" });

interface Person {
  context: BrowserContext;
  page: Page;
  secret: string;
}

let owner: Person;
let content: Person;
/** Everything that must never appear in an address, storage or a browser asset. */
const secrets: string[] = [];
const offOrigin: string[] = [];
const pageErrors: string[] = [];
const scripts: string[] = [];

async function person(
  browser: import("@playwright/test").Browser,
  name: string,
  baseURL: string,
  use: Record<string, unknown>,
): Promise<Person> {
  const context = await browser.newContext({ ...use, baseURL, serviceWorkers: "block" });
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === baseURL) return route.fallback();
    offOrigin.push(route.request().url());
    return route.abort();
  });
  context.on("page", watch);
  const page = await context.newPage();
  const secret = simulatedAuthenticatorSecret(seed, `sim-${name}`);
  secrets.push(secret, simulatedPassword(seed, name));
  return { context, page, secret };
}

function watch(page: Page) {
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => {
    if (!response.url().endsWith(".js")) return;
    void response.text().then(
      (text) => scripts.push(text),
      () => undefined,
    );
  });
}

/**
 * A code is accepted once, so try the neighbouring time steps the server also accepts. If the
 * half-minute turns over between two tries, all three can be used up or too old. The last try then
 * takes the code that has just become valid. The server ends a session after five wrong codes.
 */
async function enterCode(page: Page, secret: string, label: string | RegExp, button: string) {
  for (const step of [0, 1, -1, 1]) {
    const field = page.getByLabel(label);
    await field.fill(totpCode(secret, Date.now() + step * 30_000));
    const answered = page.waitForResponse((r) => r.url().includes("/api/admin/"));
    await page.getByRole("button", { name: button, exact: true }).click();
    if ((await answered).ok()) return;
    // The screen empties the field after a refusal. A code typed before that would be lost.
    await expect(field).toHaveValue("");
  }
  throw new Error("No code was accepted");
}

async function passwordStep(page: Page, name: string) {
  await page.getByLabel("Email").fill(simulatedEmail(name));
  await page.getByLabel("Password", { exact: true }).fill(simulatedPassword(seed, name));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

const title = (page: Page, name: string | RegExp) =>
  expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

async function noSidewaysScroll(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(extra, page.url()).toBeLessThanOrEqual(0);
}

async function shot(page: Page, project: string, name: string) {
  await noSidewaysScroll(page);
  await page.screenshot({
    path: `${SHOTS}/${project}-${name}.png`,
    fullPage: true,
    animations: "disabled",
  });
}

/** Opens a page from the menu on a phone, or the side links on a computer. */
async function go(page: Page, link: string) {
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("link", { name: link, exact: true }).locator("visible=true").click();
  await title(page, link);
}

test.beforeAll(async ({ browser }, info) => {
  mkdirSync(SHOTS, { recursive: true });
  const { baseURL, viewport, isMobile, hasTouch } = info.project.use;
  const use = { viewport, isMobile, hasTouch };
  owner = await person(browser, "owner", baseURL!, use);
  content = await person(browser, "content", baseURL!, use);
});

test.afterAll(async () => {
  await owner?.context.close();
  await content?.context.close();
});

test("a guest is sent to sign in, and a refusal says nothing about the account", async ({}, info) => {
  const { page } = owner;
  await page.goto("/admin/members");
  await expect(page).toHaveURL(/\/admin\/sign-in\?next=%2Fadmin%2Fmembers$/);
  await title(page, "Sign in");
  // Until the page is ready its fields take no text, because that text would be wiped.
  const html = await (await page.request.get("/admin/sign-in")).text();
  expect(html.match(/<input[^>]*\breadonly\b/gi)).toHaveLength(2);
  await expect(page.getByText("Simulated sign-in. Made-up accounts only.")).toBeVisible();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Enter your email.")).toBeVisible();
  await page.getByLabel("Email").fill("nobody@invalid.test");
  await page.getByLabel("Password", { exact: true }).fill("not-a-real-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "not correct" })).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue("nobody@invalid.test");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
  await shot(page, info.project.name, "sign-in-refused");
});

test("the content role signs in after a wrong code and sees only its pages", async ({}, info) => {
  const { page, secret } = content;
  await page.goto("/admin/sign-in");
  await passwordStep(page, "content");
  await title(page, "Enter your code");
  await page.getByLabel("6-digit code").fill("12");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Enter all 6 digits.")).toBeVisible();
  const wrong = [0, 1, -1].map((s) => totpCode(secret, Date.now() + s * 30_000));
  await page.getByLabel("6-digit code").fill(wrong.includes("000000") ? "111111" : "000000");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("That code is not correct.", { exact: false })).toBeVisible();
  await expect(page.getByLabel("6-digit code")).toBeFocused();
  await shot(page, info.project.name, "wrong-code");
  await enterCode(page, secret, "6-digit code", "Continue");
  await title(page, "Overview");
  await shot(page, info.project.name, "overview-content");

  const menu = page.getByRole("button", { name: "Menu", exact: true });
  if (await menu.isVisible()) await menu.click();
  const links = page.getByRole("navigation", { name: "Admin" }).locator("visible=true");
  await expect(links.getByRole("link", { name: "Settings" })).toBeVisible();
  await expect(links.getByRole("link", { name: "Members" })).toHaveCount(0);
  await expect(links.getByRole("link", { name: "Activity" })).toHaveCount(0);
  if (await menu.isVisible()) await page.getByRole("button", { name: "Close menu" }).click();

  await page.goto("/admin/members");
  await title(page, "You don't have access to this page");
  await shot(page, info.project.name, "denied");
  await page.goto("/admin/flags");
  await title(page, "Feature controls");
  await expect(page.getByText("You can look at this page.", { exact: false })).toBeVisible();
  await expect(page.getByRole("switch")).toHaveCount(0);
  await expect(page.getByText("Off, fixed", { exact: true })).toBeVisible();
});

const notice = (project: string) => `Made-up notice for the ${project} run`;

test("a draft is validated, survives an interrupted request and goes to review", async ({}, info) => {
  const { page } = content;
  await page.goto("/admin/settings");
  await title(page, "Settings");
  await expect(page.getByRole("link", { name: "Website notice" })).toBeVisible();
  await shot(page, info.project.name, "settings");
  await page.getByRole("link", { name: "Website notice" }).click();
  await title(page, "Website notice");
  const field = page.getByLabel("Website notice");
  await field.fill("<b>bold</b>");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Use plain text only. Remove < > ` and code.")).toBeVisible();
  await expect(field).toBeFocused();
  await shot(page, info.project.name, "validation");

  await field.fill(notice(info.project.name));
  await expect(page.getByText("Not saved")).toBeVisible();
  // Leaving with unsaved work asks first.
  await page.getByRole("link", { name: "Back to settings" }).click();
  await expect(page.getByRole("dialog", { name: "Leave without saving?" })).toBeVisible();
  await page.getByRole("button", { name: "Stay here" }).click();
  await expect(field).toHaveValue(notice(info.project.name));

  // The server saves it, but the answer never arrives.
  const sent: string[] = [];
  await page.route("**/api/admin/settings/drafts", async (route) => {
    sent.push(route.request().postDataJSON().idempotencyKey);
    if (sent.length > 1) return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("We don't know if this worked")).toBeVisible();
  await expect(field).toBeDisabled();
  await expect(field).toHaveValue(notice(info.project.name));
  await shot(page, info.project.name, "unknown-result");
  await page.getByRole("button", { name: "Check result" }).click();
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await page.unroute("**/api/admin/settings/drafts");
  expect(sent).toHaveLength(2);
  expect(sent[1]).toBe(sent[0]);

  await page.getByRole("button", { name: "Send for review" }).click();
  await expect(page.getByText("This version is waiting to be published")).toBeVisible();
  await shot(page, info.project.name, "in-review");
});

test("the owner signs in, publishes the change and goes back", async ({}, info) => {
  const { page, secret } = owner;
  const project = info.project.name;
  await page.goto("/admin/releases");
  await passwordStep(page, "owner");
  await title(page, "Enter your code");
  await enterCode(page, secret, "6-digit code", "Continue");
  await title(page, "Releases");
  await page.getByRole("checkbox", { name: /Website notice/ }).check();
  await shot(page, project, "releases-waiting");
  await page.getByRole("button", { name: "Check 1 change" }).click();
  await title(page, /^Check release \d+$/);
  await expect(page.getByText(notice(project))).toBeVisible();
  await shot(page, project, "check-release");
  await page.getByRole("button", { name: /^Publish release \d+$/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Publish 1 change?");
  await shot(page, project, "publish-dialog");
  await dialog.getByRole("button", { name: /^Publish release \d+$/ }).click();
  await expect(page.getByText(/^Release \d+ published$/).first()).toBeVisible();
  await expect(page.getByText("Published, live now")).toBeVisible();
  await shot(page, project, "history");

  await page
    .getByRole("button", { name: /^Go back to release \d+$/ })
    .first()
    .click();
  await title(page, /^Check release \d+$/);
  await expect(page.getByText("Switches still apply")).toBeVisible();
  await shot(page, project, "go-back");
  await page.getByRole("button", { name: /^Go back to release \d+$/ }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Go back to release \d+$/ })
    .click();
  await expect(page.getByText(/^Went back to release \d+$/).first()).toBeVisible();
});

test("two tabs editing one draft: the second keeps its text", async ({}, info) => {
  const { page, context } = owner;
  const address = "/admin/settings/limits.familyProfiles";
  await page.goto(address);
  await page.getByLabel("Family profiles per customer").fill("4");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();

  const other = await context.newPage();
  await other.goto(address);
  await other.getByLabel("Family profiles per customer").fill("5");
  await other.getByRole("button", { name: "Save draft" }).click();
  await expect(other.getByText("Draft saved", { exact: true })).toBeVisible();
  await other.close();

  await page.getByLabel("Family profiles per customer").fill("6");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Someone else changed this")).toBeVisible();
  await expect(page.getByLabel("Family profiles per customer")).toHaveValue("6");
  await shot(page, info.project.name, "conflict");
  await page.getByRole("button", { name: "Save mine" }).click();
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Family profiles per customer")).toHaveValue("6");
});

test("a session that ends while editing keeps the text and saves once", async ({}, info) => {
  const { page, context, secret } = owner;
  await page.goto("/admin/settings/limits.familyProfiles");
  await page.getByLabel("Family profiles per customer").fill("7");
  await context.clearCookies({ name: "av_admin_sim" });
  await page.getByRole("button", { name: "Save draft" }).click();
  const dialog = page.getByRole("dialog", { name: "Sign in to save your work" });
  await expect(dialog).toBeVisible();
  await shot(page, info.project.name, "session-ended");

  const opened = context.waitForEvent("page");
  await dialog.getByRole("button", { name: "Sign in in a new tab" }).click();
  const tab = await opened;
  await passwordStep(tab, "owner");
  await title(tab, "Enter your code");
  // The code of this time step is used up, so wait for one the server has not seen.
  await enterCode(tab, secret, "6-digit code", "Continue");
  await title(tab, "Overview");
  await tab.close();

  await dialog.getByRole("button", { name: "I'm signed in, save now" }).click();
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Family profiles per customer")).toHaveValue("7");
});

test("every dashboard page fits the screen", async ({}, info) => {
  const { page } = owner;
  const project = info.project.name;
  await page.goto("/admin");
  await title(page, "Overview");
  await expect(page.getByRole("heading", { name: "Settings on the website" })).toBeVisible();
  await shot(page, project, "overview-owner");
  for (const [link, ready] of [
    ["Feature controls", "Taking orders"],
    ["Languages", "Fallback:"],
    ["Providers", "Key name"],
    ["Members", "Authenticator app:"],
    ["Activity", "Signed in with a code"],
    ["My account", "Your role"],
    ["Releases", "Choose what to publish"],
  ] as const) {
    await go(page, link);
    await expect(page.getByText(ready, { exact: false }).first()).toBeVisible();
    await shot(page, project, link.toLowerCase().replace(" ", "-"));
  }
  for (const key of [
    "report.chapters",
    "report.rules",
    "delivery.policy",
    "language.policy",
    "commerce.currencies",
    "spend.policy",
  ]) {
    await page.goto(`/admin/settings/${key}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await shot(page, project, key);
  }
  await page.goto("/admin/settings/report.rules");
  await page.getByRole("button", { name: "Add rule" }).click();
  await page.getByRole("button", { name: "Add rule" }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("4 things need fixing")).toBeVisible();
  await shot(page, project, "error-summary");
  await page.goto("/admin/nothing-here");
  await title(page, "This page doesn't exist");

  // The narrowest screen in the design.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 700 });
  for (const address of ["", "/members", "/releases?view=history", "/activity", "/providers"]) {
    await page.goto(`/admin${address}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await noSidewaysScroll(page);
  }
  await page.setViewportSize(size);
});

test("a switch turns off at once and on again after confirming", async ({}, info) => {
  const { page } = owner;
  await page.goto("/admin/flags");
  const control = page.getByRole("switch", { name: "Email delivery" });
  const before = await control.getAttribute("aria-checked");
  for (const expected of before === "true" ? ["false", "true"] : ["true", "false"]) {
    await control.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Email delivery?");
    await dialog.getByRole("button", { name: /^Turn (on|off)$/ }).click();
    await expect(dialog).toBeHidden();
    await expect(control).toHaveAttribute("aria-checked", expected);
  }
  await shot(page, info.project.name, "flags-changed");
});

test("AI writing is fixed off, and an AI provider takes no model name", async ({}, info) => {
  const { page } = owner;
  const project = info.project.name;
  await page.goto("/admin/flags");
  const row = page.getByRole("listitem").filter({ hasText: "AI writing" });
  const words = row.getByText(
    "Not used. Reports are made from approved texts only, and no customer details go to an AI provider.",
  );
  const label = row.getByText("Off, fixed", { exact: true });
  await expect(words).toBeVisible();
  await expect(row.getByRole("switch")).toHaveCount(0);
  // Below the text on a phone, on the right like the switches on a computer.
  const [text, fixed] = [(await words.boundingBox())!, (await label.boundingBox())!];
  if (project === "mobile") expect(fixed.y).toBeGreaterThanOrEqual(text.y + text.height);
  else expect(fixed.x).toBeGreaterThan(text.x + text.width);
  await shot(page, project, "flags-ai-fixed");

  await page.goto("/admin/providers");
  for (const [name, secretName] of [
    ["Gemini", "GEMINI_API_KEY"],
    ["Groq", "GROQ_API_KEY"],
  ] as const) {
    const provider = page.getByRole("listitem").filter({ hasText: name });
    await expect(
      provider.getByText(
        "Not used for orders. Used by hand to compare general texts, on the free plan.",
      ),
    ).toBeVisible();
    await expect(provider).toContainText(`Key name ${secretName}. The value is never shown here.`);
  }
  await expect(page.getByText("Used by hand", { exact: false })).toHaveCount(2);
  await shot(page, project, "providers-ai");
  await page.getByRole("button", { name: "Edit limits, Gemini" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Repeat attempts")).toBeVisible();
  await expect(dialog.getByLabel("Model name")).toHaveCount(0);
  await expect(dialog).toContainText("Spending limit: ₹0");
  await shot(page, project, "providers-ai-limits");
  await dialog.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText("Gemini limits saved")).toBeVisible();
});

async function setUp(page: Page, project: string, label: string): Promise<string> {
  await title(page, "Set up your authenticator app");
  await page.getByRole("button", { name: "Show my setup key" }).click();
  const link = page.getByRole("link", { name: "Open in authenticator app" });
  await expect(link).toBeVisible();
  const secret = new URL((await link.getAttribute("href"))!).searchParams.get("secret")!;
  secrets.push(secret);
  await shot(page, project, `${label}-key`);
  await enterCode(page, secret, "6-digit code from the app", "Continue");
  await title(page, "Now enter the next code");
  expect(await page.content()).not.toContain(secret);
  await enterCode(page, secret, "New 6-digit code", "Finish setup");
  await title(page, "Save your recovery codes");
  await expect(page.getByRole("listitem").first()).toBeVisible();
  await shot(page, project, `${label}-recovery-codes`);
  await page.getByRole("button", { name: "Continue to overview" }).click();
  await expect(page.getByText("Tick the box once you have saved the codes.")).toBeVisible();
  secrets.push(...(await page.getByRole("listitem").allInnerTexts()));
  await page.getByRole("checkbox", { name: "I have saved these codes somewhere safe" }).check();
  await page.getByRole("button", { name: "Continue to overview" }).click();
  await title(page, "Overview");
  return secret;
}

test("replacing the authenticator runs the whole setup again", async ({}, info) => {
  const { page } = owner;
  await page.goto("/admin/account");
  await page.getByRole("button", { name: "Replace authenticator app" }).click();
  const dialog = page.getByRole("dialog");
  const code = dialog.getByLabel("6-digit code from your authenticator app");
  if (await code.isVisible()) {
    await code.fill(totpCode(owner.secret, Date.now() + 30_000));
  }
  await dialog.getByRole("button", { name: "Remove and set up again" }).click();
  await expect(page.getByText("Authenticator app removed")).toBeVisible();
  await passwordStep(page, "owner");
  owner.secret = await setUp(page, info.project.name, "replace");
});

test("first sign-in sets up an authenticator app", async ({}, info) => {
  const { page } = content;
  await content.context.clearCookies();
  await page.goto("/admin/sign-in");
  secrets.push(simulatedPassword(seed, "new-owner"));
  await passwordStep(page, "new-owner");
  await setUp(page, info.project.name, "first");
});

test("the owner reads, approves, publishes and withdraws report texts", async ({}, info) => {
  test.setTimeout(180_000);
  const { page, secret } = owner;
  const project = info.project.name;
  const codeLabel = "6-digit code from your authenticator app";
  /** The code is asked for only when the last one is too old. */
  const confirm = async (button: string) => {
    const dialog = page.getByRole("dialog");
    if (await dialog.getByLabel(codeLabel).isVisible()) {
      await enterCode(page, secret, codeLabel, button);
    } else {
      await dialog.getByRole("button", { name: button, exact: true }).click();
    }
  };
  await go(page, "Content");
  await expect(
    page.getByRole("link", { name: /^Wealth combinations 14 of 14 to read$/ }),
  ).toBeVisible();
  await shot(page, project, "content");
  await page.getByRole("link", { name: "Start reading" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Wealth combinations" })).toBeVisible();
  await expect(page.getByText("No astrologer or translator has read these texts.")).toBeVisible();
  const hindi = page.locator('[lang="hi"]').first();
  await expect(hindi).toContainText("शास्त्रीय ग्रंथ");
  // Folded on a phone, open on a computer.
  const details = page.locator("article details").first();
  expect(await details.evaluate((d: HTMLDetailsElement) => d.open)).toBe(project === "desktop");
  await shot(page, project, "content-chapter");

  await page.getByRole("button", { name: "Send back 1 of 14" }).click();
  await page.getByRole("radio", { name: "The Hindi text" }).check();
  await page.getByLabel("Your note").fill("Please use shorter made-up sentences.");
  await page.getByRole("button", { name: "Send back", exact: true }).click();
  await expect(page.getByText("Your note: Please use shorter")).toBeVisible();

  // One is taken out, the other twelve are approved together.
  await page.getByRole("checkbox", { name: "Approve with the others" }).first().uncheck();
  await page.getByRole("button", { name: "Approve 12 of 13" }).click();
  await shot(page, project, "content-approve");
  await confirm("Approve 12");
  await expect(page.getByText("12 approved. 9 chapters left.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve 0 of 1" })).toBeDisabled();
  await page.getByRole("checkbox", { name: "Approve with the others" }).check();
  await page.getByRole("button", { name: "Approve all 1 in this chapter" }).click();
  await confirm("Approve 1");

  // It goes on to the next chapter by itself. A long chapter takes more than one approval.
  const chapters = [
    "Strengths and points for care",
    "Keeping money",
    "Work and income",
    "Home and vehicles",
    "Planetary periods",
    "The next five years",
    "Traditional practices",
    "Titles and texts around the statements",
  ];
  let approved = 0;
  let rounds = 0;
  for (const name of chapters) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
    for (let isLast = false; !isLast; rounds += 1) {
      const button = page.getByRole("button", { name: /^Approve (?:all|the first) \d+/ });
      const label = (await button.textContent())!;
      const count = Number(/\d+/.exec(label)![0]);
      isLast = label.startsWith("Approve all");
      await button.click();
      await confirm(`Approve ${count}`);
      approved += count;
      if (!isLast) {
        const left = Number(/of (\d+)/.exec(label)![1]) - count;
        await expect(
          page.getByRole("paragraph").filter({ hasText: new RegExp(`^${left} of \\d+ to read$`) }),
        ).toBeVisible();
      }
    }
  }
  // All 238 but the 13 above and the one that was sent back.
  expect(approved).toBe(224);
  expect(rounds).toBeGreaterThan(chapters.length);
  await expect(page.getByText("Everything is read.")).toBeVisible();

  await page.getByRole("link", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Check the next release" }).click();
  await expect(page.getByText("166 rules and", { exact: false })).toBeVisible();
  await shot(page, project, "content-release");
  await page.getByRole("button", { name: "Publish release 1" }).click();
  await expect(
    page.getByRole("dialog").getByText("Real customers cannot get it yet."),
  ).toBeVisible();
  await confirm("Publish release 1");
  await expect(page.getByRole("heading", { name: "Release 1 is in use" })).toBeVisible();

  await page.goto("/admin/content?chapter=strengths_weaknesses");
  if (project === "mobile") await page.getByText("Details", { exact: true }).first().click();
  await page.getByRole("button", { name: /^Withdraw Rule 1, 1 of \d+$/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("This cannot be undone.", { exact: false })).toBeVisible();
  await dialog.getByLabel("Why?").selectOption("unclear");
  await shot(page, project, "content-withdraw");
  await confirm("Withdraw");
  await expect(page.getByText("Withdrawn", { exact: true }).first()).toBeVisible();

  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 700 });
  await noSidewaysScroll(page);
  await page.goto("/admin/content?chapter=around");
  await expect(page.getByRole("heading", { level: 2 })).toBeVisible();
  await noSidewaysScroll(page);
  await page.setViewportSize(size);

  // An editor may read, but has nothing to press.
  await go(content.page, "Content");
  await content.page.getByRole("link", { name: /^Planetary periods/ }).click();
  await expect(content.page.getByRole("heading", { level: 2 })).toBeVisible();
  await expect(
    content.page.getByRole("button", { name: /Approve|Send back|Withdraw/ }),
  ).toHaveCount(0);
});

test("sign-out leaves nothing behind", async ({}, info) => {
  const { page } = owner;
  await page.goto("/admin/members");
  await title(page, "Members");
  const stored = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href]),
  );
  expect(stored).toBe(JSON.stringify([{}, {}, "", page.url()]));
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("button", { name: "Sign out", exact: true }).locator("visible=true").click();
  await expect(page.getByText("You are signed out")).toBeVisible();
  await shot(page, info.project.name, "signed-out");
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/sign-in/);
  await expect(page.getByText("Made-up owner", { exact: false })).toHaveCount(0);

  await page.goto("/");
  expect(await page.content()).not.toContain("/admin");

  const assets = scripts.join("\n");
  expect(assets.length).toBeGreaterThan(1000);
  for (const secret of [...secrets, seed, "arthaveda-simulated-identity", "@example.test"]) {
    expect(assets.includes(secret)).toBe(false);
  }
  expect(offOrigin).toEqual([]);
  expect(pageErrors).toEqual([]);
});
