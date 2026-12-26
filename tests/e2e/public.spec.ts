/**
 * The public website in a real browser: every page in both languages, on narrow and wide screens,
 * without scripts, by keyboard, and how much is loaded. It changes nothing on the server.
 */
import { mkdirSync } from "node:fs";
import { expect, test, type Browser } from "@playwright/test";
import { en } from "../../apps/web/src/text/en.ts";
import { hi } from "../../apps/web/src/text/hi.ts";
import { FITS, SHOTS, inspect, measure, tooWide } from "./look.ts";

const TEXTS = { en, hi };
const LANGUAGES = ["en", "hi"] as const;
type Language = (typeof LANGUAGES)[number];
const PAGES = [
  "",
  "/reports",
  "/reports/dhan-yog",
  "/reports/dhan-yog/sample",
  "/questions",
  "/contact",
  "/delivery",
  "/how-reports-are-made",
  "/privacy",
  "/consent",
  "/refunds",
  "/terms",
] as const;
const at = (language: Language, page: string) => (language === "hi" ? `/hi${page}` : page || "/");
const COLOURS = ["plum", "indigo", "teal", "slate"];

const offOrigin: string[] = [];
const pageErrors: string[] = [];
test.beforeAll(() => void mkdirSync(SHOTS, { recursive: true }));
test.afterAll(() => {
  expect(offOrigin).toEqual([]);
  expect(pageErrors).toEqual([]);
});

async function visitor(browser: Browser, more = {}) {
  const { baseURL, viewport, isMobile, hasTouch } = test.info().project.use;
  const context = await browser.newContext({
    baseURL: baseURL!,
    viewport: viewport!,
    isMobile: isMobile ?? false,
    hasTouch: hasTouch ?? false,
    serviceWorkers: "block",
    reducedMotion: "reduce",
    ...more,
  });
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === baseURL) return route.fallback();
    offOrigin.push(route.request().url());
    return route.abort();
  });
  context.on("page", (page) => page.on("pageerror", (e) => pageErrors.push(e.message)));
  return context;
}

for (const language of LANGUAGES) {
  const t = TEXTS[language];
  const other = language === "hi" ? "en" : "hi";

  for (const path of PAGES) {
    test(`shows ${at(language, path)} well`, async ({ browser }) => {
      const context = await visitor(browser);
      const page = await context.newPage();
      const answer = await page.goto(at(language, path));
      expect(answer!.status()).toBe(200);
      expect(await context.cookies()).toEqual([]);
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.getByText(t.site.test, { exact: true })).toBeVisible();
      expect(await page.title()).toContain(path ? " | ArthaVeda" : "ArthaVeda");
      await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /noindex/);
      const { origin } = new URL(page.url());
      const canonical = page.locator("link[rel=canonical]");
      expect(new URL((await canonical.getAttribute("href"))!).href).toBe(
        `${origin}${at(language, path)}`,
      );
      await expect(page.locator("link[rel=alternate][hreflang]")).toHaveCount(3);
      await inspect(page, `public-${language}${path.replaceAll("/", "-") || "-home"}`);

      await page.getByRole("link", { name: t.frame.otherLanguage, exact: true }).click();
      await expect(page).toHaveURL(at(other, path));
      await expect(page.locator("html")).toHaveAttribute("lang", other);
      await page.getByRole("link", { name: TEXTS[other].frame.otherLanguage, exact: true }).click();
      await expect(page).toHaveURL(at(language, path));
      await context.close();
    });
  }

  test(`works without scripts and without our fonts (${language})`, async ({ browser }) => {
    const context = await visitor(browser, { javaScriptEnabled: false });
    await context.route(/\.woff2?(\?|$)/, (route) => route.abort());
    const page = await context.newPage();
    await page.goto(at(language, ""));
    if (test.info().project.name === "mobile") {
      await page.locator("header summary").click();
    }
    await page
      .getByRole("navigation", { name: t.frame.navigation })
      .getByRole("link", { name: t.pages.questions })
      .click();
    await expect(page).toHaveURL(at(language, "/questions"));
    await page.locator("main summary").first().click();
    await expect(page.locator("main details[open] p").first()).toBeVisible();
    for (const path of ["/reports/dhan-yog", "/reports/dhan-yog/sample", "/contact"]) {
      await page.goto(at(language, path));
      await expect(page.locator("h1")).toBeVisible();
    }
    await context.close();
  });

  test(`says that a page does not exist (${language})`, async ({ browser }) => {
    const context = await visitor(browser);
    const page = await context.newPage();
    for (const path of ["/nothing-here", "/reports/other", "/reports/syn-dhan-yog"]) {
      expect((await page.goto(at(language, path)))!.status()).toBe(404);
      await expect(page.locator("h1")).toHaveText(t.frame.missingTitle);
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      await expect(page.locator("meta[name=robots]").first()).toHaveAttribute("content", /noindex/);
    }
    await inspect(page, `public-${language}-missing`);
    await page.getByRole("link", { name: t.frame.toHome }).click();
    await expect(page).toHaveURL(at(language, ""));
    await context.close();
  });

  test(`takes the language along to the sign-in (${language})`, async ({ browser }) => {
    const context = await visitor(browser);
    const page = await context.newPage();
    await page.goto(at(language, ""));
    if (test.info().project.name === "mobile") await page.locator("header summary").click();
    await page
      .getByRole("navigation", { name: t.frame.navigation })
      .getByRole("link", { name: t.frame.account })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: t.accountProblems.signed_out[0] }),
    ).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await context.close();
  });
}

test("every colour can be read on every kind of page", async ({ browser }) => {
  const context = await visitor(browser);
  const page = await context.newPage();
  for (const path of ["", "/reports/dhan-yog", "/contact"]) {
    await page.goto(at("en", path));
    for (const colour of COLOURS) {
      await page.evaluate((name) => (document.documentElement.dataset.main = name), colour);
      await inspect(page, `public-${colour}${path.replaceAll("/", "-") || "-home"}`);
    }
  }
  await context.close();
});

test("the start page works by keyboard", async ({ browser }) => {
  const context = await visitor(browser);
  const page = await context.newPage();
  await page.goto("/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: en.frame.skip });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  const gains = page.getByRole("button", { name: /House 11/ });
  await gains.focus();
  await page.keyboard.press("Enter");
  await expect(gains).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[aria-live=polite]", { hasText: "House 11" })).toBeVisible();
  await context.close();
});

test("the sample can be downloaded, and is never a search result", async ({ browser }) => {
  const context = await visitor(browser);
  const page = await context.newPage();
  for (const language of LANGUAGES) {
    await page.goto(at(language, "/reports/dhan-yog/sample"));
    const href = await page
      .getByRole("link", { name: TEXTS[language].site.samplePdf })
      .getAttribute("href");
    const file = await context.request.get(href!);
    expect(file.headers()["content-type"]).toBe("application/pdf");
    expect(file.headers()["x-robots-tag"]).toContain("noindex");
    expect((await file.body()).subarray(0, 5).toString()).toBe("%PDF-");
  }
  const robots = await context.request.get("/robots.txt");
  expect(await robots.text()).toContain("User-agent: *");
  const sitemap = await (await context.request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("<urlset");
  expect(sitemap).not.toContain("<url>");
  await context.close();
});

test("loads little and does not jump on a slow phone network", async ({ browser }) => {
  test.skip(process.env.E2E_DEV === "1", "Development mode sends its tools along.");
  test.setTimeout(120_000);
  for (const language of LANGUAGES) {
    const context = await visitor(browser);
    for (const path of ["", "/reports/dhan-yog", "/reports/dhan-yog/sample"]) {
      const found = await measure(context, at(language, path), "main a");
      const said = `${at(language, path)} ${JSON.stringify(found)}`;
      console.log(said);
      expect.soft(found.Script, said).toBeLessThanOrEqual(180_000);
      expect.soft(found.Stylesheet, said).toBeLessThanOrEqual(15_000);
      expect.soft(found.Font, said).toBeLessThanOrEqual(language === "hi" ? 190_000 : 80_000);
      expect.soft(found.Image, said).toBeLessThanOrEqual(250_000);
      expect.soft(found.jumped, said).toBeLessThanOrEqual(0.1);
    }
    await context.close();
  }
});

test("fits a very narrow phone with the menu open", async ({ browser }) => {
  const context = await visitor(browser, { viewport: { width: 280, height: 700 } });
  const page = await context.newPage();
  await page.goto("/hi");
  await page.locator("header summary").click();
  expect(await tooWide(page)).toEqual(FITS);
  await context.close();
});
