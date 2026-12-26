/** The texts that people agree to: the same as before, asked for live, and never missing. */
import { digest, digestCanonical, noticeName, noticeOf } from "@arthaveda/core";
import {
  SYNTHETIC_PRODUCT_VERSION_ID,
  createCatalogueRepository,
  createConfigurationRepository,
} from "@arthaveda/database";
import { publishedNotice } from "@arthaveda/checkout";
import { describe, expect, it } from "vitest";
import { ACCOUNT_NOTICES, ORDER_NOTICES } from "../fixtures/first-notices.ts";
import { Customer, accountsFixture } from "./accounts-fixture.ts";
import { Shopper, checkoutFixture } from "./checkout-fixture.ts";
import { publish } from "./config-fixture.ts";
import { approvedNotice } from "./notices-fixture.ts";
import { wordsFor } from "./site-fixture.ts";

describe("the notices", () => {
  it("are the first ones, letter by letter, under the same names", async () => {
    // A new text needs a new version. Do not update these values for the same one.
    expect(digest(JSON.stringify(ORDER_NOTICES.en))).toBe(
      "61d19adedfcadf5dad7283035783e05af3eba058cd9b307b8b02847369577661",
    );
    expect(digest(JSON.stringify(ORDER_NOTICES.hi))).toBe(
      "dd1016545f74c6d3ba336c84bf5fc329e5262d2cd56272b0758b14c6693fb77a",
    );
    expect(digestCanonical(ACCOUNT_NOTICES.en)).toBe(
      "ca2cd41b0f16c94ffea0091a39ecfefa112cdb4184104fc4fe145e32bd9e58ec",
    );
    expect(digestCanonical(ACCOUNT_NOTICES.hi)).toBe(
      "98fd3c0351b4f393b440b8a49cc9e532df8503aa2559d092a88537fb930ca24b",
    );
    const f = await checkoutFixture();
    for (const language of ["en", "hi"] as const) {
      expect(await publishedNotice(f.store, "order-notice", language)).toEqual(
        ORDER_NOTICES[language],
      );
      expect(await publishedNotice(f.store, "account-notice", language)).toEqual(
        ACCOUNT_NOTICES[language],
      );
    }
  });

  it("have names that lead back to one text, and to nothing else", () => {
    for (const language of ["en", "hi"] as const) {
      const name = noticeName("order-notice", language, 12);
      expect(noticeOf(name)).toEqual({ key: "order-notice", language, version: 12 });
    }
    for (const name of ["", "home.v1", "order-notice.v0", "order-notice.fr.v1", "order-notice.v1x"])
      expect(noticeOf(name), name).toBeNull();
  });

  it("an order after a new price needs the new price, and a repeat does not", async () => {
    const f = await checkoutFixture();
    const repo = createConfigurationRepository({ store: f.store });
    const row = (await f.store.get("product_versions", SYNTHETIC_PRODUCT_VERSION_ID))!;
    const catalogue = createCatalogueRepository({ store: f.store });
    const reprice = async (priceMinor: number) => {
      const version = await catalogue.createVersion({
        productId: String(row.productId),
        priceMinor,
        currency: "INR",
        languageCodes: ["en", "hi"],
        definitions: {
          formDefinitionId: String(row.formDefinitionId),
          calculationPlanId: String(row.calculationPlanId),
          reportDefinitionId: String(row.reportDefinitionId),
          pdfTemplateId: String(row.pdfTemplateId),
        },
        actorId: "made-up-owner",
      });
      await publish(repo, {
        products: [{ id: String(row.productId), versionId: version.id }],
      });
    };
    const shopper = new Shopper(f);
    const { ref } = (await shopper.start()).data;
    await reprice(19_900);
    expect(await shopper.submit(ref)).toMatchObject({ status: 409, code: "price_changed" });
    expect(f.rows("orders")).toEqual([]);
    for (const priceMinor of [0, -1, 1.5, "19900", undefined]) {
      const answer = await shopper.submit(ref, { priceMinor } as never);
      expect(answer.code).toBe("invalid_request");
    }
    expect((await shopper.submit(ref, { priceMinor: 19_900 })).code).toBe("offer_changed");
    const fresh = await shopper.order({ priceMinor: 19_900 });
    expect(f.rows("orders").map((order) => order.priceMinor)).toEqual([19_900]);
    await reprice(24_900);
    expect((await shopper.submit(fresh, { priceMinor: 19_900 })).status).toBe(200);
    expect(f.rows("orders")).toHaveLength(1);
  });

  it("an order after a new text needs the new text", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const { ref } = (await shopper.start()).data;
    const words = wordsFor("order-notice");
    (words.en as { title: string }).title = "Before you order, again";
    await publish(createConfigurationRepository({ store: f.store }), {
      pages: [await approvedNotice(f.store, "order-notice", words)],
    });
    const old = await shopper.submit(ref, { noticeVersion: "order-notice.v1" });
    expect([old.status, old.code]).toEqual([409, "notice_changed"]);
    const next = await shopper.submit((await shopper.start()).data.ref, {
      noticeVersion: "order-notice.v2",
    });
    expect(next.status).toBe(200);
    expect(f.rows("consents").map((row) => row.noticeVersion)).toContain("order-notice.v2");
  });

  it("a draft or an approved text outside the release counts for nothing", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const { ref } = (await shopper.start()).data;
    await approvedNotice(f.store, "order-notice", wordsFor("order-notice"));
    for (const noticeVersion of ["order-notice.v2", "account-notice.v1", "order-notice.v9"]) {
      expect((await shopper.submit(ref, { noticeVersion })).code).toBe("notice_changed");
    }
  });

  it("without one there is no order and no new account", async () => {
    const f = await accountsFixture({ notices: false });
    const shopper = new Shopper(f);
    expect((await shopper.start()).code).toBe("ordering_paused");
    const customer = new Customer(f);
    await customer.verified();
    const made = await customer.on("POST signin/finish", {
      choice: "new",
      noticeVersion: "account-notice.v1",
      agree: true,
    });
    expect(made.code).toBe("notice_changed");
  });

  it("an order can be cancelled also when no notice is published any more", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const { ref } = (await shopper.start()).data;
    expect((await shopper.submit(ref)).status).toBe(200);
    const repo = createConfigurationRepository({ store: f.store });
    const preview = await repo.previewRollback(1);
    await repo.rollback({
      toActivation: 1,
      expectedActivation: preview.expectedActivation,
      approvedChecksum: preview.checksum,
      idempotencyKey: "back-to-no-pages-0001",
      actorId: "test-admin",
      acceptNoPages: true,
    });
    const answer = await shopper.call("POST orders/[ref]/cancel", ref, {
      body: { confirm: true },
    });
    expect(answer.status).toBe(200);
    expect(f.rows("consents").map((row) => row.noticeVersion)).toContain("order-notice.v0");
  });
});
