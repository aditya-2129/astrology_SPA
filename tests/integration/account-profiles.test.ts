/** Self-profile reuse with explicit consent, access checks and rechecks (Phase 15 section 3). */
import { describe, expect, it } from "vitest";
import {
  PROFILE_READ_LIMIT,
  PROFILE_SELECTION_SECONDS,
  createOrderConsentReader,
  isNoticeCoveringReuse,
  type AccountRuntime,
  type ReusableProfilePrefill,
  type ReusableProfilesList,
} from "@arthaveda/accounts";
import {
  createConfigurationRepository,
  createPagesRepository,
  SERVICE_ACCESS_MATRIX,
  scopedStore,
  type RowStore,
} from "@arthaveda/database";
import { getTown, townLabel } from "@arthaveda/places";
import {
  DRAFT_REUSE_NOTICE_VERSIONS,
  ORDER_NOTICE_REUSE_DRAFT,
} from "../fixtures/reuse-notices.ts";
import {
  Customer,
  KNOWN_NUMBER,
  OTHER_NUMBER,
  accountsFixture,
  type AccountsFixture,
} from "./accounts-fixture.ts";
import { MUMBAI, Shopper, details } from "./checkout-fixture.ts";
import { publish } from "./config-fixture.ts";
import { approvedNotice } from "./notices-fixture.ts";

const DAY = 24 * 3600;
const PERSON = "Madeup Reuse Person";
const resolveTown = (townId: string) => {
  const town = getTown(townId);
  return town ? { id: town.id, label: townLabel(town) } : null;
};

function reuseRuntime(
  f: AccountsFixture,
  over: Partial<
    Pick<AccountRuntime, "readOrderConsents" | "resolveTown" | "reuseNoticeVersions">
  > & { readonly address?: string; readonly store?: RowStore } = {},
): AccountRuntime {
  const base = f.accountsFor({
    ...(over.address ? { address: over.address } : {}),
    ...(over.store ? { store: over.store } : {}),
  });
  return {
    ...base,
    readOrderConsents:
      "readOrderConsents" in over ? over.readOrderConsents : createOrderConsentReader(f.store),
    resolveTown: "resolveTown" in over ? over.resolveTown : resolveTown,
    reuseNoticeVersions:
      "reuseNoticeVersions" in over ? over.reuseNoticeVersions : DRAFT_REUSE_NOTICE_VERSIONS,
  };
}

async function publishReuseNotice(f: AccountsFixture) {
  const { key, version } = await approvedNotice(f.store, "order-notice", ORDER_NOTICE_REUSE_DRAFT);
  await publish(createConfigurationRepository({ store: f.store }), { pages: [{ key, version }] });
  return version;
}

async function markCompleted(f: AccountsFixture, orderId: string, closedAt = f.clock.nowIso()) {
  await f.store.commit([
    { kind: "update", table: "orders", rowId: orderId, data: { status: "completed", closedAt } },
  ]);
}

async function placeAndLink(
  f: AccountsFixture,
  c: Customer,
  over: Parameters<Shopper["order"]>[0] = {},
  options: { readonly complete?: boolean; readonly noticeVersion?: string } = {},
) {
  const ref = await c.order({
    noticeVersion: options.noticeVersion ?? "order-notice.v2",
    buyer: { name: PERSON, phone: c.phone },
    subject: {
      relation: "self",
      birthDate: "1990-01-02",
      timePrecision: "approximate",
      birthTime: "03:04",
      marginMinutes: 15,
      placeId: MUMBAI,
    },
    choices: { data_processing: true, delivery_whatsapp: true, profile_saving: true },
    ...over,
  });
  const order = f.rows("orders").at(-1)!;
  const linked = await c.on("POST account/orders/[ref]/link", {}, ref);
  expect(linked.status).toBe(200);
  if (options.complete !== false) await markCompleted(f, order.$id);
  return { ref, order };
}

describe("consent draft fixtures and notice rules", () => {
  it("passes page schema, structure and claim checks for both languages", async () => {
    const f = await accountsFixture();
    const pages = createPagesRepository({ store: scopedStore(f.store, "config_admin") });
    const draft = await pages.createDraft({
      key: "order-notice",
      words: ORDER_NOTICE_REUSE_DRAFT,
      actorId: "made-up-owner",
    });
    const waiting = await pages.submit({
      key: "order-notice",
      version: draft.en.version,
      expectedRev: 0,
    });
    expect(waiting.en.version).toBe(2);
    expect(waiting.en.status).toBe("in_review");
    expect(waiting.hi.status).toBe("in_review");
  });

  it("refuses older v0/v1 notices and language mismatches", () => {
    const allowed = new Set<string>([
      "order-notice.v0",
      "order-notice.v1",
      "order-notice.hi.v1",
      "order-notice.v2",
      "order-notice.hi.v2",
    ]);
    expect(isNoticeCoveringReuse("order-notice.v0", "en", allowed)).toBe(false);
    expect(isNoticeCoveringReuse("order-notice.v1", "en", allowed)).toBe(false);
    expect(isNoticeCoveringReuse("order-notice.hi.v1", "hi", allowed)).toBe(false);
    expect(isNoticeCoveringReuse("order-notice.v2", "hi", allowed)).toBe(false);
    expect(isNoticeCoveringReuse("order-notice.hi.v2", "en", allowed)).toBe(false);
    expect(isNoticeCoveringReuse("account-notice.v2", "en", allowed)).toBe(false);
    expect(isNoticeCoveringReuse("order-notice.v2", "en", new Set())).toBe(false);
    expect(isNoticeCoveringReuse("order-notice.v2", "en", allowed)).toBe(true);
    expect(isNoticeCoveringReuse("order-notice.hi.v2", "hi", allowed)).toBe(true);
  });
});

describe("access matrix and narrow seams", () => {
  it("keeps guest_checkout and account_service unable to read birth profiles or consents", async () => {
    const f = await accountsFixture();
    const guest = scopedStore(f.store, "guest_checkout");
    for (const table of ["customers", "birth_profiles", "consents"] as const) {
      expect(SERVICE_ACCESS_MATRIX.guest_checkout.read).not.toContain(table);
      await expect(guest.get(table, "x")).rejects.toMatchObject({ code: "forbidden_table" });
    }
    const account = scopedStore(f.store, "account_service");
    for (const table of ["birth_profiles", "consents"] as const) {
      expect(SERVICE_ACCESS_MATRIX.account_service.read).not.toContain(table);
      await expect(account.get(table, "x")).rejects.toMatchObject({ code: "forbidden_table" });
    }
    expect(SERVICE_ACCESS_MATRIX.birth_reader).toEqual({
      read: ["birth_profiles"],
      write: [],
      byIdOnly: ["birth_profiles"],
    });
    const birth = scopedStore(f.store, "birth_reader");
    await expect(birth.list("birth_profiles", { limit: 1 })).rejects.toMatchObject({
      code: "forbidden_table",
    });
  });

  it("restricts createOrderConsentReader to valid order IDs and allowed purposes", async () => {
    const f = await accountsFixture();
    const reader = createOrderConsentReader(f.store);
    await expect(reader("../bad", "profile_saving")).rejects.toMatchObject({
      code: "profile_unavailable",
    });
    await expect(
      reader("ord_00000000000000000000000000000000", "marketing" as never),
    ).rejects.toMatchObject({
      code: "profile_unavailable",
    });
  });

  it("fails closed when seams are absent and leaves guest ordering usable", async () => {
    const f = await accountsFixture();
    await publishReuseNotice(f);
    const c = new Customer(f, reuseRuntime(f, { readOrderConsents: undefined }));
    await c.join();
    await placeAndLink(f, c);
    expect((await c.on("GET account/profiles")).code).toBe("unavailable");
    expect((await c.on("POST account/profiles/select", { selection: "a".repeat(32) })).code).toBe(
      "unavailable",
    );
    // Without approved reuse notices, listing returns empty.
    c.accounts = reuseRuntime(f, { reuseNoticeVersions: [] });
    expect((await c.on("GET account/profiles")).data).toEqual({ profiles: [] });
    // Guest ordering works unaffected.
    const guest = new Shopper(f);
    expect(await guest.order({ noticeVersion: "order-notice.v2" })).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe("listing eligible linked self orders", () => {
  it("lists only eligible completed retained self orders without decrypting birth fields", async () => {
    const f = await accountsFixture();
    const c = new Customer(f, reuseRuntime(f));
    await c.join();
    // Place an order under older v1 wording first.
    await placeAndLink(f, c, {}, { noticeVersion: "order-notice.v1" });
    await publishReuseNotice(f);

    // Eligible English v2 self order.
    const { order: eligibleEn } = await placeAndLink(f, c);
    f.clock.advanceSeconds(60);
    // Eligible Hindi v2 notice on an English report (notice language is independent of report).
    c.cookies.set("av_lang", "hi");
    const { order: eligibleHi } = await placeAndLink(
      f,
      c,
      { language: "en" },
      { noticeVersion: "order-notice.hi.v2" },
    );
    c.cookies.set("av_lang", "en");
    // Ineligible: not completed.
    await placeAndLink(f, c, {}, { complete: false });
    // Reuse consent cannot be given on another person's behalf.
    const spouse = { ...details().subject, relation: "spouse" as const, name: "Madeup Spouse" };
    await expect(placeAndLink(f, c, { subject: spouse })).rejects.toThrow("invalid_request");
    await placeAndLink(f, c, {
      subject: spouse,
      choices: { data_processing: true, delivery_whatsapp: true, profile_saving: false },
    });
    // Ineligible: profile_saving denied.
    await placeAndLink(f, c, {
      choices: { data_processing: true, delivery_whatsapp: false, profile_saving: false },
    });
    // Ineligible: unlinked.
    const { order: unlinked } = await placeAndLink(f, c);
    await c.on("POST account/orders/unlink", { order: unlinked.$id });
    // Ineligible: profile_saving withdrawn after grant.
    const { order: withdrawn } = await placeAndLink(f, c);
    await f.store.commit([
      {
        kind: "create",
        table: "consents",
        rowId: "con_withdrawn_saving_test_00000001",
        data: {
          subjectType: "order",
          subjectId: withdrawn.$id,
          purpose: "profile_saving",
          decision: "withdrawn",
          noticeVersion: "order-notice.v2",
          languageCode: "en",
          source: "web",
          decidedAt: f.clock.nowIso(),
        },
      },
    ]);
    // Ineligible: data_processing withdrawn.
    const { order: withdrawnProc } = await placeAndLink(f, c);
    await f.store.commit([
      {
        kind: "create",
        table: "consents",
        rowId: "con_withdrawn_proc_test_000000001",
        data: {
          subjectType: "order",
          subjectId: withdrawnProc.$id,
          purpose: "data_processing",
          decision: "withdrawn",
          noticeVersion: "order-notice.v2",
          languageCode: "en",
          source: "web",
          decidedAt: f.clock.nowIso(),
        },
      },
    ]);

    // Listing must never decrypt birth fields.
    const openCalls: string[] = [];
    const spyingRuntime = reuseRuntime(f);
    const origOpen = spyingRuntime.checkout.keys.cipher.open.bind(
      spyingRuntime.checkout.keys.cipher,
    );
    c.accounts = {
      ...spyingRuntime,
      checkout: {
        ...spyingRuntime.checkout,
        keys: {
          ...spyingRuntime.checkout.keys,
          cipher: {
            ...spyingRuntime.checkout.keys.cipher,
            open: (place, value) => {
              if (place.table === "birth_profiles") openCalls.push(place.column);
              return origOpen(place, value);
            },
          },
        },
      },
    };

    const res = await c.on("GET account/profiles");
    expect(res.status).toBe(200);
    expect(openCalls).toEqual([]);
    const list = res.data as ReusableProfilesList;
    expect(list.profiles.map((p) => p.orderNumber)).toEqual([
      String(eligibleHi.orderNumber),
      String(eligibleEn.orderNumber),
    ]);
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toMatch(/ord_|bpr_|cus_|acc_|1990-01-02|03:04|Mumbai/);
    expect(serialized).not.toContain(PERSON);
    expect(serialized).not.toContain(KNOWN_NUMBER);
  });

  it("isolates two accounts sharing the same phone number and denies guests", async () => {
    const f = await accountsFixture();
    await publishReuseNotice(f);
    const a = new Customer(f, reuseRuntime(f, { address: "198.51.100.1" }));
    const b = new Customer(f, reuseRuntime(f, { address: "198.51.100.2" }));
    const guest = new Customer(f, reuseRuntime(f, { address: "198.51.100.3" }));
    await a.join(KNOWN_NUMBER);
    await b.join(KNOWN_NUMBER);
    await placeAndLink(f, a);

    expect((await guest.on("GET account/profiles")).code).toBe("signed_out");
    const aList = (await a.on("GET account/profiles")).data as ReusableProfilesList;
    const bList = (await b.on("GET account/profiles")).data as ReusableProfilesList;
    expect(aList.profiles).toHaveLength(1);
    expect(bList.profiles).toHaveLength(0);
  });
});

describe("selecting and prefilling a profile", () => {
  it("returns editable prefill fields only, resolves town afresh, and never copies contacts", async () => {
    const f = await accountsFixture();
    await publishReuseNotice(f);
    const c = new Customer(f, reuseRuntime(f));
    await c.join();
    const { order } = await placeAndLink(f, c);

    const list = (await c.on("GET account/profiles")).data as ReusableProfilesList;
    const selection = list.profiles[0]!.selection;
    const res = await c.on("POST account/profiles/select", { selection });
    expect(res.status).toBe(200);
    const prefill = res.data as ReusableProfilePrefill;
    expect(prefill).toEqual({
      relation: "self",
      name: PERSON,
      birthDate: "1990-01-02",
      timePrecision: "approximate",
      birthTime: "03:04",
      marginMinutes: 15,
      town: resolveTown(MUMBAI),
      needsCorrection: [],
    });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(KNOWN_NUMBER);
    expect(text).not.toMatch(
      /email|choices|agreement|latitude|longitude|offsetSeconds|ord_|bpr_|cus_|acc_/,
    );

    // Editing prefilled values and placing a new guest order leaves the source intact.
    const secondRef = await c.order({
      noticeVersion: "order-notice.v2",
      buyer: { name: "Edited Name", phone: OTHER_NUMBER },
      subject: {
        relation: "self",
        birthDate: "1991-02-03",
        timePrecision: "exact",
        birthTime: "06:15",
        placeId: MUMBAI,
      },
      choices: { data_processing: true, delivery_whatsapp: false, profile_saving: false },
    });
    expect(secondRef).toMatch(/^[0-9a-f]{32}$/);
    const reloaded = await f.store.get("orders", order.$id);
    expect(reloaded?.birthProfileId).toBe(order.birthProfileId);
  });

  it("flags obsolete towns for manual correction", async () => {
    const f = await accountsFixture();
    await publishReuseNotice(f);
    const c = new Customer(f, reuseRuntime(f, { resolveTown: () => null }));
    await c.join();
    await placeAndLink(f, c);

    const { profiles } = (await c.on("GET account/profiles")).data as ReusableProfilesList;
    const res = await c.on("POST account/profiles/select", { selection: profiles[0]!.selection });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ town: null, needsCorrection: ["place"] });
  });

  it("refuses forged, cross-session, cross-account, expired, unlinked, revised and erased selections", async () => {
    const f = await accountsFixture();
    await publishReuseNotice(f);
    const c = new Customer(f, reuseRuntime(f, { address: "198.51.100.10" }));
    const code = await c.join(KNOWN_NUMBER);
    const { order } = await placeAndLink(f, c);
    const list = (await c.on("GET account/profiles")).data as ReusableProfilesList;
    const selection = list.profiles[0]!.selection;

    // Malformed / missing / extra fields -> 400.
    expect((await c.on("POST account/profiles/select", {})).code).toBe("invalid_request");
    expect((await c.on("POST account/profiles/select", { selection: "short" })).code).toBe(
      "invalid_request",
    );
    expect((await c.on("POST account/profiles/select", { selection, extra: 1 })).code).toBe(
      "invalid_request",
    );

    // Forged token -> 404 profile_unavailable.
    expect((await c.on("POST account/profiles/select", { selection: "A".repeat(48) })).code).toBe(
      "profile_unavailable",
    );

    // Other account with the same number -> 404 profile_unavailable.
    const other = new Customer(f, reuseRuntime(f, { address: "198.51.100.11" }));
    await other.join(KNOWN_NUMBER);
    expect((await other.on("POST account/profiles/select", { selection })).code).toBe(
      "profile_unavailable",
    );

    // Same account, new session -> old selection bound to old session fails.
    await c.verified(KNOWN_NUMBER);
    expect((await c.recover(code)).data.next).toBe("recovery_code");
    expect((await c.on("POST account/profiles/select", { selection })).code).toBe(
      "profile_unavailable",
    );

    // Fresh selection expires after PROFILE_SELECTION_SECONDS.
    const freshList = (await c.on("GET account/profiles")).data as ReusableProfilesList;
    const freshSel = freshList.profiles[0]!.selection;
    f.clock.advanceSeconds(PROFILE_SELECTION_SECONDS);
    expect((await c.on("POST account/profiles/select", { selection: freshSel })).code).toBe(
      "profile_unavailable",
    );

    // Birth profile revision change between list and select -> refused.
    const revList = (await c.on("GET account/profiles")).data as ReusableProfilesList;
    const revSel = revList.profiles[0]!.selection;
    await f.store.commit([
      {
        kind: "update",
        table: "birth_profiles",
        rowId: String(order.birthProfileId),
        data: { revision: 2 },
      },
    ]);
    expect((await c.on("POST account/profiles/select", { selection: revSel })).code).toBe(
      "profile_unavailable",
    );
    await f.store.commit([
      {
        kind: "update",
        table: "birth_profiles",
        rowId: String(order.birthProfileId),
        data: { revision: 1 },
      },
    ]);

    // Unlink between list and select -> refused.
    const unlinkList = (await c.on("GET account/profiles")).data as ReusableProfilesList;
    await c.on("POST account/orders/unlink", { order: order.$id });
    expect(
      (await c.on("POST account/profiles/select", { selection: unlinkList.profiles[0]!.selection }))
        .code,
    ).toBe("profile_unavailable");
  });

  it("refuses expired retention and erased guest records", async () => {
    const f = await accountsFixture();
    await publishReuseNotice(f);
    const c = new Customer(f, reuseRuntime(f));
    await c.join();
    const { order } = await placeAndLink(f, c);

    // Retention expired after 180 days post completion.
    const list = (await c.on("GET account/profiles")).data as ReusableProfilesList;
    const selection = list.profiles[0]!.selection;
    await f.store.commit([
      {
        kind: "update",
        table: "customers",
        rowId: String(order.customerId),
        data: { status: "anonymised" },
      },
    ]);
    expect((await c.on("POST account/profiles/select", { selection })).code).toBe(
      "profile_unavailable",
    );
    await f.store.commit([
      {
        kind: "update",
        table: "customers",
        rowId: String(order.customerId),
        data: { status: "provisional" },
      },
    ]);
    await markCompleted(f, order.$id, new Date(f.clock.nowMs() - 180 * DAY * 1000).toISOString());
    expect((await c.on("GET account/profiles")).data).toEqual({ profiles: [] });
  });

  it("rechecks link right before returning opened birth fields", async () => {
    const f = await accountsFixture();
    await publishReuseNotice(f);
    const c = new Customer(f, reuseRuntime(f));
    await c.join();
    await placeAndLink(f, c);
    const { profiles } = (await c.on("GET account/profiles")).data as ReusableProfilesList;
    const selection = profiles[0]!.selection;

    let linkReads = 0;
    const store: RowStore = {
      get: async (table, rowId) => {
        if (table === "account_orders") {
          linkReads += 1;
          if (linkReads === 2) {
            await f.store.commit([
              {
                kind: "update",
                table: "account_orders",
                rowId,
                data: { status: "removed", accountId: null },
              },
            ]);
          }
        }
        return f.store.get(table, rowId);
      },
      list: (table, query) => f.store.list(table, query),
      commit: (operations) => f.store.commit(operations),
    };
    c.accounts = reuseRuntime(f, { store });
    const res = await c.on("POST account/profiles/select", { selection });
    expect(linkReads).toBe(2);
    expect(res).toMatchObject({ status: 404, code: "profile_unavailable" });
    expect(JSON.stringify(res.body)).not.toContain(PERSON);
  });

  it("rate-limits explicit profile reads per account without charging guests", async () => {
    const f = await accountsFixture();
    await publishReuseNotice(f);
    const c = new Customer(f, reuseRuntime(f));
    await c.join();
    const guest = new Customer(f, reuseRuntime(f));
    expect((await guest.on("GET account/profiles")).code).toBe("signed_out");
    for (let i = 0; i < PROFILE_READ_LIMIT.max; i += 1) {
      expect((await c.on("GET account/profiles")).status).toBe(200);
    }
    const limited = await c.on("GET account/profiles");
    expect(limited).toMatchObject({ status: 429, code: "busy" });
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});
