/**
 * Saved reports, read by a customer and decided by a reviewer, with the made-up orders of the state
 * file. The steps build on each other: one order is approved and one gets a new version.
 *
 * By its name it runs before admin-screens.spec.ts, which replaces the owner's authenticator app.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import {
  simulatedAuthenticatorSecret,
  simulatedEmail,
  simulatedPassword,
} from "../../packages/admin/src/simulated/accounts.ts";
import { totpCode } from "../../packages/admin/src/simulated/totp.ts";
import { reportView, type ReportView } from "../../packages/core/src/index.ts";
import { PDFiumLibrary } from "@hyzyla/pdfium";
import { squeeze } from "../../packages/pdf/src/compare.ts";
import { openReport, simulatedPersonalKeys } from "../../packages/database/src/index.ts";

const seed = process.env.ARTHAVEDA_ADMIN_SIM_SEED!;
const SHOTS = "generated/qa/frontend";

test.describe.configure({ mode: "serial" });

interface Made {
  name: string;
  ref: string;
  orderId: string;
  cookie: { name: string; value: string };
}
interface State {
  reports: Made[];
  rows: { tables: Record<string, Record<string, Record<string, unknown>>> };
}

let state: State;
let reviewer: { context: BrowserContext; page: Page; secret: string };
const offOrigin: string[] = [];
const pageErrors: string[] = [];

const made = (name: string) => state.reports.find((r) => r.name === name)!;

/** What the page should say, read from the saved report itself. */
function saved(name: string): ReportView {
  const { orderId } = made(name);
  const row = Object.values(state.rows.tables.reports!).find((r) => r.orderId === orderId)!;
  return reportView(openReport(simulatedPersonalKeys(seed), row as never));
}
const orderNumber = (name: string) =>
  String(state.rows.tables.orders![made(name).orderId]!.orderNumber);

async function visitor(browser: Browser) {
  const { baseURL, viewport, isMobile, hasTouch } = test.info().project.use;
  const context = await browser.newContext({
    baseURL: baseURL!,
    viewport: viewport!,
    isMobile: isMobile ?? false,
    hasTouch: hasTouch ?? false,
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === baseURL) return route.fallback();
    offOrigin.push(route.request().url());
    return route.abort();
  });
  context.on("page", (page) => page.on("pageerror", (e) => pageErrors.push(e.message)));
  return context;
}

/** The browser that placed this order. */
async function customer(browser: Browser, name: string) {
  const context = await visitor(browser);
  await context.addCookies([
    {
      ...made(name).cookie,
      domain: "127.0.0.1",
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  return { context, page: await context.newPage() };
}

async function fits(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(extra, page.url()).toBeLessThanOrEqual(0);
}

async function shot(page: Page, name: string) {
  await fits(page);
  await page.screenshot({
    path: `${SHOTS}/${test.info().project.name}-report-${name}.png`,
    fullPage: true,
    animations: "disabled",
  });
}

const heading = (page: Page, level: number, name: string) =>
  expect(page.getByRole("heading", { level, name, exact: true })).toBeVisible();
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/**
 * A code is accepted once, so try the neighbouring time steps the server also accepts. If the
 * half-minute turns over between two tries, all three can be used up or too old. The last try then
 * takes the code that has just become valid. The server ends a session after five wrong codes.
 */
async function enterCode(page: Page, secret: string) {
  for (const step of [0, 1, -1, 1]) {
    const field = page.getByLabel("6-digit code");
    await field.fill(totpCode(secret, Date.now() + step * 30_000));
    const answered = page.waitForResponse((r) => r.url().includes("/api/admin/"));
    await button(page, "Continue").click();
    if ((await answered).ok()) return;
    await expect(field).toHaveValue("");
  }
  throw new Error("No code was accepted");
}

async function signIn(page: Page, role: "reviewer" | "owner", next: string) {
  await page.goto(`/admin/sign-in?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(simulatedEmail(role));
  await page.getByLabel("Password", { exact: true }).fill(simulatedPassword(seed, role));
  await button(page, "Sign in").click();
  await heading(page, 1, "Enter your code");
  await enterCode(page, simulatedAuthenticatorSecret(seed, `sim-${role}`));
}

/** Presses the link by keyboard and returns the file as this browser got it. */
async function downloaded(page: Page, name: string | RegExp) {
  const link = page.getByRole("link", { name });
  await link.focus();
  await expect(link).toBeFocused();
  const box = await link.boundingBox();
  if (test.info().project.name === "mobile") expect(box!.height).toBeGreaterThanOrEqual(44);
  const [file] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
  const bytes = readFileSync(await file.path());
  const library = await PDFiumLibrary.init();
  const document = await library.loadDocument(bytes);
  const text = [...document.pages()].map((p) => p.getText()).join("");
  document.destroy();
  library.destroy();
  return { name: file.suggestedFilename(), text: squeeze(text) };
}

test.beforeAll(async ({ browser }, info) => {
  mkdirSync(SHOTS, { recursive: true });
  state = JSON.parse(
    readFileSync(resolve(`dist/e2e-admin-state-${info.project.name}.json`), "utf8"),
  );
  const context = await visitor(browser);
  reviewer = {
    context,
    page: await context.newPage(),
    secret: simulatedAuthenticatorSecret(seed, "sim-reviewer"),
  };
});

test.afterAll(async () => {
  await reviewer?.context.close();
  expect(offOrigin).toEqual([]);
  expect(pageErrors).toEqual([]);
});

for (const [name, language, source, back, download, busy] of [
  [
    ...(["english", "en", "Source:", "Back to your order", "Download PDF"] as const),
    "This PDF was downloaded many times",
  ],
  [
    ...(["hindi", "hi", "", "अपने ऑर्डर पर वापस जाएँ", "PDF डाउनलोड करें"] as const),
    "यह PDF कई बार डाउनलोड हो चुकी है",
  ],
] as const) {
  test(`a customer reads the ${name} report`, async ({ browser }) => {
    const view = saved(name);
    expect(view.language).toBe(language);
    const { context, page } = await customer(browser, name);
    await page.goto(`/my-order/${made(name).ref}`);
    await page.getByRole("link", { name: "Read your report", exact: true }).click();
    await heading(page, 1, view.title);
    await expect(page).toHaveTitle("Your report | ArthaVeda");
    for (const chapter of view.chapters) await heading(page, 2, chapter.title);
    const statement = view.chapters.flatMap((c) => c.blocks).flatMap((b) => b.statements)[0]!;
    await expect(page.getByText(statement.text, { exact: true }).first()).toBeVisible();
    await expect(
      page.getByText(`${view.labels.source}: ${statement.source}`, { exact: false }).first(),
    ).toBeVisible();
    if (source) expect(view.labels.source).toBe(source.slice(0, -1));
    await expect(page.locator(`div[lang="${language}"]`).first()).toBeVisible();
    // Where a chapter comes from is for the owner only.
    await expect(page.getByText("Behind this statement")).toHaveCount(0);
    await shot(page, name);

    // The PDF is the same report, and the page stays where it is.
    const pdf = await downloaded(page, download);
    expect(pdf.name).toBe(`ArthaVeda-Dhan-Yog-${orderNumber(name)}.pdf`);
    for (const text of [view.title, view.opening, statement.text]) {
      expect(pdf.text).toContain(squeeze(text));
    }
    await expect(page).toHaveURL(new RegExp(`/my-order/${made(name).ref}/report$`));
    // When it does not work, the page says so and the report stays readable.
    await page.goto(`/my-order/${made(name).ref}/report?pdf=busy`);
    await expect(page.getByRole("alert").filter({ hasText: busy })).toBeVisible();
    await heading(page, 1, view.title);
    await shot(page, `${name}-pdf-busy`);
    await page.getByRole("link", { name: back, exact: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`/my-order/${made(name).ref}$`));
    await shot(page, `${name}-order`);
    await context.close();
  });
}

test("a browser without the order's cookie learns nothing", async ({ browser }) => {
  const context = await visitor(browser);
  const page = await context.newPage();
  const seen: string[] = [];
  for (const ref of [made("english").ref, "0".repeat(made("english").ref.length)]) {
    await page.goto(`/my-order/${ref}/report`);
    await heading(page, 1, "This order can't be opened here");
    seen.push(await page.getByRole("main").innerText());
    // A link to the file itself leads to the same page, and a program gets a refusal.
    await page.goto(`/api/orders/${ref}/pdf`);
    await expect(page).toHaveURL(new RegExp(`/my-order/${ref}/report`));
    await heading(page, 1, "This order can't be opened here");
    const answer = await context.request.get(`/api/orders/${ref}/pdf`);
    expect(answer.status()).toBe(404);
  }
  expect(seen[0]).toBe(seen[1]);
  await context.close();
});

test("an order that waits has no report to read", async ({ browser }) => {
  const { context, page } = await customer(browser, "waiting");
  await page.goto(`/my-order/${made("waiting").ref}`);
  await heading(page, 1, "Your order");
  await expect(page.getByRole("link", { name: "Read your report" })).toHaveCount(0);
  await page.goto(`/my-order/${made("waiting").ref}/report`);
  await heading(page, 1, "There is no report to read yet");
  await expect(page.getByText(saved("waiting").title)).toHaveCount(0);
  await shot(page, "not-yet");
  await context.close();
});

/** The list shows cards on a phone and a table on a computer. */
const orderLink = (page: Page, name: string) =>
  page.getByRole("link", { name: orderNumber(name), exact: true }).locator("visible=true");

test("the reviewer sees both waiting orders and reads one", async () => {
  const { page } = reviewer;
  await signIn(page, "reviewer", "/admin/reports");
  // The site opens the page by itself. Opening it here as well would cut one of the two off.
  await heading(page, 1, "Reports");
  await expect(orderLink(page, "waiting")).toBeVisible();
  await expect(orderLink(page, "withdrawn")).toBeVisible();
  await expect(orderLink(page, "english")).toBeVisible();
  await shot(page, "admin-list");

  await orderLink(page, "waiting").click();
  await heading(page, 1, `Report for order ${orderNumber("waiting")}`);
  await heading(page, 2, saved("waiting").title);
  await expect(page.getByText("Why a person should look")).toBeVisible();
  await page.getByText("Behind this statement").first().click();
  await expect(page.getByText("Near a border").first()).toBeVisible();
  await expect(page.getByText(/^₹\d+\.\d{2}$/)).toBeVisible();
  // Birth details never reach this page.
  expect(await page.content()).not.toContain("Madeup Meena");
  await shot(page, "admin-waiting");
});

test("a dialog is opened, used and closed by keyboard", async () => {
  const { page } = reviewer;
  for (const [opener, title] of [
    ["Approve report", "Approve this report? The customer can then get it."],
    [
      "New version with today's texts",
      "Make a new version with today's texts? It waits here until you approve it. No new costs.",
    ],
    ["Do not send", /^Keep this report back\? The order closes on .+ if nothing else happens\.$/],
  ] as const) {
    await button(page, opener).focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: title });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(":focus")).toHaveCount(1);
    await fits(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(button(page, opener)).toBeFocused();
  }
  const box = await button(page, "Approve report").boundingBox();
  if (test.info().project.name === "mobile") expect(box!.height).toBeGreaterThanOrEqual(48);
});

test("the reviewer approves it", async () => {
  const { page, secret } = reviewer;
  await button(page, "Approve report").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Note (optional)")).toBeVisible();
  await page.screenshot({
    path: `${SHOTS}/${test.info().project.name}-report-admin-dialog.png`,
    animations: "disabled",
  });
  // The code of the sign-in still counts. Later a new one is asked for here.
  const code = dialog.getByLabel("6-digit code");
  if (await code.isVisible()) await code.fill(totpCode(secret, Date.now() + 30_000));
  await dialog.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("Report approved", { exact: true })).toBeVisible();
  await expect(page.getByText("1. Approved, not yet delivered")).toBeVisible();
  await expect(page.getByText(/^Approved, version 1 by /)).toBeVisible();
  await expect(button(page, "Approve report")).toHaveCount(0);
  await shot(page, "admin-approved");
});

test("the reviewer opens the PDF of a delivered report and has it made again", async () => {
  const { page, secret } = reviewer;
  await page.goto(`/admin/reports/${made("english").orderId}`);
  await heading(page, 1, `Report for order ${orderNumber("english")}`);
  const pdf = await downloaded(page, "Open the PDF");
  expect(pdf.name).toBe(`ArthaVeda-Report-${orderNumber("english")}-V1.pdf`);
  expect(pdf.text).toContain(squeeze(saved("english").title));
  await shot(page, "admin-pdf");

  await button(page, "Make the PDF again").click();
  const dialog = page.getByRole("dialog", { name: /^Make the PDF again\?/ });
  await expect(dialog).toBeVisible();
  await fits(page);
  const code = dialog.getByLabel("6-digit code");
  if (await code.isVisible()) await code.fill(totpCode(secret, Date.now() + 30_000));
  await dialog.getByRole("button", { name: "Make the PDF", exact: true }).click();
  await expect(page.getByText("The PDF is being made")).toBeVisible();
  await expect(page.getByText("Being made", { exact: true })).toBeVisible();
  await expect(button(page, "Make the PDF again")).toHaveCount(0);
  await shot(page, "admin-pdf-again");

  await page.goto(`/admin/reports/${made("english").orderId}?pdf=later`);
  await expect(page.getByText("The PDF could not be opened")).toBeVisible();
});

test("a report with a withdrawn text gets a new version, not an approval", async () => {
  const { page, secret } = reviewer;
  await page.goto(`/admin/reports/${made("withdrawn").orderId}`);
  await heading(page, 1, `Report for order ${orderNumber("withdrawn")}`);
  await expect(page.getByText("Nobody can approve this report")).toBeVisible();
  await expect(button(page, "Approve report")).toHaveCount(0);
  await shot(page, "admin-blocked");
  await button(page, "New version with today's texts").click();
  const dialog = page.getByRole("dialog");
  const code = dialog.getByLabel("6-digit code");
  if (await code.isVisible()) await code.fill(totpCode(secret, Date.now() + 30_000));
  await dialog.getByRole("button", { name: "Make new version", exact: true }).click();
  await expect(page.getByText("A new version is being made.")).toBeVisible();
  await expect(button(page, "Approve report")).toHaveCount(0);
  await shot(page, "admin-remade");
});

test("every opening and decision stands in the activity", async ({ browser }) => {
  const context = await visitor(browser);
  const page = await context.newPage();
  await signIn(page, "owner", "/admin/activity?group=reports");
  await heading(page, 1, "Activity");
  for (const text of [
    "Report opened",
    "Report approved",
    "New report version made",
    "PDF opened",
    "PDF made again",
  ]) {
    await expect(page.getByText(`${text}, version`).locator("visible=true").first()).toBeVisible();
  }
  await fits(page);
  await context.close();
});
