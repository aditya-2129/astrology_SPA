import { test, expect } from "@playwright/test";

test("renders the offline shell with local assets", async ({ page, context, baseURL }) => {
  let blocked = 0;
  let errors = 0;
  page.on("pageerror", () => errors++);
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === baseURL) return route.continue();
    blocked++;
    return route.abort();
  });
  await context.routeWebSocket(/^(?!ws:\/\/127\.0\.0\.1:318[78]\/)/, (socket) => {
    blocked++;
    return socket.close();
  });
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1, name: "ArthaVeda" })).toBeVisible();
  await expect(page.getByText("Synthetic data")).toBeVisible();
  expect(
    await page.evaluate(async () => {
      await document.fonts.ready;
      return Array.from(document.fonts).some(
        (font) => font.family.includes("Noto Sans") && font.status === "loaded",
      );
    }),
  ).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await page.content()).includes("private-fixture-never-public")).toBe(false);
  expect(blocked).toBe(0);
  expect(errors).toBe(0);
});
