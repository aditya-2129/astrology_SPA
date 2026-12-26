/** Who can open a saved report on the website, and what the owner can decide. No network. */
import { describe, expect, it } from "vitest";
import { StoreError, createLogger } from "@arthaveda/core";
import { createSimulatedSender } from "@arthaveda/astrology";
import { accountPage, accountReportPage } from "@arthaveda/accounts";
import type { ReportDetail, ReportEntry, ReportList } from "@arthaveda/admin/contract";
import { createCheckoutRuntime, myOrderPage, myReportPage } from "@arthaveda/checkout";
import type { MemoryRowStore, PersonalKeys, RowStore } from "@arthaveda/database";
import type { Clock } from "@arthaveda/core";
import { handleDeliveryRequest } from "../../functions/delivery-engine/src/handler.ts";
import { handleReportRequest } from "../../functions/report-engine/src/handler.ts";
import { Customer, accountsFixture } from "./accounts-fixture.ts";
import {
  Browser,
  KEYS,
  adminFixture,
  signedIn,
  type AdminFixture,
  type AdminFixtureOptions,
} from "./admin-fixture.ts";
import { ORIGIN, Shopper, details } from "./checkout-fixture.ts";
import { OWNER, SET, contentOf } from "./content-store-fixture.ts";
import { publishNotices } from "./notices-fixture.ts";
import { filesOf, quickPdf } from "./pdf-fixture.ts";

/** Made up. The first goes out by itself, the second has too much near a border. */
const CLEAR = "10:47";
const CLOSE = "04:47";
const PERSON = "Madeup Person";
type World = { store: MemoryRowStore; clock: Clock };

const drain = {
  method: "POST",
  body: JSON.stringify({ version: 1, action: "drain", limit: 5 }),
};
async function make({ store, clock }: World, keys: PersonalKeys = KEYS) {
  const calculation = {
    sender: createSimulatedSender(),
    keys,
    timeoutMs: 40,
    sleep: async () => undefined,
  };
  const logger = createLogger(() => undefined);
  const pdf = { maker: quickPdf(), files: filesOf(store) };
  await handleReportRequest(drain, { store, clock, logger, calculation, pdf });
}
const deliver = ({ store, clock }: World) =>
  handleDeliveryRequest(drain, {
    store,
    clock,
    keys: KEYS,
    files: filesOf(store),
    logger: createLogger(() => undefined),
  });

const born = (birthTime: string) => ({
  buyer: { name: PERSON, phone: "9000000001" },
  subject: { ...details().subject, birthDate: "1987-11-23", birthTime },
});
const headersOf = (shopper: Shopper) =>
  new Headers({
    host: "127.0.0.1:3187",
    cookie: [...shopper.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
  });

describe("a customer", () => {
  it("reads the finished report of their own order, and nobody else does", async () => {
    const f = await accountsFixture();
    const mine = new Customer(f);
    const ref = await mine.order(born(CLEAR));
    const open = (shopper: Shopper, of = ref) => myReportPage(headersOf(shopper), of, f.runtime);
    const orderPage = async () => {
      const page = await myOrderPage(headersOf(mine), ref, f.runtime);
      return page.ok && page.data.hasReport;
    };
    expect(await open(mine)).toMatchObject({ ok: false, code: "no_report" });
    await make(f);
    // Made and approved, but not delivered yet.
    expect(await open(mine)).toMatchObject({ ok: false, code: "no_report" });
    expect(await orderPage()).toBe(false);
    await deliver(f);
    expect(await orderPage()).toBe(true);

    const page = await open(mine);
    if (!page.ok) throw new Error(page.code);
    expect(page.data.subject).toEqual({
      name: PERSON,
      birthDate: "1987-11-23",
      birthTime: CLEAR,
      marginMinutes: null,
      place: "Mumbai, Maharashtra",
    });
    const { report } = page.data;
    expect(report.chapters).toHaveLength(13);
    const said = report.chapters.flatMap((c) => c.blocks.flatMap((b) => b.statements));
    expect(said.length).toBeGreaterThan(10);
    // Nothing of the engine leaves the server.
    expect(said.every((s) => s.origin === null && s.text && s.source && s.tag)).toBe(true);
    const sent = JSON.stringify(page.data);
    expect(sent).not.toMatch(/ord_|rpt_|checksum|micros|leftOut|undefined|planet\.|"dhan\./);
    expect(sent).not.toContain(PERSON.toLowerCase());

    // A stranger with the address, with another order, or with the cookie under another name.
    const stranger = new Shopper(f);
    const missing = await open(stranger, "0".repeat(32));
    expect(missing).toMatchObject({ ok: false, code: "order_unavailable" });
    expect(await open(stranger)).toEqual(missing);
    const theirs = await stranger.order(born(CLEAR));
    expect(await open(stranger)).toEqual(missing);
    const [[name, value]] = [...mine.cookies].filter(([n]) => n.endsWith(ref)) as [
      [string, string],
    ];
    stranger.cookies.set(name.replace(ref, theirs), value);
    expect(await open(stranger, theirs)).toEqual(missing);

    // Gone from this device, also for a copy of the cookie.
    const copy = new Shopper(f);
    copy.cookies.set(name, value);
    expect((await open(copy)).ok).toBe(true);
    await mine.call("POST orders/[ref]/forget", ref);
    expect(await open(copy)).toEqual(missing);
  });

  it("never sees a report that waits, was kept back or was changed", async () => {
    const f = await accountsFixture();
    const mine = new Shopper(f);
    const ref = await mine.order(born(CLOSE));
    const open = () => myReportPage(headersOf(mine), ref, f.runtime);
    await make(f);
    await deliver(f);
    expect(f.rows("orders").at(-1)!.status).toBe("review_hold");
    expect(await open()).toMatchObject({ ok: false, code: "no_report" });

    const second = await mine.order(born(CLEAR));
    await make(f);
    await deliver(f);
    expect(await myReportPage(headersOf(mine), second, f.runtime)).toMatchObject({ ok: true });
    const row = f.rows("reports").at(-1)!;
    await f.store.commit([
      {
        kind: "update",
        table: "reports",
        rowId: row.$id,
        data: { contentChecksum: "0".repeat(64) },
      },
    ]);
    expect(await myReportPage(headersOf(mine), second, f.runtime)).toMatchObject({
      ok: false,
      code: "unavailable",
    });
  });

  it("reads it in the account it was added to, and in no other", async () => {
    const f = await accountsFixture();
    const mine = new Customer(f);
    const ref = await mine.order(born(CLEAR));
    await make(f);
    await deliver(f);
    const { $id: id } = f.rows("orders").at(-1)!;
    const open = (customer: Customer, order = id) =>
      accountReportPage(customer.headers(), order, f.accounts);

    expect(await open(mine)).toMatchObject({ code: "signed_out" });
    await mine.join();
    expect(await open(mine)).toMatchObject({ code: "order_unavailable" });
    await mine.on("POST account/orders/[ref]/link", {}, ref);
    const account = await accountPage(mine.headers(), f.accounts);
    expect(account.ok && account.data.orders).toMatchObject([{ id, hasReport: true }]);
    // The account is enough, without the cookie of the order.
    for (const name of mine.cookies.keys()) if (name.endsWith(ref)) mine.cookies.delete(name);
    const page = await open(mine);
    expect(page.ok && page.data.subject.name).toBe(PERSON);

    const other = new Customer(f, f.accountsFor({ address: "203.0.113.9" }));
    await other.join("9000000002");
    const missing = await open(other, `ord_${"0".repeat(32)}`);
    expect(missing).toMatchObject({ code: "order_unavailable" });
    expect(await open(other)).toEqual(missing);
    expect(await open(other, "../orders")).toEqual(missing);
    await mine.on("POST account/orders/unlink", { order: id });
    expect(await open(mine)).toEqual(missing);
  });
});

async function setup(options: AdminFixtureOptions = {}) {
  const f = await adminFixture({ ...options, store: { forSale: true, ...options.store } });
  await publishNotices(f.store);
  const runtime = createCheckoutRuntime({
    mode: "simulated",
    fixtureStart: true,
    store: f.store,
    keys: KEYS,
    guestSecret: Buffer.alloc(32, 3),
    origin: ORIGIN,
    clock: f.clock,
    logger: createLogger(() => undefined),
  });
  const shopper = new Shopper({ runtime } as never, runtime);
  const order = async (time: string) => {
    const ref = await shopper.order(born(time));
    await make(f);
    const { $id: id } = Object.values(f.store.snapshot().tables.orders!).at(-1)!;
    return { ref, id };
  };
  const read = (ref: string) => myReportPage(headersOf(shopper), ref, runtime);
  return { f, order, read };
}
const list = async (b: Browser) => (await b.call("GET reports")).data as ReportList;
const detail = (b: Browser, id: string, query = "") =>
  b.call("GET reports/[id]", { path: `reports/${id}${query}` });
const dataOf = async (b: Browser, id: string, query = "") =>
  (await detail(b, id, query)).data as ReportDetail;
const decide = (b: Browser, id: string, body: object) =>
  b.call("POST reports/[id]/decide", { path: `reports/${id}/decide`, body });
const remake = (b: Browser, id: string, after = 1) =>
  b.call("POST reports/[id]/remake", { path: `reports/${id}/remake`, body: { after } });
const recorded = (f: AdminFixture) =>
  f
    .auditRows()
    .filter((r) => String(r.actionCode).startsWith("report."))
    .map((r) => `${r.actionCode}:${r.outcome}`);
const approval = { version: 1, decision: "approved" };

describe("the owner", () => {
  it("sees what waits and why, opens it on the record, and approves it once", async () => {
    const { f, order, read } = await setup();
    const { id, ref } = await order(CLOSE);
    const owner = await signedIn(f, "owner");
    const { waiting, others } = await list(owner);
    expect(waiting).toMatchObject([
      { orderId: id, state: "waiting", hasReport: true, isMadeUp: true, language: "en" },
    ] satisfies Partial<ReportEntry>[]);
    expect(waiting[0]!.reason!.meaning).toContain("near a border");
    expect(Date.parse(waiting[0]!.closesOn) - f.clock.nowMs()).toBeGreaterThan(29 * 86_400_000);
    expect(others).toEqual([]);
    expect(recorded(f)).toEqual([]);

    const before = await detail(owner, id);
    const seen = before.data as ReportDetail;
    expect(seen).toMatchObject({
      versions: [{ revision: 1, state: "waiting", isPresent: true }],
      shown: { blocked: [], review: [{ code: "many_on_border" }], textsRelease: 1 },
      decisions: [],
      may: { approve: true, reject: true, remakeAfter: 1 },
    });
    const origins = seen.shown!.view!.chapters.flatMap((c) =>
      c.blocks.flatMap((b) => b.statements.map((s) => s.origin)),
    );
    expect(origins.length).toBe(seen.shown!.statements);
    expect(origins.every((o) => o!.rule && o!.findings.length > 0)).toBe(true);
    expect(origins.filter((o) => o!.isOnBorder).length).toBeGreaterThan(3);
    // Whose report it is stays out, also here.
    expect(JSON.stringify(before.body)).not.toMatch(/Madeup Person|1987-11-23|04:47|Mumbai/);
    expect(recorded(f)).toEqual(["report.opened:success"]);

    const note = "Reads well enough";
    const answer = await decide(owner, id, { ...approval, note });
    expect(answer.data).toEqual({ decision: "approved" });
    // Again, from another tab.
    expect((await decide(owner, id, approval)).code).toBe("stale");
    expect(await dataOf(owner, id)).toMatchObject({
      order: { state: "approved", reason: null },
      decisions: [{ revision: 1, decision: "approved", by: "Made-up owner", note }],
      may: { approve: false, reject: true, remakeAfter: 1 },
    });
    expect(recorded(f)).toContain("report.approved:success");
    expect(JSON.stringify(f.auditRows())).not.toContain(note);
    expect((await read(ref)).ok).toBe(false);
    // First its PDF, then the delivery.
    await make(f);
    await deliver(f);
    expect((await read(ref)).ok).toBe(true);
    expect((await list(owner)).others).toMatchObject([{ orderId: id, state: "delivered" }]);
    expect((await dataOf(owner, id)).may).toEqual({
      approve: false,
      reject: false,
      remakeAfter: null,
      remakePdf: true,
    });
    expect((await decide(owner, id, { version: 1, decision: "rejected" })).code).toBe("stale");
  });

  it("keeps a report back, and then makes a new version that waits again", async () => {
    const { f, order } = await setup();
    const { id } = await order(CLOSE);
    const owner = await signedIn(f, "owner");
    const kept = await decide(owner, id, { version: 1, decision: "rejected" });
    expect(kept.data).toEqual({ decision: "rejected" });
    expect(await dataOf(owner, id)).toMatchObject({
      order: { state: "waiting", reason: { code: "report_rejected" } },
      shown: { state: "kept_back" },
      may: { approve: false, reject: false, remakeAfter: 1 },
    });
    const calls = Object.keys(f.store.snapshot().tables.provider_usage!).length;
    expect((await remake(owner, id)).data).toEqual({ version: 2 });
    expect((await remake(owner, id)).code).toMatch(/^(stale|invalid_transition)$/);
    expect(await dataOf(owner, id)).toMatchObject({
      order: { state: "preparing" },
      may: { approve: false, reject: false, remakeAfter: null },
    });
    await make(f);
    expect(Object.keys(f.store.snapshot().tables.provider_usage!)).toHaveLength(calls);
    const now = await dataOf(owner, id);
    expect(now).toMatchObject({
      versions: [
        { revision: 2, state: "waiting", isPresent: true },
        { revision: 1, state: "replaced", isPresent: false },
      ],
      shown: { revision: 2 },
      may: { approve: true, remakeAfter: 2 },
    });
    // The older one stays readable, and nothing can be decided about it.
    const old = await dataOf(owner, id, "?version=1");
    expect(old).toMatchObject({
      shown: { revision: 1, state: "replaced" },
      may: { approve: false },
    });
    expect(old.shown!.view!.chapters).toHaveLength(13);
    expect((await decide(owner, id, approval)).code).toBe("stale");
    for (const query of ["?version=3", "?version=99"]) {
      expect((await detail(owner, id, query)).code).toBe("not_found");
    }
    for (const query of ["?version=x", "?version=0", "?other=1"]) {
      expect((await detail(owner, id, query)).code).toBe("invalid_request");
    }
  });

  it("sees neither the report nor its notes after the last day, also before the clean-up", async () => {
    const { f, order } = await setup();
    const { id } = await order(CLOSE);
    const owner = await signedIn(f, "owner");
    const note = "Too many open points in the work chapter";
    await decide(owner, id, { version: 1, decision: "rejected", note });
    expect(JSON.stringify(await dataOf(owner, id))).toContain(note);
    const rowId = Object.keys(f.store.snapshot().tables.reports!)[0]!;
    const data = { retainUntil: f.clock.nowIso() };
    await f.store.commit([{ kind: "update", table: "reports", rowId, data }]);
    expect(await dataOf(owner, id)).toMatchObject({ versions: [], shown: null, decisions: [] });
    expect((await detail(owner, id, "?version=1")).code).toBe("not_found");
  });

  it("cannot approve what was withdrawn or changed, and sees why", async () => {
    const { f, order } = await setup();
    const { id } = await order(CLOSE);
    const owner = await signedIn(f, "owner");
    const [first] = (await dataOf(owner, id)).shown!.view!.chapters.flatMap((c) =>
      c.blocks.flatMap((b) => b.statements),
    );
    const { owner: texts } = contentOf(f.store, SET);
    const item = (await texts.listItems()).find((i) => i.key === first!.origin!.rule)!;
    await texts.withdraw({ id: item.id, expectedRev: item.rev, reason: "wrong", actorId: OWNER });
    expect(await dataOf(owner, id)).toMatchObject({
      shown: { blocked: [{ code: "text_withdrawn" }] },
      may: { approve: false, reject: true, remakeAfter: 1 },
    });
    expect((await decide(owner, id, approval)).code).toBe("report_blocked");

    const [row] = Object.values(f.store.snapshot().tables.reports!);
    await f.store.commit([
      { kind: "update", table: "reports", rowId: row!.$id, data: { contentChecksum: "0" } },
    ]);
    expect(await dataOf(owner, id)).toMatchObject({
      shown: { view: null, blocked: [{ code: "report_damaged" }] },
      may: { approve: false },
    });
    expect((await decide(owner, id, approval)).code).toBe("report_blocked");
    expect(recorded(f).filter((r) => r === "report.approved.refused:failed")).toHaveLength(1);
  });

  it("needs the right, a fresh code and an order that has a report", async () => {
    const { f, order } = await setup();
    const { id } = await order(CLOSE);
    for (const role of ["administrator", "content", "support", "analyst"]) {
      const other = await signedIn(f, role);
      expect((await other.call("GET reports")).code, role).toBe("forbidden");
      expect((await detail(other, id)).code, role).toBe("forbidden");
      expect((await decide(other, id, approval)).code, role).toBe("forbidden");
      expect((await remake(other, id)).code, role).toBe("forbidden");
    }
    expect(recorded(f).some((r) => r.startsWith("report.opened"))).toBe(false);
    const owner = await signedIn(f, "owner");
    f.clock.advanceSeconds(11 * 60);
    expect((await detail(owner, id)).ok).toBe(true);
    expect((await decide(owner, id, approval)).code).toBe("fresh_auth_required");
    expect((await remake(owner, id)).code).toBe("fresh_auth_required");
    await owner.confirm("owner");
    for (const body of [
      {},
      { version: 1, decision: "maybe" },
      { ...approval, more: 1 },
      { ...approval, note: "Call 9000000001" },
      { ...approval, note: "x".repeat(501) },
    ]) {
      expect((await decide(owner, id, body)).code).toBe("invalid_request");
    }
    expect((await decide(owner, "ord_nothing", approval)).code).toBe("not_found");
    expect((await detail(owner, "ord_nothing")).code).toBe("not_found");
    expect((await dataOf(owner, id)).may.approve).toBe(true);
  });

  it("opens nothing that cannot be written down, and nothing without the keys", async () => {
    let isFailing = false;
    const { f, order } = await setup({
      wrapStore: (store) => ({
        get: (table, id) => store.get(table, id),
        list: (table, query) => store.list(table, query),
        commit: (operations) => {
          const opens = operations.some(
            (op) => op.kind === "create" && op.data.actionCode === "report.opened",
          );
          if (isFailing && opens) throw new StoreError("unavailable", "Made-up failure");
          return store.commit(operations);
        },
      }),
    });
    const { id } = await order(CLOSE);
    const owner = await signedIn(f, "owner");
    isFailing = true;
    const answer = await detail(owner, id);
    expect(answer).toMatchObject({ code: "unavailable", data: undefined });
    isFailing = false;

    owner.runtime = f.runtimeFor("203.0.113.7", undefined, null);
    expect((await list(owner)).waiting).toHaveLength(1);
    expect((await detail(owner, id)).code).toBe("reports_closed");
    expect((await decide(owner, id, approval)).code).toBe("reports_closed");
  });

  it("finds out what happened when the answer to a decision was lost", async () => {
    let isLost = false;
    const lost = (store: RowStore): RowStore => ({
      get: (table, id) => store.get(table, id),
      list: (table, query) => store.list(table, query),
      commit: async (operations) => {
        await store.commit(operations);
        const decides = operations.some((op) => "table" in op && op.table === "report_reviews");
        if (isLost && decides) throw new StoreError("unknown_outcome", "Made-up silence");
      },
    });
    const { f, order } = await setup({ wrapStore: lost });
    const { id } = await order(CLOSE);
    const owner = await signedIn(f, "owner");
    isLost = true;
    expect((await decide(owner, id, approval)).data).toEqual({ decision: "approved" });
    expect((await dataOf(owner, id)).decisions).toHaveLength(1);
  });
});
