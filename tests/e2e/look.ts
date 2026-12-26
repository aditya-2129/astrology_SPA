/** What every customer page has to pass, whichever test opens it. */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

export const SHOTS = "generated/qa/frontend";

/** Too wide, or text cut off inside a part. */
export const tooWide = (page: Page) =>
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
export const FITS = { extra: 0, cut: [], out: [] };

export const smallTargets = (page: Page) =>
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
export async function inspect(page: Page, name: string) {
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

/** What one address loads, in bytes as sent, and how much the page jumps meanwhile. */
export async function measure(
  context: BrowserContext,
  address: string,
  /** Has to appear before the page counts as loaded. */
  ready: string,
) {
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send("Network.enable");
  await client.send("Network.setCacheDisabled", { cacheDisabled: true });
  await client.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 300,
    downloadThroughput: 200_000,
    uploadThroughput: 90_000,
  });
  const kinds = new Map<string, string>();
  const bytes = { Script: 0, Stylesheet: 0, Font: 0, Image: 0 };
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
  await expect(page.locator(ready).first()).toBeEnabled({ timeout: 20_000 });
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  const jumped = await page.evaluate(() => (window as unknown as { jumped: number }).jumped);
  await page.close();
  return { ...bytes, jumped };
}
