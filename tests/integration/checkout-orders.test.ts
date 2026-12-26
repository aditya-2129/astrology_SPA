/** Placing guest orders: no sign-in, no duplicates, nothing revealed about a number. */
import { describe, expect, it } from "vitest";
import { ORDER_LIMITS, digest } from "@arthaveda/core";
import { ORDER_NOTICES } from "@arthaveda/checkout";
import { MemoryRowStore, type CommitFault, type RowStore } from "@arthaveda/database";
import {
  KNOWN_NUMBER,
  MUMBAI,
  OTHER_NUMBER,
  PERSONAL_TABLES,
  Shopper,
  checkoutFixture,
  details,
  recording,
  type CheckoutFixture,
} from "./checkout-fixture.ts";
import { parseSubmission } from "../../packages/checkout/src/input.ts";
import { whatWasChosen } from "../../packages/checkout/src/services/place-order.ts";
import { publish, reviewed } from "./config-fixture.ts";
import { OWNER, SET, contentOf } from "./content-store-fixture.ts";
import { PUBLISHED } from "./published-fixture.ts";

const ORDER_TABLES = ["orders", "jobs", "access_tokens", ...PERSONAL_TABLES];
const counts = (f: CheckoutFixture) => ORDER_TABLES.map((t) => f.rows(t).length);
const EMPTY = [0, 0, 0, 0, 0, 0];

const family = {
  subject: {
    relation: "parent" as const,
    name: "Madeup Parent",
    birthDate: "1961-02-03",
    timePrecision: "approximate" as const,
    birthTime: "05:06",
    marginMinutes: 5 as const,
    placeId: MUMBAI,
  },
};

describe("ordering without an account (A)", () => {
  it("places an order for oneself and shows it (A-01)", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const started = await shopper.start();
    expect(started.data).toEqual({
      ref: expect.stringMatching(/^[0-9a-f]{32}$/),
      submitBy: "2026-12-23T14:00:00.000Z",
      recent: null,
    });
    // Starting saves nothing.
    expect(counts(f)).toEqual(EMPTY);
    const placed = await shopper.submit(started.data.ref);
    expect(placed.status).toBe(200);
    expect(placed.data).toEqual({
      ref: started.data.ref,
      orderNumber: expect.stringMatching(/^AV-S-[0-9A-F]{12}$/),
      status: "received",
    });
    expect(counts(f)).toEqual([1, 1, 1, 1, 1, 3]);
    expect((await shopper.view(started.data.ref)).data).toEqual({
      orderNumber: placed.data.orderNumber,
      product: "Birth report",
      language: "English",
      placedAt: "2026-12-23T12:00:00.000Z",
      status: "received",
      canCancel: true,
      hasReport: false,
    });
    expect(f.rows("customers")[0]).toMatchObject({ status: "provisional" });
    expect(f.rows("customers")[0]).not.toHaveProperty("authUserId");
    expect(f.rows("customers")[0]).not.toHaveProperty("phoneVerifiedAt");
  });

  it("reads the settings once for a form, however many languages are offered", async () => {
    const f = await checkoutFixture();
    const { steps, store } = recording(f.store);
    await new Shopper(f, f.runtimeFor({ store })).start();
    for (const table of ["feature_flags", "languages", "service_providers"]) {
      expect(steps.filter((step) => step === `list ${table} `)).toHaveLength(1);
    }
    // The three definitions and the texts are read once too.
    expect(steps.length).toBeLessThan(40);
  });

  it("closes the form while a text that every report needs is withdrawn", async () => {
    const f = await checkoutFixture();
    const { owner } = contentOf(f.store);
    const [first, second] = [new Shopper(f), new Shopper(f)];
    const { ref } = (await first.start()).data;
    expect((await first.submit(ref)).status).toBe(200);
    expect(JSON.parse(String(f.rows("orders")[0]!.snapshotJson))).toMatchObject({
      content: { set: SET, release: 1 },
      definitions: PUBLISHED.definitions.pins,
    });
    const open = (await second.start()).data;
    for (const item of await owner.listItems()) {
      if (item.key !== "frame.about") continue;
      const { id, rev } = item;
      await owner.withdraw({ id, expectedRev: rev, reason: "wrong", actorId: OWNER });
    }
    // Refused before the form, and for a form that was already open. No attempt is counted.
    const before = JSON.stringify(f.rows("usage_counters"));
    expect(await new Shopper(f).start()).toMatchObject({ status: 503, code: "ordering_paused" });
    expect(await second.submit(open.ref)).toMatchObject({ status: 503, code: "ordering_paused" });
    expect(JSON.stringify(f.rows("usage_counters"))).toBe(before);
    expect(f.rows("orders")).toHaveLength(1);
    // The order from before is still there, also when it is sent again.
    expect((await first.submit(ref)).status).toBe(200);
  });

  it("keeps buyer and family member apart (B-02)", async () => {
    const f = await checkoutFixture();
    await new Shopper(f).order(family);
    const [customer] = f.rows("customers");
    const [profile] = f.rows("birth_profiles");
    const open = (table: string, id: string, column: string, value: unknown) =>
      f.keys.cipher.open({ table, rowId: id, column }, String(value));
    expect(open("customers", customer!.$id, "displayNameSealed", customer!.displayNameSealed)).toBe(
      "Madeup Buyer",
    );
    expect(open("customers", customer!.$id, "phoneSealed", customer!.phoneSealed)).toBe(
      `+91${KNOWN_NUMBER}`,
    );
    const subject = open("birth_profiles", profile!.$id, "subjectSealed", profile!.subjectSealed);
    expect(JSON.parse(subject)).toEqual({
      name: "Madeup Parent",
      birthDate: "1961-02-03",
      birthTime: "05:06",
      marginMinutes: 5,
    });
    const place = open("birth_profiles", profile!.$id, "placeSealed", profile!.placeSealed);
    expect(JSON.parse(place)).toMatchObject({
      townId: MUMBAI,
      name: "Mumbai",
      zone: "Asia/Kolkata",
      offsetSeconds: 19_800,
      offsetStatus: "sure",
    });
    // An old offset would tell the years of birth, so the readable columns stay empty.
    expect(profile).not.toHaveProperty("timezoneId");
    expect(profile).not.toHaveProperty("utcOffsetMinutes");
    expect(profile).toMatchObject({ relation: "parent", timePrecision: "approximate" });
  });

  it("refuses an order without the agreement, or with an old notice (A-02)", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const { ref } = (await shopper.start()).data;
    const without = await shopper.submit(ref, {
      choices: { data_processing: false, delivery_whatsapp: true, profile_saving: true },
    });
    expect(without).toMatchObject({ status: 400, code: "invalid_details" });
    expect(without.body.fields).toEqual({ agreement: "missing" });
    const old = await shopper.submit(ref, { noticeVersion: "order-notice.v0" });
    expect(old).toMatchObject({ status: 409, code: "notice_changed" });
    expect(counts(f)).toEqual(EMPTY);
  });

  it("refuses when ordering is off, the product or language is off, or settings fail (A-03)", async () => {
    const off = async (change: (f: CheckoutFixture) => Promise<unknown>) => {
      const f = await checkoutFixture();
      const shopper = new Shopper(f);
      const { ref } = (await shopper.start()).data;
      await change(f);
      const codes = [(await shopper.submit(ref)).code, (await new Shopper(f).start()).code];
      expect(counts(f)).toEqual(EMPTY);
      return codes;
    };
    const set = (table: "feature_flags" | "languages" | "products", match: string, data: object) =>
      off(async (f) => {
        const row = f.rows(table).find((r) => JSON.stringify(r).includes(match))!;
        await f.store.commit([
          { kind: "update", table, rowId: row.$id, data: data as Record<string, string> },
        ]);
      });
    expect(await set("feature_flags", "ordering.enabled", { isEnabled: false })).toEqual([
      "ordering_paused",
      "ordering_paused",
    ]);
    expect(await set("products", "syn-dhan-yog", { status: "paused" })).toEqual([
      "product_unavailable",
      "product_unavailable",
    ]);
    expect(await set("languages", '"en"', { status: "disabled" })).toEqual([
      "invalid_details",
      "ordering_paused",
    ]);

    const unpublished = await checkoutFixture({ store: { publishSeed: false } });
    expect((await new Shopper(unpublished).start()).code).toBe("unavailable");
    expect((await new Shopper(unpublished).start()).status).toBe(503);
    expect(
      (
        await new Shopper(unpublished).call("POST checkout/start", "", {
          body: { product: "nope" },
        })
      ).code,
    ).toBe("product_unavailable");
  });
});

describe("details (B)", () => {
  it("names every problem without repeating what was typed (B-03, B-04)", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const { ref } = (await shopper.start()).data;
    const bad = await shopper.submit(ref, {
      buyer: { name: "a\u202eb", phone: "+14155550100" },
      subject: {
        relation: "parent",
        birthDate: "2020-01-01",
        timePrecision: "exact",
        placeId: "0",
      },
    });
    expect(bad.body.fields).toEqual({
      buyerName: "missing",
      subjectName: "missing",
      phone: "phone_country",
      birthDate: "under_age",
      birthTime: "missing",
      place: "missing",
    });
    expect(JSON.stringify(bad.body)).not.toMatch(/4155|2020|\u202e/);
    expect(counts(f)).toEqual(EMPTY);
  });

  it("refuses unknown fields, wrong types, contradictions and the hidden field", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const { ref } = (await shopper.start()).data;
    const base = { ref, ...details() };
    const bodies: unknown[] = [
      { ...base, extra: 1 },
      { ...base, buyer: { ...base.buyer, role: "owner" } },
      { ...base, subject: { ...base.subject, name: "Someone" } },
      { ...base, subject: { ...base.subject, timePrecision: "unknown" } },
      { ...base, choices: { ...base.choices, marketing: true } },
      { ...base, choices: { ...base.choices, delivery_whatsapp: "yes" } },
      { ...base, website: "http://spam.example" },
      { ...base, ref: "../../admin" },
      [],
      null,
    ];
    for (const body of bodies) {
      const answer = await shopper.call("POST checkout/submit", "", { body });
      expect(answer.code, JSON.stringify(body)).toBe("invalid_request");
    }
    expect(counts(f)).toEqual(EMPTY);
  });

  it("offers email only when the setting is on, and keeps it only when chosen (D-02)", async () => {
    const f = await checkoutFixture();
    const choices = { data_processing: true, delivery_whatsapp: true, profile_saving: true };
    const buyer = { name: "Madeup Buyer", phone: KNOWN_NUMBER, email: "madeup@example.test" };
    const shopper = new Shopper(f);
    const { ref } = (await shopper.start()).data;
    const early = await shopper.submit(ref, {
      buyer,
      choices: { ...choices, delivery_email: true },
    });
    expect(early.code).toBe("invalid_request");

    const live = f.rows("settings").find((r) => r.settingKey === "delivery.policy")!;
    const value = { ...JSON.parse(String(live.valueJson)), emailOptional: true };
    const ready = await reviewed(f.repo, "delivery.policy", value, {
      isPublic: Boolean(live.isPublic),
    });
    await publish(f.repo, { include: [ready.id] });

    await shopper.submit(ref, { buyer, choices: { ...choices, delivery_email: false } });
    expect(f.rows("customers")[0]).not.toHaveProperty("emailSealed");
    await new Shopper(f).order({ buyer, choices: { ...choices, delivery_email: true } });
    expect(f.rows("customers").filter((r) => r.emailSealed)).toHaveLength(1);
    expect(f.rows("consents").filter((r) => r.purpose === "delivery_email")).toHaveLength(2);
  });
});

describe("a number that ordered before (C)", () => {
  it("gets the same answer and causes the same database steps as a new one (C-01)", async () => {
    const run = async (phone: string) => {
      const steps: string[] = [];
      const f = await checkoutFixture({
        wrap: (store) => {
          const recorder = recording(store);
          recorder.steps.push = (...items) => steps.push(...items);
          return recorder.store;
        },
      });
      await new Shopper(f).order(); // KNOWN_NUMBER now has an order
      steps.length = 0;
      const shopper = new Shopper(f);
      const started = await shopper.start();
      const placed = await shopper.submit(started.data.ref, {
        buyer: { name: "Second Buyer", phone },
      });
      const viewed = await shopper.view(started.data.ref);
      const shape = (a: typeof placed) => ({
        status: a.status,
        headers: [...a.headers].map(([k, v]) =>
          k === "set-cookie" ? v.replace(/[0-9a-f]{32}=[^;]+/, "REF=VALUE") : `${k}: ${v}`,
        ),
        keys: Object.keys(a.data),
      });
      return { steps: [...steps], answers: [started, placed, viewed].map(shape) };
    };
    const known = await run(KNOWN_NUMBER);
    const unknown = await run(OTHER_NUMBER);
    expect(known).toEqual(unknown);
    expect(known.steps.length).toBeGreaterThan(5);
    for (const step of known.steps)
      expect(step).not.toMatch(/^(get|list) (customers|birth|consents)/);
  });

  it("leaves every earlier row exactly as it was (C-02)", async () => {
    const f = await checkoutFixture();
    await new Shopper(f).order(family);
    const before = structuredClone(f.store.snapshot().tables);
    await new Shopper(f).order();
    const after = f.store.snapshot().tables;
    for (const [table, rows] of Object.entries(before)) {
      if (table === "usage_counters") continue;
      for (const [id, row] of Object.entries(rows)) expect(after[table]![id]).toEqual(row);
    }
    expect(f.rows("customers")).toHaveLength(2);
    expect(new Set(f.rows("orders").map((o) => o.customerId)).size).toBe(2);
  });

  it("gives a stranger with the number nothing from the earlier order (C-04)", async () => {
    const f = await checkoutFixture();
    const first = new Shopper(f);
    const ref = await first.order(family);
    const { orderNumber } = (await first.view(ref)).data;
    const stranger = new Shopper(f, f.runtimeFor({ address: "198.51.100.9" }));
    const seen: unknown[] = [];
    for (let i = 0; i < 9; i += 1) {
      const started = await stranger.start();
      seen.push(started.body, (await stranger.submit(started.data.ref)).body);
    }
    const text = JSON.stringify(seen);
    for (const secret of [orderNumber, "Madeup Parent", "Madeup Village", ref]) {
      expect(text).not.toContain(secret);
    }
  });

  it("stores and logs nothing readable (C-05)", async () => {
    const f = await checkoutFixture();
    await new Shopper(f).order(family);
    await new Shopper(f).submit("0".repeat(32));
    const text = JSON.stringify(f.store.snapshot()) + f.logs.join();
    for (const value of [
      "Madeup",
      KNOWN_NUMBER,
      "1961-02-03",
      "203.0.113.7",
      digest(`+91${KNOWN_NUMBER}`),
      digest(KNOWN_NUMBER),
      digest("1961-02-03"),
    ]) {
      expect(text).not.toContain(value);
    }
  });
});

describe("one checkout, one order (F)", () => {
  it("makes one of everything from ten requests at once (F-01)", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const { ref } = (await shopper.start()).data;
    const answers = await Promise.all(Array.from({ length: 10 }, () => shopper.submit(ref)));
    expect(new Set(answers.map((a) => JSON.stringify(a.body))).size).toBe(1);
    expect(answers[0]!.status).toBe(200);
    expect(counts(f)).toEqual([1, 1, 1, 1, 1, 3]);
  });

  it("saves all or nothing at every point of failure, and a retry gives one order (F-02)", async () => {
    const phases: CommitFault["phase"][] = [
      "before",
      "during_unapplied",
      "during_applied",
      "after_applied",
    ];
    for (const phase of phases) {
      // Commits: four counters created, one increment, then the order.
      for (const commitNumber of [1, 5, 6]) {
        const f = await checkoutFixture();
        const faulty = new MemoryRowStore({ faultPlan: [{ commitNumber, phase }] });
        faulty.loadSnapshot(f.store.snapshot());
        const shopper = new Shopper(f, f.runtimeFor({ store: faulty }));
        const { ref } = (await shopper.start()).data;
        const table = (name: string) => Object.keys(faulty.snapshot().tables[name] ?? {}).length;
        const first = await shopper.submit(ref);
        const now = ORDER_TABLES.map(table);
        expect([EMPTY, [1, 1, 1, 1, 1, 3]], `${phase} ${commitNumber}`).toContainEqual(now);
        if (first.code) {
          expect(["unavailable", "unknown_outcome"]).toContain(first.code);
          expect(first.status).toBe(503);
        }
        const again = await shopper.submit(ref);
        expect(again.status, `${phase} ${commitNumber}`).toBe(200);
        expect(ORDER_TABLES.map(table)).toEqual([1, 1, 1, 1, 1, 3]);
        expect((await shopper.view(ref)).data.orderNumber).toBe(again.data.orderNumber);
      }
    }
  });

  it("says so when the result stays unknown, and the same press then finds the order", async () => {
    const f = await checkoutFixture();
    let lost = true;
    const store: RowStore = {
      get: (t, id) => f.store.get(t, id),
      list: (t, q) => f.store.list(t, q),
      commit: async (ops) => {
        if (lost && ops.some((o) => o.table === "orders")) {
          throw new (await import("@arthaveda/core")).StoreError("unknown_outcome", "lost");
        }
        return f.store.commit(ops);
      },
    };
    const shopper = new Shopper(f, f.runtimeFor({ store }));
    const { ref } = (await shopper.start()).data;
    expect((await shopper.submit(ref)).code).toBe("unknown_outcome");
    lost = false;
    expect((await shopper.submit(ref)).status).toBe(200);
    expect(f.rows("orders")).toHaveLength(1);
  });

  it("refuses changed details for a saved order and changes nothing (F-03)", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const ref = await shopper.order();
    const before = f.store.snapshot();
    const changed = await shopper.submit(ref, family);
    expect(changed).toMatchObject({ status: 409, code: "already_ordered" });
    // Another way of writing the same number is the same order.
    const same = await shopper.submit(ref, {
      buyer: { name: " Madeup  Buyer ", phone: `+91 90000-00001` },
    });
    expect(same.status).toBe(200);
    expect(f.store.snapshot()).toEqual(before);
  });

  it("a repeat still fits after our town list or clock data changed", () => {
    const { details: chosen } = parseSubmission(
      { ref: "0".repeat(32), ...details(family) },
      Date.parse("2026-12-24T12:00:00.000Z"),
    );
    const { subject } = chosen;
    const later = (place: object) =>
      whatWasChosen({ ...chosen, subject: { ...subject, place: { ...subject.place, ...place } } });
    const before = whatWasChosen(chosen);
    const versions = { townsVersion: "later", clockVersion: "later", latitude: 1, name: "Other" };
    expect(later(versions)).toEqual(before);
    expect(later({ townId: "1" })).not.toEqual(before);
    expect(later({ clock: "second" })).not.toEqual(before);
  });

  it("offers a recent order from this browser only (F-04)", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const ref = await shopper.order();
    const { orderNumber } = (await shopper.view(ref)).data;
    expect((await shopper.start()).data.recent).toEqual({ ref, orderNumber });
    expect((await new Shopper(f).start()).data.recent).toBeNull();
    f.clock.advanceSeconds(24 * 60 * 60);
    expect((await shopper.start()).data.recent).toBeNull();
  });

  it("returns the original order after the settings changed (F-05)", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const { ref } = (await shopper.start()).data;
    const first = await shopper.submit(ref);
    const flag = f.rows("feature_flags").find((r) => r.flagKey === "ordering.enabled")!;
    await f.store.commit([
      { kind: "update", table: "feature_flags", rowId: flag.$id, data: { isEnabled: false } },
    ]);
    f.clock.advanceSeconds(3 * 60 * 60);
    expect((await shopper.submit(ref)).data).toEqual(first.data);
  });

  it("needs the form sent within two hours", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const { ref } = (await shopper.start()).data;
    f.clock.advanceSeconds(2 * 60 * 60 - 1);
    const { ref: later } = (await shopper.start()).data;
    f.clock.advanceSeconds(1);
    expect((await shopper.submit(ref)).code).toBe("checkout_expired");
    expect((await shopper.submit(later)).status).toBe(200);
    expect((await new Shopper(f).submit(later)).code).toBe("checkout_expired");
  });

  it("limits one address, everyone together, and stops without counters (F-06)", async () => {
    const f = await checkoutFixture();
    const orderFrom = async (address: string) => {
      const shopper = new Shopper(f, f.runtimeFor({ address }));
      const { ref } = (await shopper.start()).data;
      return shopper.submit(ref);
    };
    const same = await Promise.all(Array.from({ length: 12 }, () => orderFrom("203.0.113.7")));
    const refused = same.filter((a) => a.code);
    expect(refused).toHaveLength(12 - ORDER_LIMITS.addressHour.max);
    for (const answer of refused) {
      expect(answer).toMatchObject({ status: 429, code: "busy" });
      expect(Number(answer.headers.get("retry-after"))).toBeGreaterThan(0);
    }
    for (let i = 0; i < ORDER_LIMITS.everyoneHour.max - ORDER_LIMITS.addressHour.max; i += 1) {
      expect((await orderFrom(`198.51.100.${i}`)).status).toBe(200);
    }
    expect((await orderFrom("192.0.2.1")).code).toBe("busy");
    expect(f.rows("orders")).toHaveLength(ORDER_LIMITS.everyoneHour.max);

    const g = await checkoutFixture();
    const broken: RowStore = {
      get: (t, id) =>
        t === "usage_counters" ? Promise.reject(new Error("down")) : g.store.get(t, id),
      list: (t, q) => g.store.list(t, q),
      commit: (ops) => g.store.commit(ops),
    };
    const shopper = new Shopper(g, g.runtimeFor({ store: broken }));
    const { ref } = (await shopper.start()).data;
    expect((await shopper.submit(ref)).code).toBe("unavailable");
    expect(g.rows("orders")).toHaveLength(0);
  });
});

describe("the notice", () => {
  it("never changes a released version", () => {
    // A new text needs a new version. Do not update this value for the same one.
    expect(ORDER_NOTICES.en.version).toBe("order-notice.v1");
    expect(digest(JSON.stringify(ORDER_NOTICES.en))).toBe(
      "61d19adedfcadf5dad7283035783e05af3eba058cd9b307b8b02847369577661",
    );
    expect(ORDER_NOTICES.hi.version).toBe("order-notice.hi.v1");
    expect(digest(JSON.stringify(ORDER_NOTICES.hi))).toMatchInlineSnapshot(
      `"73423ad8b6e135232ea871811ca748c01aba096c37321110121a1770810cc55f"`,
    );
  });

  it("is kept in the version and language that the page showed", async () => {
    const f = await checkoutFixture();
    const reader = new Shopper(f);
    reader.cookies.set("av_lang", "hi");
    const { ref } = (await reader.start()).data;
    const shown = ORDER_NOTICES.hi.version;
    // Meanwhile another tab changed the language back. What was read still counts.
    reader.cookies.set("av_lang", "en");
    expect((await reader.submit(ref, { noticeVersion: shown })).status).toBe(200);
    const kept = () =>
      f.rows("consents").map((row) => [row.decision, row.noticeVersion, row.languageCode]);
    expect(new Set(kept().map((row) => row.slice(1).join()))).toEqual(new Set([`${shown},hi`]));
    const before = kept();
    expect((await reader.view(ref)).data.product).toBe("Birth report");
    reader.cookies.set("av_lang", "hi");
    expect((await reader.view(ref)).data.product).toBe("जन्म कुंडली रिपोर्ट");
    // Cancelling adds rows and changes none.
    const cancelled = await reader.call("POST orders/[ref]/cancel", ref, {
      body: { confirm: true },
    });
    expect(cancelled.status).toBe(200);
    expect(kept()).toEqual(expect.arrayContaining(before));
    expect(kept().filter(([decision]) => decision === "granted")).toEqual(
      before.filter(([decision]) => decision === "granted"),
    );
  });
});
