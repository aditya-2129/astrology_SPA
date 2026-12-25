/** Rows of a guest order, and what each checkout identity may touch. Made-up details only. */
import { describe, expect, it } from "vitest";
import { createFieldCipher, createFixedClock, digest, type BirthPlace } from "@arthaveda/core";
import {
  APPROVED_TABLE_IDS,
  MemoryRowStore,
  SERVICE_ACCESS_MATRIX,
  buildGuestRows,
  createConfiguredOrders,
  createTokensRepository,
  guestRowIds,
  guestTokenRow,
  phoneLookup,
  scopedStore,
  type CommitFault,
  type GuestDetails,
  type RowOperation,
  type TableId,
} from "@arthaveda/database";
import { TOWN } from "./astrology-fixture.ts";
import { NOW, fixture, orderInput } from "./config-fixture.ts";

const keys = {
  cipher: createFieldCipher(new Map([[1, Buffer.alloc(32, 1)]])),
  lookupKey: Buffer.alloc(32, 2),
};
const PLACE: BirthPlace = {
  form: 2,
  ...TOWN,
  clock: null,
  offsetSeconds: 19_800,
  offsetStatus: "sure",
  doubt: null,
  clockVersion: "test",
};
const details: GuestDetails = {
  buyer: { name: "Madeup Buyer", phone: "+919000000001", email: "madeup@example.test" },
  subject: {
    relation: "parent",
    name: "Madeup Parent",
    birthDate: "1961-02-03",
    timePrecision: "exact",
    birthTime: "04:05",
    place: PLACE,
  },
  choices: { data_processing: true, delivery_whatsapp: false, profile_saving: true },
};
const ORDER_KEY = "guest-order-key-0000000001";
const rowsFor = (over: Partial<GuestDetails> = {}, orderKey = ORDER_KEY) =>
  buildGuestRows({
    orderKey,
    details: { ...details, ...over },
    languageCode: "en",
    noticeVersion: "order-notice.v1",
    noticeLanguage: "en",
    placedAt: NOW,
    keys,
  });
const dataOf = (rows: RowOperation[], table: string) =>
  rows
    .filter((r) => r.table === table)
    .map((r) => (r as Extract<RowOperation, { kind: "create" }>).data);

describe("rows of a guest order", () => {
  it("records each offered choice, and only those (D-01)", () => {
    const list = dataOf(rowsFor(), "consents");
    expect(list.map((c) => `${c.purpose}:${c.decision}`)).toEqual([
      "data_processing:granted",
      "delivery_whatsapp:denied",
      "profile_saving:granted",
    ]);
    for (const row of list) {
      expect(row).toMatchObject({
        subjectType: "order",
        subjectId: guestRowIds(ORDER_KEY).orderId,
        noticeVersion: "order-notice.v1",
        languageCode: "en",
        source: "web",
        decidedAt: NOW,
      });
    }
    expect(() => rowsFor({ choices: { data_processing: false } })).toThrow("agreement");
    expect(() => rowsFor({ choices: {} })).toThrow("agreement");
  });

  it("stores an email only when an email copy was chosen (D-02)", () => {
    const email = (delivery_email?: boolean) =>
      dataOf(
        rowsFor({
          choices: {
            data_processing: true,
            ...(delivery_email === undefined ? {} : { delivery_email }),
          },
        }),
        "customers",
      )[0]!.emailSealed;
    expect(email()).toBeUndefined();
    expect(email(false)).toBeUndefined();
    expect(email(true)).toMatch(/^s1\.1\./);
  });

  it("gives every personal row an end date, also when saving was chosen (D-03)", () => {
    const rows = rowsFor();
    expect(dataOf(rows, "customers")[0]!.retainUntil).toBe("2027-07-21T12:00:00.000Z");
    expect(dataOf(rows, "birth_profiles")[0]).toMatchObject({
      retainUntil: "2027-07-21T12:00:00.000Z",
      isSaved: false,
    });
  });

  it("holds no readable personal value and no plain digest of one (C-05)", () => {
    const json = JSON.stringify(
      rowsFor({ choices: { data_processing: true, delivery_email: true } }),
    );
    const { buyer, subject } = details;
    const values = [
      buyer.name,
      buyer.phone,
      buyer.phone.slice(3),
      buyer.email!,
      subject.name,
      subject.birthDate,
      subject.birthTime!,
      PLACE.name,
      PLACE.zone,
    ];
    for (const value of values) {
      // Too short to be proof on its own, so a colon time is checked as written.
      expect(json).not.toContain(value === subject.birthTime ? `"${value}"` : value);
      expect(json).not.toContain(digest(value));
      expect(json).not.toContain(Buffer.from(value).toString("base64url"));
    }
    // Equal birth details in two orders do not look equal.
    const other = rowsFor({}, "guest-order-key-0000000002");
    expect(dataOf(other, "birth_profiles")[0]!.inputHash).not.toBe(
      dataOf(rowsFor(), "birth_profiles")[0]!.inputHash,
    );
    expect(phoneLookup(keys, buyer.phone)).not.toBe(digest(buyer.phone));
  });

  it("keeps buyer and subject apart (B-02)", () => {
    const { customerId, birthProfileId } = guestRowIds(ORDER_KEY);
    const [customer] = dataOf(rowsFor(), "customers");
    const [profile] = dataOf(rowsFor(), "birth_profiles");
    const open = (table: string, rowId: string, column: string, value: unknown) =>
      keys.cipher.open({ table, rowId, column }, String(value));
    expect(open("customers", customerId, "displayNameSealed", customer!.displayNameSealed)).toBe(
      "Madeup Buyer",
    );
    expect(
      JSON.parse(open("birth_profiles", birthProfileId, "subjectSealed", profile!.subjectSealed)),
    ).toEqual({
      name: "Madeup Parent",
      birthDate: "1961-02-03",
      birthTime: "04:05",
      marginMinutes: null,
    });
    expect(profile!.customerId).toBe(customerId);
  });

  it("refuses a time that does not fit its precision (B-03)", () => {
    const { birthTime, ...noTime } = details.subject;
    expect(birthTime).toBe("04:05");
    expect(() => rowsFor({ subject: noTime })).toThrow("precision");
    expect(() => rowsFor({ subject: { ...details.subject, timePrecision: "unknown" } })).toThrow(
      "precision",
    );
    expect(() => rowsFor({ subject: { ...noTime, timePrecision: "unknown" } })).not.toThrow();
  });
});

const TOKEN = { rawToken: "a".repeat(64), pepper: "test-pepper" };
const related = () => {
  const { orderId, customerId, birthProfileId } = guestRowIds(ORDER_KEY);
  return {
    customerId,
    birthProfileId,
    rows: () => [
      ...rowsFor(),
      guestTokenRow({
        ...TOKEN,
        rowId: "tok_1",
        orderId,
        maxUses: 100,
        expiresAt: "2027-01-22T12:00:00.000Z",
      }),
    ],
  };
};
const guestOrder = { ...orderInput(ORDER_KEY), requestDigest: "d".repeat(64), related: related() };
const TABLES = ["orders", "jobs", "customers", "birth_profiles", "consents", "access_tokens"];
const counts = (store: MemoryRowStore) => {
  const { tables } = store.snapshot();
  return TABLES.map((t) => Object.keys(tables[t] ?? {}).length);
};

describe("one transaction", () => {
  it("saves the order and everything about it together (F-02)", async () => {
    const { store } = await fixture({ forSale: true });
    const before = store.snapshot();
    const phases: CommitFault["phase"][] = [
      "before",
      "during_unapplied",
      "during_applied",
      "after_applied",
    ];
    for (const phase of phases) {
      const faulty = new MemoryRowStore({
        now: () => NOW,
        faultPlan: [{ commitNumber: 1, phase }],
      });
      faulty.loadSnapshot(before);
      const orders = createConfiguredOrders({
        store: scopedStore(faulty, "guest_checkout"),
        content: scopedStore(faulty, "content_reader"),
        clock: createFixedClock(NOW),
      });
      if (phase === "before") {
        await expect(orders.create(guestOrder)).rejects.toMatchObject({ code: "unavailable" });
        expect(counts(faulty)).toEqual([0, 0, 0, 0, 0, 0]);
      }
      const { order } = await orders.create(guestOrder);
      expect(counts(faulty)).toEqual([1, 1, 1, 1, 3, 1]);
      expect(order).toMatchObject({
        customerId: guestOrder.related.customerId,
        birthProfileId: guestOrder.related.birthProfileId,
      });
      expect((await orders.create(guestOrder)).replayed).toBe(true);
      expect((await orders.existing(guestOrder))?.order.$id).toBe(order.$id);
      await expect(
        orders.existing({ ...guestOrder, requestDigest: "e".repeat(64) }),
      ).rejects.toMatchObject({ code: "idempotency_mismatch" });
      const tokens = createTokensRepository({ store: faulty, clock: createFixedClock(NOW) });
      const use = { ...TOKEN, expectedPurpose: "guest_order" as const };
      expect((await tokens.check(use)).orderId).toBe(order.$id);
      expect((await tokens.check(use)).useCount).toBe(0);
    }
  });

  it("saves nothing when one related row is refused", async () => {
    const { store, orders } = await fixture({ forSale: true });
    const broken = {
      ...guestOrder,
      related: {
        ...related(),
        rows: () => [
          ...rowsFor(),
          { kind: "create", table: "consents", rowId: "con_x", data: {} } as RowOperation,
        ],
      },
    };
    await expect(orders.create(broken)).rejects.toMatchObject({ code: "invalid" });
    expect(counts(store)).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe("store identities (C-03)", () => {
  const row = (table: TableId, kind: "update" | "increment"): RowOperation =>
    kind === "update"
      ? { kind, table, rowId: "x", data: {} }
      : { kind, table, rowId: "x", column: "rev", by: 1, max: 9 };

  it("lets checkout create personal rows and never see or change them", async () => {
    const store = scopedStore(new MemoryRowStore(), "guest_checkout");
    const refused = { code: "forbidden_table" };
    for (const table of ["customers", "birth_profiles", "consents", "jobs"] as const) {
      await expect(store.get(table, "x")).rejects.toMatchObject(refused);
      await expect(store.list(table, {})).rejects.toMatchObject(refused);
    }
    await expect(store.list("orders", {})).rejects.toMatchObject(refused);
    await expect(
      store.list("orders", { filters: [{ field: "customerId", op: "eq", value: "x" }] }),
    ).rejects.toMatchObject(refused);
    await expect(store.get("orders", "x")).resolves.toBeNull();
    for (const table of APPROVED_TABLE_IDS) {
      if (table === "usage_counters") continue;
      for (const kind of ["update", "increment"] as const) {
        await expect(store.commit([row(table, kind)])).rejects.toMatchObject(refused);
      }
    }
  });

  it("finds an access token only by its exact digest", async () => {
    for (const identity of ["guest_checkout", "guest_privacy"] as const) {
      const store = scopedStore(new MemoryRowStore(), identity);
      const list = (field: string, op: "eq" | "gt" | "in", value: string | string[]) =>
        store.list("access_tokens", { filters: [{ field, op, value }] });
      await expect(list("tokenHash", "eq", "abc")).resolves.toEqual([]);
      await expect(store.list("access_tokens", {})).rejects.toThrow("tokenHash");
      await expect(list("tokenHash", "gt", "")).rejects.toThrow("tokenHash");
      await expect(list("tokenHash", "eq", "")).rejects.toThrow("tokenHash");
      await expect(list("tokenHash", "in", ["abc"])).rejects.toThrow("tokenHash");
      await expect(list("orderId", "eq", "x")).rejects.toThrow("tokenHash");
    }
  });

  it("never shows checkout who has admin access", async () => {
    const raw = new MemoryRowStore();
    await raw.commit([
      {
        kind: "create",
        table: "settings",
        rowId: "adm_member",
        data: {
          scope: "system",
          scopeId: "admin",
          settingKey: "admin.member",
          version: 1,
          status: "published",
          valueType: "json",
          valueJson: "{}",
          isPublic: false,
          rev: 0,
          checksum: "c".repeat(64),
        },
      },
    ]);
    const store = scopedStore(raw, "guest_checkout");
    expect(await store.list("settings", {})).toEqual([]);
    await expect(store.get("settings", "adm_member")).rejects.toMatchObject({
      code: "forbidden_table",
    });
  });

  it("keeps configuration and admin tables out of reach of the deletion identities", () => {
    for (const identity of ["guest_privacy", "retention"] as const) {
      const { read, write } = SERVICE_ACCESS_MATRIX[identity];
      for (const table of ["settings", "products", "feature_flags", "usage_counters"] as const) {
        expect([...read, ...write]).not.toContain(table);
      }
    }
    expect(SERVICE_ACCESS_MATRIX.guest_privacy.read).not.toContain("consents");
  });
});
