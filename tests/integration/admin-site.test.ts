import { describe, expect, it } from "vitest";
import { SYNTHETIC_PRODUCT_VERSION_ID } from "@arthaveda/database";
import { WITHOUT_TEXTS } from "./config-fixture.ts";
import { adminFixture, key, signedIn, type AdminFixture, type Browser } from "./admin-fixture.ts";
import { wordsFor } from "./site-fixture.ts";

const team = () => adminFixture({ store: { start: WITHOUT_TEXTS } });
const actions = (f: AdminFixture, start: string) =>
  f
    .auditRows()
    .filter((r) => String(r.actionCode).startsWith(start))
    .map((r) => `${String(r.actionCode)}:${String(r.outcome)}`);

async function written(browser: Browser, page: string, words = wordsFor(page)) {
  const made = await browser.call("POST pages", {
    body: { key: page, words, idempotencyKey: key() },
  });
  expect(made.code).toBeUndefined();
  const { version } = made.data as { version: number };
  const handedIn = await browser.call("POST pages/[id]/submit", {
    path: `pages/${page}/submit`,
    body: { version, expectedRev: 0, idempotencyKey: key() },
  });
  expect(handedIn.code).toBeUndefined();
  return version;
}
async function approved(owner: Browser, page: string) {
  const { data } = await owner.call("GET pages/[id]", { path: `pages/${page}` });
  const { version, rev, checksums } = data.shown;
  return owner.call("POST pages/[id]/approve", {
    path: `pages/${page}/approve`,
    body: { version, expectedRev: rev, checksums, idempotencyKey: key() },
  });
}
async function publishing(browser: Browser, change: object) {
  const preview = await browser.call("POST releases/preview", { body: change });
  if (!preview.ok) return preview;
  return browser.call("POST releases/publish", {
    body: {
      ...change,
      approvedChecksum: preview.data.checksum,
      expectedActivation: preview.data.expectedActivation,
      idempotencyKey: key(),
    },
  });
}

describe("pages in the admin area", () => {
  it("goes from an editor over the owner to a release, with every step in the log", async () => {
    const f = await team();
    const editor = await signedIn(f, "content");
    const owner = await signedIn(f, "owner");
    const version = await written(editor, "contact");
    expect((await approved(editor, "contact")).code).toBe("forbidden");

    const administrator = await signedIn(f, "administrator");
    const change = { pages: [{ key: "contact", version }] };
    expect((await publishing(administrator, change)).code).toBe("owner_only");
    expect((await approved(owner, "contact")).ok).toBe(true);
    expect((await publishing(administrator, change)).ok).toBe(true);

    const list = await editor.call("GET pages");
    const entry = list.data.pages.find((p: { key: string }) => p.key === "contact");
    expect(entry).toMatchObject({ liveVersion: version, newest: { isLive: true } });
    expect(actions(f, "page.")).toEqual([
      "page.draft_created:success",
      "page.submitted:success",
      "page.approved:success",
    ]);
    expect(actions(f, "config.published.refused")).toEqual(["config.published.refused:denied"]);
    expect(JSON.stringify(f.auditRows())).not.toContain("How to reach us");
    const retired = await owner.call("POST pages/[id]/retire", {
      path: "pages/contact/retire",
      body: { version, expectedRev: 2, idempotencyKey: key() },
    });
    expect(retired.code).toBe("invalid_transition");
  });

  it("names the place of a forbidden claim, and saves a repeated click once", async () => {
    const f = await team();
    const editor = await signedIn(f, "content");
    const words = wordsFor("contact");
    words.en.heading = "Guaranteed answers";
    const body = { key: "contact", words, idempotencyKey: key() };
    const first = await editor.call("POST pages", { body });
    const again = await editor.call("POST pages", { body });
    expect([first.data.version, again.data.version, again.data.replayed]).toEqual([1, 1, true]);
    const refused = await editor.call("POST pages/[id]/submit", {
      path: "pages/contact/submit",
      body: { version: 1, expectedRev: 0, idempotencyKey: key() },
    });
    expect(refused).toMatchObject({ code: "config_invalid", body: { fields: ["en.heading"] } });
  });

  it("takes the longest page in Hindi, and nothing endless", async () => {
    const editor = await signedIn(await team(), "content");
    const words = wordsFor("terms");
    const long = (letter: string, times: number) => [
      {
        type: "text",
        heading: "x",
        paragraphs: Array.from({ length: times }, () => letter.repeat(900)),
        links: [],
      },
    ];
    const send = (times: number) => {
      for (const language of ["en", "hi"] as const) {
        words[language].sections = [...long("क", times), ...long("ख", times)];
      }
      return editor.call("POST pages", { body: { key: "terms", words, idempotencyKey: key() } });
    };
    expect((await send(12)).code).toBeUndefined();
    expect((await send(40)).code).toBe("invalid_request");
  });

  it("knows no other page, and writes no invented name into the log", async () => {
    const f = await team();
    const owner = await signedIn(f, "owner");
    const body = { version: 1, expectedRev: 0, idempotencyKey: key() };
    for (const page of ["secret-page", "report-invented"]) {
      const answer = await owner.call("POST pages/[id]/submit", {
        path: `pages/${page}/submit`,
        body,
      });
      expect(answer.code).toBe("not_found");
    }
    const refused = f.auditRows().filter((r) => r.actionCode === "page.submitted.refused");
    expect(refused.map((r) => r.resourceId)).toEqual(["page"]);
  });
});

describe("products in the admin area", () => {
  it("creates a product, sells it only through the owner's price, and pauses it at once", async () => {
    const f = await team();
    const administrator = await signedIn(f, "administrator");
    const made = await administrator.call("POST products", {
      body: {
        slug: "dhan-yog",
        kind: "birth_report",
        categoryId: null,
        sortOrder: 1,
        idempotencyKey: key(),
      },
    });
    expect(made.code).toBeUndefined();
    const { id } = made.data as { id: string };
    const row = (await f.store.get("product_versions", SYNTHETIC_PRODUCT_VERSION_ID))!;
    const version = (priceMinor: number) =>
      administrator.call("POST products/[id]/versions", {
        path: `products/${id}/versions`,
        body: {
          priceMinor,
          currency: "INR",
          languageCodes: ["en", "hi"],
          definitions: {
            formDefinitionId: row.formDefinitionId,
            calculationPlanId: row.calculationPlanId,
            reportDefinitionId: row.reportDefinitionId,
            pdfTemplateId: row.pdfTemplateId,
          },
          idempotencyKey: key(),
        },
      });
    const priced = await version(29_900);
    expect(priced.code).toBeUndefined();
    const change = { products: [{ id, versionId: priced.data.id }] };
    // Their own work, and a price as well.
    expect((await publishing(administrator, change)).code).toBe("self_approval");
    const owner = await signedIn(f, "owner");
    const preview = await owner.call("POST releases/preview", { body: change });
    expect(preview.data.ownerParts).toEqual(["prices"]);
    expect((await publishing(owner, change)).ok).toBe(true);

    const { data } = await administrator.call("GET products");
    const shown = data.products.find((p: { id: string }) => p.id === id);
    expect(shown).toMatchObject({ status: "active", liveVersionId: priced.data.id });
    f.clock.advanceSeconds(900);
    const status = (next: string) =>
      administrator.call("POST products/[id]/status", {
        path: `products/${id}/status`,
        body: { expectedRev: shown.rev, status: next, idempotencyKey: key() },
      });
    // Pausing in an emergency needs no new code. Ending a product for good does.
    expect((await status("retired")).code).toBe("fresh_auth_required");
    expect((await status("paused")).code).toBeUndefined();
    // It would also close the way back, so what was on the website is ended by the owner only.
    const again = await signedIn(f, "administrator");
    const ended = await again.call("POST products/[id]/status", {
      path: `products/${id}/status`,
      body: { expectedRev: shown.rev + 1, status: "retired", idempotencyKey: key() },
    });
    expect(ended.code).toBe("owner_only");
    expect(actions(f, "product.")).toEqual([
      "product.created:success",
      "product.version_created:success",
      "product.status_changed.refused:denied",
      "product.status_changed:success",
      "product.status_changed.refused:denied",
    ]);
  });

  it("lets the owner publish their own price, which nobody else could", async () => {
    const f = await team();
    const owner = await signedIn(f, "owner");
    await signedIn(f, "administrator");
    const row = (await f.store.get("product_versions", SYNTHETIC_PRODUCT_VERSION_ID))!;
    const made = await owner.call("POST products", {
      body: {
        slug: "dhan-yog",
        kind: "birth_report",
        categoryId: null,
        sortOrder: 1,
        idempotencyKey: key(),
      },
    });
    const { id } = made.data as { id: string };
    const version = (priceMinor: number, currency = "INR") =>
      owner.call("POST products/[id]/versions", {
        path: `products/${id}/versions`,
        body: {
          priceMinor,
          currency,
          languageCodes: ["en", "hi"],
          definitions: {
            formDefinitionId: row.formDefinitionId,
            calculationPlanId: row.calculationPlanId,
            reportDefinitionId: row.reportDefinitionId,
            pdfTemplateId: row.pdfTemplateId,
          },
          idempotencyKey: key(),
        },
      });
    const { data } = await owner.call("GET products");
    expect(data.maxPriceMinor).toBeGreaterThan(29_900);
    expect(await version(data.maxPriceMinor + 1)).toMatchObject({
      code: "config_invalid",
      body: { fields: ["priceMinor"] },
    });
    expect((await version(100, "USD")).code).toBe("invalid_request");
    // Without a price the administrator could publish it, so two people are needed.
    const free = await version(0);
    const plain = { products: [{ id, versionId: free.data.id }] };
    expect((await publishing(owner, plain)).code).toBe("self_approval");
    const priced = await version(29_900);
    const change = { products: [{ id, versionId: priced.data.id }] };
    const preview = await owner.call("POST releases/preview", { body: change });
    expect(preview.data).toMatchObject({ selfApproval: "allowed", anotherPublisher: false });
    // An ordinary change of their own does not slip through together with a price.
    const category = await owner.call("POST categories", {
      body: {
        slug: "contact",
        labels: { en: "Guaranteed wealth", hi: "धन" },
        sortOrder: 1,
        idempotencyKey: key(),
      },
    });
    const bundle = { ...plain, categories: [category.data.id] };
    expect((await publishing(owner, bundle)).code).toBe("self_approval");
    // An address like that of the contact details does not soften the check either.
    const named = { ...change, categories: [category.data.id] };
    expect((await publishing(owner, named)).code).toBe("site_problems");
    expect((await publishing(owner, change)).ok).toBe(true);
  });

  it("is closed for the content role", async () => {
    const f = await team();
    const editor = await signedIn(f, "content");
    expect((await editor.call("GET products")).code).toBe("forbidden");
  });
});

describe("going back to a time without pages", () => {
  it("needs the owner and an express yes", async () => {
    const f = await team();
    const owner = await signedIn(f, "owner");
    await written(await signedIn(f, "content"), "contact");
    await approved(owner, "contact");
    await publishing(owner, { pages: [{ key: "contact", version: 1 }] });
    const back = async (browser: Browser, more: object) => {
      const { data } = await browser.call("POST releases/preview", { body: { toActivation: 1 } });
      return browser.call("POST releases/rollback", {
        body: {
          toActivation: 1,
          approvedChecksum: data.checksum,
          expectedActivation: data.expectedActivation,
          idempotencyKey: key(),
          ...more,
        },
      });
    };
    const administrator = await signedIn(f, "administrator");
    expect((await back(administrator, { acceptNoPages: true })).code).toBe("owner_only");
    expect((await back(owner, {})).code).toBe("no_pages");
    expect((await back(owner, { acceptNoPages: true })).ok).toBe(true);
  });
});
