/**
 * The exit check of Phase 14, on the built app with made-up accounts: a second report gets its
 * page without new program code. It is published, changed, taken back, and something else is
 * published afterwards. Runs before admin-screens.spec.ts, which replaces the owner's codes.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { simulatedAuthenticatorSecret } from "../../packages/admin/src/simulated/accounts.ts";
import { enterCode, passwordStep, seed, title } from "./admin.ts";
import { FITS, SHOTS, tooWide } from "./look.ts";

test.describe.configure({ mode: "serial" });
// A missing thing should be reported by its name, and not by the end of the whole test.
test.use({ actionTimeout: 8_000 });

const SLUG = "made-up-report";
const PAGE = `/admin/pages/report-${SLUG}`;
let owner: Page;
let administrator: Page;
let editor: Page;
let visitor: Page;

async function signIn(page: Page, name: string) {
  await page.goto("/admin/sign-in");
  await passwordStep(page, name);
  await title(page, "Enter your code");
  await enterCode(
    page,
    simulatedAuthenticatorSecret(seed, `sim-${name}`),
    "6-digit code",
    "Continue",
  );
  await title(page, "Overview");
}

test.beforeAll(async ({ browser }, info) => {
  const { baseURL, viewport, isMobile, hasTouch } = info.project.use;
  const open = async () =>
    (await browser.newContext({ baseURL, viewport, isMobile, hasTouch })).newPage();
  [owner, administrator, editor, visitor] = [
    await open(),
    await open(),
    await open(),
    await open(),
  ];
  await signIn(owner, "owner");
  await signIn(administrator, "administrator");
  await signIn(editor, "content");
});
test.afterAll(async () => {
  for (const page of [owner, administrator, editor, visitor]) await page?.context().close();
});

/** Fits, has no known barrier, and leaves a picture. */
async function look(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  expect.soft(await tooWide(page), name).toEqual(FITS);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect
    .soft(
      violations.map(({ id, nodes }) => [id, nodes[0]?.target.join(" ")]),
      name,
    )
    .toEqual([]);
  await page.screenshot({
    path: `${SHOTS}/${test.info().project.name}-site-admin-${name}.png`,
    fullPage: true,
    animations: "disabled",
  });
}

/** The code is asked for only when the last one is too old. */
async function confirm(button: string | RegExp) {
  const dialog = owner.getByRole("dialog");
  const field = dialog.getByLabel("6-digit code from your authenticator app");
  if (await field.isVisible()) throw new Error("A new code was not expected this soon");
  await dialog.getByRole("button", { name: button }).click();
}

async function publish(...names: (string | RegExp)[]) {
  await owner.goto("/admin/releases");
  for (const name of names) await owner.getByRole("checkbox", { name }).check();
  await owner.getByRole("button", { name: /^Check \d+ change/ }).click();
  await title(owner, /^Check release \d+$/);
  const button = owner.getByRole("button", { name: /^Publish release \d+$/ });
  await expect(button).toBeVisible();
  await button.click();
  await confirm(/release \d+$/);
  await expect(owner.getByText(/^Release \d+ published$/).first()).toBeVisible();
}

async function approve() {
  await owner.goto(PAGE);
  await owner.getByRole("button", { name: "Approve these words" }).click();
  const dialog = owner.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "I have read the words" }).check();
  await confirm("Approve");
  await expect(owner.getByText("They are waiting to be published")).toBeVisible();
}

const heading = (text: string) =>
  expect(visitor.getByRole("heading", { level: 1, name: text })).toBeVisible();

test("an administrator creates a second product with a version", async () => {
  await administrator.goto("/admin/products");
  await administrator.getByText("New product", { exact: true }).click();
  await administrator.getByRole("textbox", { name: "Address" }).fill("Not Allowed");
  await administrator.getByRole("button", { name: "Create product" }).click();
  await expect(administrator.getByText("Use 2 to 28 small letters")).toBeVisible();
  await administrator.getByRole("textbox", { name: "Address" }).fill(SLUG);
  await look(administrator, "products");
  await administrator.getByRole("button", { name: "Create product" }).click();
  await title(administrator, SLUG);
  await expect(administrator.getByText("No versions yet.", { exact: false })).toBeVisible();

  await administrator.getByText("New version, for another price or report").click();
  await administrator.getByLabel("Price in rupees").fill("999999");
  await administrator.getByRole("button", { name: "Create version" }).click();
  await expect(administrator.getByText("The highest price is")).toBeVisible();
  await administrator.getByLabel("Price in rupees").fill("499");
  await administrator.getByRole("button", { name: "Create version" }).click();
  await expect(administrator.getByText("Version 1", { exact: true })).toBeVisible();
  await expect(administrator.getByText("₹499")).toBeVisible();
  // Once, and closed again for the next one.
  await expect(administrator.getByText("New version, for another price or report")).toHaveCount(1);
  await look(administrator, "product");
});

test("an editor writes its page, and only admins can look at the draft", async () => {
  await editor.goto(PAGE);
  await editor.getByRole("button", { name: "Start with the words of dhan-yog" }).click();
  const name = editor.getByLabel("Name at the top of the page (English)");
  await name.fill("");
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(editor.getByText("1 text needs fixing")).toBeVisible();
  await name.fill("Made-up second report");
  await editor.getByLabel("Name at the top of the page (Hindi)").fill("बनावटी दूसरी रिपोर्ट");
  await look(editor, "page-editor");
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(editor.getByText("Version 1 started")).toBeVisible();
  await expect(editor.getByRole("link", { name: "Preview in English (new tab)" })).toBeVisible();

  const preview = `/admin/preview/en/report-${SLUG}/1`;
  const shown = await editor.context().newPage();
  const answer = await shown.goto(preview);
  expect(answer!.headers()["cache-control"]).toContain("no-store");
  expect(answer!.headers()["x-robots-tag"]).toContain("noindex");
  await expect(shown.getByText("Preview, not published")).toBeVisible();
  await expect(shown.getByRole("heading", { level: 1 })).toHaveText("Made-up second report");
  await look(shown, "preview");
  await shown.getByRole("link", { name: "हिन्दी" }).click();
  await expect(shown.getByRole("heading", { level: 1 })).toHaveText("बनावटी दूसरी रिपोर्ट");
  // Nobody finds the draft at a public address, also not while signed in as an admin.
  for (const page of [shown, visitor]) {
    for (const start of ["", "/hi"]) {
      const response = await page.goto(`${start}/reports/${SLUG}`);
      expect(response!.status()).toBe(404);
      expect(await page.content()).not.toContain("Made-up second report");
    }
  }
  await shown.close();
  await visitor.goto(preview);
  await expect(visitor).toHaveURL(/\/admin\/sign-in\?next=/);
});

test("a forbidden promise is stopped, then the page is handed in", async () => {
  const lead = editor.getByLabel("First sentences (English, if needed)");
  const before = await lead.inputValue();
  const save = async (text: string) => {
    await lead.fill(text);
    await editor.getByRole("button", { name: "Save draft" }).click();
    await expect(editor.getByText("Not saved")).toBeHidden();
  };
  await save("This report is guaranteed to come true.");
  await editor.getByRole("button", { name: "Hand in for approval" }).click();
  await expect(editor.getByText("something the website may not say").first()).toBeVisible();
  await save(before);
  // Typed words survive a step back in the browser, and nothing goes with one press.
  await editor.getByRole("link", { name: "Back to pages" }).click();
  await title(editor, "Pages");
  await editor.goBack();
  await lead.fill("Typed and not saved.");
  await editor.goBack();
  await expect(lead).toHaveCount(0);
  await editor.goForward();
  await expect(editor.getByText("Your words are still here")).toBeVisible();
  await expect(lead).toHaveValue("Typed and not saved.");
  await editor.getByRole("button", { name: "Go back to the saved words" }).click();
  await expect(lead).toHaveValue(before);
  await editor.locator("summary", { hasText: /^1\. / }).click();
  const remove = editor.getByRole("button", { name: "Remove, part 1", exact: true });
  await remove.click();
  await expect(editor.getByRole("button", { name: "Yes, remove, part 1" })).toBeVisible();
  await editor.getByRole("button", { name: "Keep, part 1" }).click();
  await expect(remove).toBeVisible();
  await expect(editor.getByText("Not saved")).toBeHidden();
  await editor.getByRole("button", { name: "Hand in for approval" }).click();
  await expect(editor.getByText("The owner reads and approves them.")).toBeVisible();
  await expect(editor.getByRole("button", { name: "Approve these words" })).toHaveCount(0);
});

test("the owner approves and publishes the page with its product", async () => {
  await approve();
  await look(owner, "page-approved");
  // Without its product the page would lead nowhere.
  await owner.goto("/admin/releases");
  await owner.getByRole("checkbox", { name: `Report page: ${SLUG}` }).check();
  await owner.getByRole("button", { name: "Check 1 change" }).click();
  await expect(owner.getByText("This has to be fixed before you can publish")).toBeVisible();
  await expect(owner.getByRole("button", { name: /^Publish release/ })).toHaveCount(0);
  await look(owner, "release-stopped");

  // An administrator cannot publish a price, also not with words that the owner has approved.
  await administrator.goto("/admin/releases");
  for (const name of [`Report page: ${SLUG}`, `Product ${SLUG}`]) {
    await administrator.getByRole("checkbox", { name }).check();
  }
  await administrator.getByRole("button", { name: "Check 2 changes" }).click();
  await expect(administrator.getByText("Only the owner can do this")).toBeVisible();
  await expect(administrator.getByRole("button", { name: /^Publish release/ })).toHaveCount(0);
  await look(administrator, "release-owner-only");

  await publish(`Report page: ${SLUG}`, `Product ${SLUG}`);
  await visitor.goto(`/reports/${SLUG}`);
  await heading("Made-up second report");
  await expect(visitor.getByText("₹499").first()).toBeVisible();
  await visitor.goto("/hi/reports");
  await expect(visitor.getByText("बनावटी दूसरी रिपोर्ट").first()).toBeVisible();
});

test("a change is published and taken back", async () => {
  await editor.goto(PAGE);
  await editor.getByRole("button", { name: "Start a new version from this" }).click();
  await editor.getByLabel("Name at the top of the page (English)").fill("Changed second report");
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(editor.getByText("Version 2 started")).toBeVisible();
  await editor.getByRole("button", { name: "Hand in for approval" }).click();
  await expect(editor.getByText("The owner reads and approves them.")).toBeVisible();

  await owner.goto(PAGE);
  await expect(owner.getByText("Only in version 2")).toBeVisible();
  await expect(owner.getByText("Only the English words changed")).toBeVisible();
  await look(owner, "page-differences");
  await approve();
  await publish(`Report page: ${SLUG}`);
  await visitor.goto(`/reports/${SLUG}`);
  await heading("Changed second report");

  await owner.goto("/admin/releases?view=history");
  await owner
    .getByRole("button", { name: /^Go back to release \d+$/ })
    .first()
    .click();
  await title(owner, /^Check release \d+$/);
  await look(owner, "go-back");
  await owner.getByRole("button", { name: /^Go back to release \d+$/ }).click();
  await confirm(/^Go back to release \d+$/);
  await expect(owner.getByText(/^Went back to release \d+$/).first()).toBeVisible();
  await visitor.reload();
  await heading("Made-up second report");
});

test("the look is published on top, and what was taken back stays away", async () => {
  for (const [key, choice] of [
    ["look.start", "White"],
    ["look.colour", "Teal"],
  ] as const) {
    await administrator.goto(`/admin/settings/${key}`);
    await administrator.getByRole("radio", { name: choice }).check();
    await administrator.getByRole("button", { name: "Save draft" }).click();
    await expect(administrator.getByText("Draft saved", { exact: true })).toBeInViewport();
    await administrator.getByRole("button", { name: "Send for review" }).click();
    await expect(administrator.getByText("This version is waiting to be published")).toBeVisible();
  }
  await expect(visitor.locator("html")).toHaveAttribute("data-main", "plum");
  await visitor.goto("/");
  await expect(visitor.locator("main .on-main")).toHaveCount(1);
  await publish(/^Top of the start page/, /^Main colour/);
  await visitor.reload();
  await expect(visitor.locator("html")).toHaveAttribute("data-main", "teal");
  await expect(visitor.locator("main .on-main")).toHaveCount(0);
  await look(visitor, "start-white");
  await visitor.goto(`/reports/${SLUG}`);
  await heading("Made-up second report");
});

test("a pause works at once, and everything can be taken off again", async () => {
  await owner.goto("/admin/products");
  await owner.getByRole("link", { name: SLUG }).click();
  await owner.getByRole("button", { name: "Pause", exact: true }).click();
  await confirm("Pause");
  await expect(owner.getByText("Product paused")).toBeVisible();
  expect((await visitor.goto(`/reports/${SLUG}`))!.status()).toBe(404);

  await owner.goto("/admin/releases");
  await owner.getByText("Take something off the website").click();
  await owner.getByText("Go back to a built-in default").click();
  await publishRemovals();
  await visitor.goto("/");
  await expect(visitor.locator("html")).toHaveAttribute("data-main", "plum");
  await expect(visitor.locator("main .on-main")).toHaveCount(1);
});

async function publishRemovals() {
  for (const name of [
    `Report page: ${SLUG}`,
    `Product ${SLUG}`,
    /^Top of the start page/,
    /^Main colour/,
  ]) {
    await owner.getByRole("checkbox", { name }).last().check();
  }
  await owner.getByRole("button", { name: "Check 4 changes" }).click();
  await title(owner, /^Check release \d+$/);
  await owner.getByRole("button", { name: /^Publish release \d+$/ }).click();
  await confirm(/release \d+$/);
  await expect(owner.getByText(/^Release \d+ published$/).first()).toBeVisible();
}
