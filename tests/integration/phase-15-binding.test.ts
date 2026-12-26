/** Phase 15 sections 2 and 4: configurable forms, offer binding, concurrent reads and replay. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  StoreError,
  addSecondsIso,
  canonicalJson,
  GUEST_ACCESS_SECONDS,
  keyedDigest,
  rowIdFrom,
  type FormDefinitionV2,
  type FormFieldDefinition,
} from "@arthaveda/core";
import {
  SYNTHETIC_PRODUCT_ID,
  SYNTHETIC_PRODUCT_VERSION_ID,
  buildGuestRows,
  createCatalogueRepository,
  createConfigurationRepository,
  createConfiguredOrders,
  decideDefinition,
  definitionRowId,
  guestRowIds,
  guestTokenRow,
  importDefinitions,
  scopedStore,
  type RowStore,
} from "@arthaveda/database";
import { loadOffer } from "../../packages/checkout/src/services/offer.ts";
import { checkoutCookieHeader, cookieName } from "../../packages/checkout/src/cookies.ts";
import { checkoutSecrets, tokenPepper } from "../../packages/checkout/src/runtime.ts";
import { OWNER } from "./content-store-fixture.ts";
import { Shopper, checkoutFixture, details, type CheckoutFixture } from "./checkout-fixture.ts";
import { publish, reviewed } from "./config-fixture.ts";
import { approvedNotice } from "./notices-fixture.ts";
import { wordsFor } from "./site-fixture.ts";

const schema2 = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../fixtures/form-schema-2.json"), "utf8"),
) as FormDefinitionV2;

const modifiedV2 = (
  mutate: (copy: FormDefinitionV2 & { fields: FormFieldDefinition[] }) => void,
) => {
  const copy = structuredClone(schema2) as FormDefinitionV2 & { fields: FormFieldDefinition[] };
  mutate(copy);
  return copy;
};

async function publishFormVersion(
  f: CheckoutFixture,
  input: {
    key: string;
    version: number;
    definition: FormDefinitionV2;
    priceMinor?: number;
    productId?: string;
    emailOptional?: boolean;
  },
) {
  await importDefinitions(scopedStore(f.store, "definition_import"), [
    { kind: "form", key: input.key, version: input.version, definition: input.definition },
  ]);
  const formId = definitionRowId("form", input.key, input.version);
  await decideDefinition(
    { store: scopedStore(f.store, "definition_admin") },
    { kind: "form", id: formId, to: "published", actorId: OWNER, requestId: "req-form-v2" },
  );
  const productId = input.productId ?? SYNTHETIC_PRODUCT_ID;
  const row = (await f.store.get("product_versions", SYNTHETIC_PRODUCT_VERSION_ID))!;
  const catalogue = createCatalogueRepository({ store: f.store });
  const version = await catalogue.createVersion({
    productId,
    priceMinor: input.priceMinor ?? Number(row.priceMinor),
    currency: String(row.currency),
    languageCodes: ["en", "hi"],
    definitions: {
      formDefinitionId: formId,
      calculationPlanId: String(row.calculationPlanId),
      reportDefinitionId: String(row.reportDefinitionId),
      pdfTemplateId: String(row.pdfTemplateId),
    },
    actorId: OWNER,
  });
  const repo = createConfigurationRepository({ store: f.store });
  const include: string[] = [];
  if (input.emailOptional !== undefined) {
    const draft = await reviewed(repo, "delivery.policy", {
      primary: "website",
      websiteDownload: true,
      emailOptional: input.emailOptional,
      emailRequired: false,
      paidFallback: false,
      retentionDays: 180,
      maxAttempts: 3,
    });
    include.push(draft.id);
  }
  await publish(repo, {
    ...(include.length ? { include } : {}),
    products: [{ id: productId, versionId: version.id }],
  });
  return { formId, version };
}

async function startWithOffer(
  shopper: Shopper,
  options: {
    slug?: string;
    language?: string;
    noticeLanguage?: "en" | "hi";
    replace?: string;
  } = {},
) {
  const slug = options.slug ?? "syn-dhan-yog";
  const language = options.language ?? "en";
  const noticeLanguage = options.noticeLanguage ?? "en";
  const offer = await loadOffer(shopper.runtime, slug, noticeLanguage);
  const fingerprint = offer.fingerprints[language]!;
  const start = await shopper.call("POST checkout/start", "", {
    body: {
      product: slug,
      language,
      noticeLanguage,
      offer: fingerprint,
      ...(options.replace ? { replace: options.replace } : {}),
    },
  });
  return { offer, fingerprint, start };
}

describe("offer binding and fingerprint checks (section 4)", () => {
  it("binds the displayed notice language at start and rejects missing or stale offers", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);

    // Missing offer/noticeLanguage is refused for a fresh checkout.
    const legacyStart = await shopper.call("POST checkout/start", "", {
      body: { product: "syn-dhan-yog", language: "en" },
    });
    expect([legacyStart.status, legacyStart.code]).toEqual([409, "offer_changed"]);

    // Hindi page binds the Hindi notice even when report language is English.
    const {
      offer: hiOffer,
      fingerprint: hiFp,
      start: hiStart,
    } = await startWithOffer(shopper, {
      language: "en",
      noticeLanguage: "hi",
    });
    expect(hiStart.status).toBe(200);
    expect(hiOffer.notice.version).toBe("order-notice.hi.v1");
    expect(hiOffer.notice.language).toBe("hi");
    const enOffer = await loadOffer(f.runtime, "syn-dhan-yog", "en");
    expect(hiFp).not.toBe(enOffer.fingerprints.en);
    expect(hiOffer.fingerprints.en).not.toBe(hiOffer.fingerprints.hi);

    // Submitting English notice against a Hindi-bound cookie is refused.
    const wrongNotice = await shopper.submit(hiStart.data.ref, {
      language: "en",
      noticeVersion: "order-notice.v1",
      offer: hiFp,
    });
    expect([wrongNotice.status, wrongNotice.code]).toEqual([409, "offer_changed"]);

    // Submitting the reviewed Hindi notice and fingerprint succeeds and stores Hindi consent.
    const ok = await shopper.submit(hiStart.data.ref, {
      language: "en",
      noticeVersion: "order-notice.hi.v1",
      offer: hiFp,
    });
    expect(ok.status).toBe(200);
    const consent = f.rows("consents").find((r) => r.purpose === "data_processing")!;
    expect(consent.noticeVersion).toBe("order-notice.hi.v1");
    expect(consent.languageCode).toBe("hi");
  });

  it("detects a same-price version swap between review and submit", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const { fingerprint, start } = await startWithOffer(shopper);
    expect(start.status).toBe(200);

    // Publish schema 2 at the exact same price (0).
    await publishFormVersion(f, {
      key: "dhan_yog_v2",
      version: 2,
      definition: schema2,
    });

    const swapped = await shopper.submit(start.data.ref, { offer: fingerprint });
    expect([swapped.status, swapped.code]).toEqual([409, "offer_changed"]);
    expect(f.rows("orders")).toEqual([]);

    // Reloading offer and starting again replaces the unused cookie and succeeds.
    const next = await startWithOffer(shopper, { replace: start.data.ref });
    expect(next.start.status).toBe(200);
    expect(next.fingerprint).not.toBe(fingerprint);
    expect([...shopper.cookies.keys()]).toHaveLength(1);
    const ok = await shopper.submit(next.start.data.ref, { offer: next.fingerprint });
    expect(ok.status).toBe(200);
    expect(f.rows("orders")).toHaveLength(1);
  });

  it("retries on a concurrent release change and stops when reads stay inconsistent", async () => {
    const f = await checkoutFixture();
    const repo = createConfigurationRepository({ store: f.store });
    const shopper = new Shopper(f);
    const { fingerprint, start } = await startWithOffer(shopper);
    expect(start.status).toBe(200);

    const isHeadQuery = (
      table: string,
      query: { filters?: readonly { field: string; value?: unknown }[] },
    ) =>
      table === "settings" &&
      query.filters?.some((flt) => flt.field === "settingKey" && flt.value === "config.activation");

    let activationReads = 0;
    const unstable: RowStore = {
      get: (table, id) => f.store.get(table, id),
      list: async (table, query) => {
        if (isHeadQuery(table, query)) {
          activationReads += 1;
          if (activationReads === 2) {
            // Simulate a concurrent unrelated release change before the final head check.
            const draft = await reviewed(repo, "site.notice", "Concurrent update", {
              isPublic: true,
            });
            await publish(repo, { include: [draft.id] });
          }
        }
        return f.store.list(table, query);
      },
      commit: (ops) => f.store.commit(ops),
    };
    shopper.runtime = f.runtimeFor({ store: unstable });
    const retried = await shopper.submit(start.data.ref, { offer: fingerprint });
    expect(retried.status).toBe(200);
    expect(activationReads).toBeGreaterThanOrEqual(4);

    // Persistently changing head fails closed with 503 unavailable.
    const shopper2 = new Shopper(f, f.runtime);
    const s2 = await startWithOffer(shopper2);
    let flips = 0;
    const alwaysChanging: RowStore = {
      get: (table, id) => f.store.get(table, id),
      list: async (table, query) => {
        if (isHeadQuery(table, query)) {
          flips += 1;
          if (flips % 2 === 0) {
            const draft = await reviewed(repo, "site.notice", `Concurrent update ${flips}`, {
              isPublic: true,
            });
            await publish(repo, { include: [draft.id] });
          }
        }
        return f.store.list(table, query);
      },
      commit: (ops) => f.store.commit(ops),
    };
    shopper2.runtime = f.runtimeFor({ store: alwaysChanging });
    const failed = await shopper2.submit(s2.start.data.ref, { offer: s2.fingerprint });
    expect([failed.status, failed.code]).toEqual([503, "unavailable"]);
  });

  it("refuses forged hidden/disallowed fields for restricted schema 2 forms", async () => {
    const f = await checkoutFixture();
    const selfOnlyExact = modifiedV2((copy) => {
      copy.fields = copy.fields
        .filter(
          (fld) => !["subject_name", "time_margin", "delivery_email", "email"].includes(fld.key),
        )
        .map((fld) => {
          if (fld.key === "relation") return { ...fld, options: ["self"] };
          if (fld.key === "time_precision") return { ...fld, options: ["exact"] };
          return fld;
        });
    });
    await publishFormVersion(f, {
      key: "self_exact_only",
      version: 2,
      definition: selfOnlyExact,
      emailOptional: true,
    });

    const shopper = new Shopper(f);
    const { offer, fingerprint, start } = await startWithOffer(shopper);
    expect(offer.emailOffered).toBe(false);
    expect(offer.time).toEqual({ precisions: ["exact"], margins: [] });

    // Non-self relation refused.
    expect(
      (
        await shopper.submit(start.data.ref, {
          offer: fingerprint,
          subject: { ...details().subject, relation: "spouse", name: "Madeup Spouse" },
        })
      ).code,
    ).toBe("invalid_request");

    // Approximate time refused.
    expect(
      (
        await shopper.submit(start.data.ref, {
          offer: fingerprint,
          subject: { ...details().subject, timePrecision: "approximate", marginMinutes: 15 },
        })
      ).code,
    ).toBe("invalid_request");

    // Email choice refused even though global policy allows email.
    expect(
      (
        await shopper.submit(start.data.ref, {
          offer: fingerprint,
          choices: { ...details().choices, delivery_email: true },
          buyer: { ...details().buyer, email: "madeup@example.com" },
        })
      ).code,
    ).toBe("invalid_request");

    // Valid submission succeeds and discards nothing needed.
    const ok = await shopper.submit(start.data.ref, { offer: fingerprint });
    expect(ok.status).toBe(200);
    expect(f.rows("consents").some((r) => r.purpose === "delivery_email")).toBe(false);
  });

  it("replays committed v2 orders before expiry, limits, rollback or notice change", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const { fingerprint, start } = await startWithOffer(shopper);
    const payload = details({ offer: fingerprint });

    const first = await shopper.submit(start.data.ref, payload);
    expect(first.status).toBe(200);
    const snapshot = String(f.rows("orders")[0]!.snapshotJson);
    expect(snapshot).not.toMatch(/Madeup|9000000001|1990-01-02|1275339/);

    // Advance past 2-hour checkout window, pause ordering and publish a new notice.
    f.clock.advanceSeconds(3 * 3600);
    const repo = createConfigurationRepository({ store: f.store });
    const words = wordsFor("order-notice");
    (words.en as { title: string }).title = "Updated notice";
    await publish(repo, { pages: [await approvedNotice(f.store, "order-notice", words)] });
    await repo.setFlag(
      { flagKey: "ordering.enabled", scope: "global", scopeId: "*", isEnabled: false },
      { expectedRev: 0, actorId: OWNER },
    );

    // Identical retry still succeeds with the same order and one job.
    const replay = await shopper.submit(start.data.ref, payload);
    expect(replay.status).toBe(200);
    expect(replay.data.orderNumber).toBe(first.data.orderNumber);
    expect(f.rows("orders")).toHaveLength(1);
    expect(f.rows("jobs")).toHaveLength(1);

    // Changed request on the same key gets 409 already_ordered.
    const changed = await shopper.submit(start.data.ref, {
      ...payload,
      offer: "f".repeat(64),
    });
    expect([changed.status, changed.code]).toEqual([409, "already_ordered"]);

    // Changed placeId or birthDate also conflicts.
    const changedTown = await shopper.submit(start.data.ref, {
      ...payload,
      subject: { ...payload.subject, placeId: "1261481" },
    });
    expect([changedTown.status, changedTown.code]).toEqual([409, "already_ordered"]);

    // Revoking the order blocks replay.
    const oldCookies = new Map(shopper.cookies);
    await shopper.call("POST orders/[ref]/forget", start.data.ref);
    for (const [name, value] of oldCookies) shopper.cookies.set(name, value);
    expect((await shopper.submit(start.data.ref, payload)).code).toBe("order_unavailable");
  });

  it("handles lost commit acknowledgement and concurrent identical submits", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const { fingerprint, start } = await startWithOffer(shopper);
    const payload = details({ offer: fingerprint });

    let injected = false;
    const flaky: RowStore = {
      get: (table, id) => f.store.get(table, id),
      list: (table, query) => f.store.list(table, query),
      commit: async (ops) => {
        await f.store.commit(ops);
        const savesOrder = ops.some((op) => op.kind === "create" && op.table === "orders");
        if (savesOrder && !injected) {
          injected = true;
          throw new StoreError("unknown_outcome", "lost ack");
        }
      },
    };
    shopper.runtime = f.runtimeFor({ store: flaky });
    const recovered = await shopper.submit(start.data.ref, payload);
    expect(recovered.status).toBe(200);
    expect(injected).toBe(true);
    expect(f.rows("orders")).toHaveLength(1);
    expect(f.rows("jobs")).toHaveLength(1);

    // Concurrent identical submits create one order and one job.
    const shopper2 = new Shopper(f, f.runtime);
    const s2 = await startWithOffer(shopper2);
    const p2 = details({ offer: s2.fingerprint });
    const [a, b] = await Promise.all([
      shopper2.submit(s2.start.data.ref, p2),
      shopper2.submit(s2.start.data.ref, p2),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.data.orderNumber).toBe(b.data.orderNumber);
    expect(f.rows("orders")).toHaveLength(2);
    expect(f.rows("jobs")).toHaveLength(2);
  });

  it("rejects an unsent legacy v1 cookie with offer_changed", async () => {
    const f = await checkoutFixture();
    const ref = f.runtime.ids.randomHex(16);
    const header = checkoutCookieHeader(f.runtime, {
      ref,
      secret: f.runtime.ids.randomHex(32),
      productId: SYNTHETIC_PRODUCT_ID,
      startedAt: f.clock.nowMs(),
      version: 1,
    });
    const shopper = new Shopper(f);
    const pair = header.split(";")[0]!;
    shopper.cookies.set(cookieName("simulated", ref), pair.slice(pair.indexOf("=") + 1));

    const res = await shopper.submit(ref);
    expect([res.status, res.code]).toEqual([409, "offer_changed"]);
    expect(f.rows("orders")).toEqual([]);
  });

  it("replays an existing legacy v1 order even if its town is no longer listed", async () => {
    const f = await checkoutFixture();
    const ref = f.runtime.ids.randomHex(16);
    const secret = f.runtime.ids.randomHex(32);
    const secrets = checkoutSecrets(secret);
    const { orderId, customerId, birthProfileId } = guestRowIds(secrets.orderKey);
    const goneTownId = "9999999";
    const legacyDigest = keyedDigest(
      secrets.requestKey,
      "request",
      canonicalJson({
        productId: SYNTHETIC_PRODUCT_ID,
        language: "en",
        buyer: { name: "Madeup Buyer", phone: "+919000000001" },
        subject: {
          relation: "self",
          name: "Madeup Buyer",
          birthDate: "1990-01-02",
          timePrecision: "exact",
          birthTime: "03:04",
          place: { townId: goneTownId, clock: null },
        },
        choices: { data_processing: true, delivery_whatsapp: false, profile_saving: false },
      }),
    );

    const orders = createConfiguredOrders({
      store: scopedStore(f.store, "guest_checkout"),
      content: scopedStore(f.store, "content_reader"),
      clock: f.clock,
      idSource: f.runtime.ids,
    });
    const created = await orders.create({
      idempotencyKey: secrets.orderKey,
      productId: SYNTHETIC_PRODUCT_ID,
      languageCode: "en",
      requestDigest: legacyDigest,
      related: {
        customerId,
        birthProfileId,
        rows: (placedAt) => [
          ...buildGuestRows({
            orderKey: secrets.orderKey,
            languageCode: "en",
            noticeVersion: "order-notice.v1",
            noticeLanguage: "en",
            placedAt,
            keys: f.keys,
            details: {
              buyer: { name: "Madeup Buyer", phone: "+919000000001" },
              subject: {
                relation: "self",
                name: "Madeup Buyer",
                birthDate: "1990-01-02",
                timePrecision: "exact",
                birthTime: "03:04",
                place: {
                  form: 2,
                  townId: goneTownId,
                  name: "Gone Town",
                  district: "Gone",
                  state: "Gone",
                  country: "IN",
                  near: "",
                  latitude: 19.07,
                  longitude: 72.88,
                  zone: "Asia/Kolkata",
                  townsVersion: "1",
                  clock: null,
                  offsetSeconds: 19800,
                  offsetStatus: "sure",
                  doubt: null,
                  clockVersion: "1",
                },
              },
              choices: { data_processing: true, delivery_whatsapp: false, profile_saving: false },
            },
          }),
          guestTokenRow({
            rowId: rowIdFrom("tok_", `${secrets.orderKey}:token`),
            rawToken: secrets.token,
            pepper: tokenPepper(f.runtime),
            orderId,
            maxUses: 100,
            expiresAt: addSecondsIso(placedAt, GUEST_ACCESS_SECONDS),
          }),
        ],
      },
    });

    const header = checkoutCookieHeader(f.runtime, {
      ref,
      secret,
      productId: SYNTHETIC_PRODUCT_ID,
      startedAt: f.clock.nowMs(),
      version: 1,
    });
    const shopper = new Shopper(f);
    const pair = header.split(";")[0]!;
    shopper.cookies.set(cookieName("simulated", ref), pair.slice(pair.indexOf("=") + 1));

    const payload = details({
      subject: { ...details().subject, placeId: goneTownId },
    });
    const replayed = await shopper.submit(ref, payload);
    expect(replayed.status).toBe(200);
    expect(replayed.data.orderNumber).toBe(created.order.orderNumber);

    const changed = await shopper.submit(ref, {
      ...payload,
      subject: { ...payload.subject, birthDate: "1991-01-02" },
    });
    expect([changed.status, changed.code]).toEqual([409, "already_ordered"]);
  });
});

it("requires the reviewed fingerprint outside the explicit synthetic builder", async () => {
  const fixture = await checkoutFixture();
  const shopper = new Shopper(fixture, { ...fixture.runtime, fixtureStart: false });
  expect((await shopper.start()).code).toBe("offer_changed");
  expect(shopper.cookies.size).toBe(0);
});
