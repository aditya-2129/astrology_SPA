/** Looking at a version before it is published. */
import { describe, expect, it } from "vitest";
import { previewSitePage } from "@arthaveda/admin";
import { WITHOUT_TEXTS } from "./config-fixture.ts";
import { adminFixture, key, signedIn } from "./admin-fixture.ts";
import { wordsFor } from "./site-fixture.ts";

const world = async () => {
  const f = await adminFixture({ store: { start: WITHOUT_TEXTS } });
  const editor = await signedIn(f, "content");
  const words = wordsFor("contact");
  words.en.heading = "Not for visitors yet";
  await editor.call("POST pages", { body: { key: "contact", words, idempotencyKey: key() } });
  return { f, editor };
};
const asked = { key: "contact", version: 1, language: "en" } as const;

describe("the preview of a page", () => {
  it("shows a draft to an admin who may read pages", async () => {
    const { f, editor } = await world();
    const preview = await previewSitePage(editor.request("GET me").headers, asked, {
      runtime: f.runtime,
    });
    expect(preview?.view).toMatchObject({
      kind: "page",
      page: { heading: "Not for visitors yet" },
    });
    expect(preview?.frame.isTest).toBe(true);
    const hindi = await previewSitePage(
      editor.request("GET me").headers,
      { ...asked, language: "hi" },
      { runtime: f.runtime },
    );
    expect(hindi?.view.language).toBe("hi");
  });

  it("shows nothing to a guest, to another role, or without the admin area", async () => {
    const { f, editor } = await world();
    const support = await signedIn(f, "support");
    const { runtime } = f;
    expect(await previewSitePage(new Headers(), asked, { runtime })).toBeNull();
    expect(await previewSitePage(support.request("GET me").headers, asked, { runtime })).toBeNull();
    expect(
      await previewSitePage(editor.request("GET me").headers, asked, { runtime: null }),
    ).toBeNull();
  });

  it.each([
    [{ key: "contact", version: 2 }],
    [{ key: "secret-page", version: 1 }],
    [{ key: "../contact", version: 1 }],
    [{ key: "contact", version: 1.5 }],
  ])("knows no %j", async (other) => {
    const { f, editor } = await world();
    const answer = await previewSitePage(
      editor.request("GET me").headers,
      { ...asked, ...other },
      { runtime: f.runtime },
    );
    expect(answer).toBeNull();
  });
});
