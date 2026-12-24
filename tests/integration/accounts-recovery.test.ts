/** Account takeover, recovery, number changes, adding orders, deletion and clean-up. */
import { describe, expect, it } from "vitest";
import { orderAccount } from "@arthaveda/accounts";
import { digest } from "@arthaveda/core";
import { runAccountRetention, runRetention, scopedStore, type RowStore } from "@arthaveda/database";
import {
  ACCOUNT_COOKIE,
  BROWSER_COOKIE,
  Customer,
  KNOWN_NUMBER,
  OTHER_NUMBER,
  accountsFixture,
  type AccountsFixture,
} from "./accounts-fixture.ts";

const HOUR = 3600;
const DAY = 24 * HOUR;
const accountsOf = (f: AccountsFixture) =>
  f.rows("customers").filter((row) => row.status === "verified");
const from = (f: AccountsFixture, n: number) =>
  new Customer(f, f.accountsFor({ address: `198.51.100.${n}` }));

/** An account with one order in it, a remembered browser and its recovery code. */
async function owner() {
  const f = await accountsFixture();
  const c = new Customer(f);
  const code = await c.join();
  await c.remember();
  const ref = await c.order();
  expect((await c.on("POST account/orders/[ref]/link", {}, ref)).status).toBe(200);
  return { f, c, code, ref };
}

describe("the number alone opens nothing old (C-01, C-02)", () => {
  it("gives a tricked customer's attacker, or the next holder of a number, an empty account", async () => {
    const { f, c } = await owner();
    // The attacker's browser started, and the owner of the number sent the message.
    const attacker = await from(f, 1).verified(KNOWN_NUMBER);
    expect((await attacker.finish()).data).toEqual({ next: "choose" });
    expect((await attacker.recover("ABCD-EFGH-JKLM-NPQR-STUV")).code).toBe("code_wrong");
    expect((await attacker.create()).data.next).toBe("recovery_code");
    const seen = (await attacker.account()).data;
    expect(seen).toMatchObject({ orders: [], otherBrowsers: 0, remembered: false });
    expect(seen.sessions).toHaveLength(1);
    // The owner's account did not change and says nothing about it.
    const mine = (await c.account()).data;
    expect(mine.orders).toHaveLength(1);
    expect(mine.sessions).toHaveLength(1);
    expect(accountsOf(f)).toHaveLength(2);
  });

  it("opens the account again in the remembered browser with the same number only", async () => {
    const { f, c } = await owner();
    await c.on("POST account/sign-out", { scope: "here", forget: false });
    await c.verified(OTHER_NUMBER);
    expect((await c.finish()).data).toEqual({ next: "choose" });
    await c.verified();
    expect((await c.finish()).data).toEqual({ next: "account" });
    expect((await c.account()).data.orders).toHaveLength(1);
    // A remembered browser without a message opens nothing.
    const thief = from(f, 2);
    thief.cookies.set(BROWSER_COOKIE, c.cookies.get(BROWSER_COOKIE)!);
    expect((await thief.account()).code).toBe("signed_out");
    // 180 days later it is not remembered any more.
    f.clock.advanceSeconds(180 * DAY);
    await c.verified();
    expect((await c.finish()).data).toEqual({ next: "choose" });
  });

  it("forgets a browser, and the others", async () => {
    const { f, c } = await owner();
    const second = from(f, 3);
    await second.verified();
    second.cookies.set(BROWSER_COOKIE, c.cookies.get(BROWSER_COOKIE)!);
    await second.finish();
    second.cookies.delete(BROWSER_COOKIE);
    await second.remember();
    expect((await c.account()).data).toMatchObject({ remembered: true, otherBrowsers: 1 });
    expect((await c.on("POST account/forget-browser", { scope: "others" })).status).toBe(200);
    expect((await c.account()).data).toMatchObject({ remembered: true, otherBrowsers: 0 });
    expect((await second.account()).data.remembered).toBe(false);
    const copy = new Map(c.cookies);
    await c.on("POST account/sign-out", { scope: "here", forget: true });
    // Only the guest order cookie stays: it is not part of the account.
    expect([...c.cookies.keys()].every((n) => n.startsWith("av_order"))).toBe(true);
    c.cookies.set(BROWSER_COOKIE, copy.get(BROWSER_COOKIE)!);
    await c.verified();
    expect((await c.finish()).data).toEqual({ next: "choose" });
  });

  it("asks for the recovery code when WhatsApp says the person changed (C-06)", async () => {
    const { c, code } = await owner();
    await c.verified(KNOWN_NUMBER, { userId: "IN.somebody-else" });
    expect((await c.finish()).data).toEqual({ next: "choose" });
    expect((await c.recover(code)).data.next).toBe("recovery_code");
    expect((await c.account()).data.orders).toHaveLength(1);
  });
});

describe("recovery code (C-03, C-04)", () => {
  it("opens the account once, gives a new code and ends everything else", async () => {
    const { f, c, code } = await owner();
    const fresh = await from(f, 1).verified();
    const answer = await fresh.recover(code.toLowerCase().replaceAll("-", " "));
    expect(answer.data.next).toBe("recovery_code");
    expect(answer.data.code).not.toBe(code);
    expect((await fresh.account()).data).toMatchObject({ hasRecoveryCode: true, otherBrowsers: 0 });
    expect((await c.account()).code).toBe("signed_out");
    await c.verified();
    expect((await c.finish()).data).toEqual({ next: "choose" });
    expect((await c.recover(code)).code).toBe("code_wrong");
    expect((await c.recover(answer.data.code)).data.next).toBe("recovery_code");
  });

  it("works once when used in two browsers at the same moment", async () => {
    const { f, code } = await owner();
    const [a, b] = [await from(f, 1).verified(), await from(f, 2).verified()];
    const answers = await Promise.all([a.recover(code), b.recover(code)]);
    expect(answers.filter((x) => x.status === 200)).toHaveLength(1);
    const open = await Promise.all([a, b].map(async (x) => (await x.account()).status));
    expect(open.sort()).toEqual([200, 401]);
  });

  it("allows five tries for a sign-in and twenty a day for an address", async () => {
    const f = await accountsFixture();
    const wrong = "ABCD-EFGH-JKLM-NPQR-STUV";
    const c = await new Customer(f).verified();
    const codes = await Promise.all(Array.from({ length: 5 }, () => c.recover(wrong)));
    expect(codes.map((a) => a.code)).toEqual(Array(5).fill("code_wrong"));
    expect((await c.recover(wrong)).code).toBe("signin_ended");
    expect((await c.create()).code).toBe("signin_ended");
    expect((await c.on("GET signin/status")).data).toEqual({
      state: "stopped",
      reason: "too_many_tries",
    });
    let taken = 6;
    while (taken < 20) {
      const next = await new Customer(f).verified();
      for (let i = 0; i < 5 && taken < 20; i += 1, taken += 1) await next.recover(wrong);
    }
    const last = await new Customer(f).verified();
    expect(await last.recover(wrong)).toMatchObject({ status: 429, code: "busy" });
  });

  it("waits 48 hours with another number, and can be stopped", async () => {
    const { f, c, code } = await owner();
    const finder = await from(f, 1).verified(OTHER_NUMBER);
    const asked = await finder.recover(code);
    expect(asked.data).toEqual({ next: "waiting", opensAt: "2026-12-25T12:00:00.000Z" });
    expect((await finder.account()).code).toBe("signed_out");
    // Asking again does not start the time again or shorten it.
    f.clock.advanceSeconds(48 * HOUR - 1);
    const again = await from(f, 2).verified(OTHER_NUMBER);
    expect((await again.recover(code)).data).toEqual(asked.data);
    expect((await c.account()).data.numberChangesAt).toBe("2026-12-25T12:00:00.000Z");
    expect((await c.on("POST account/cancel-change", { withoutCode: false })).status).toBe(200);
    expect((await c.account()).data).toMatchObject({
      numberChangesAt: null,
      hasRecoveryCode: false,
    });
    f.clock.advanceSeconds(DAY);
    const later = await from(f, 3).verified(OTHER_NUMBER);
    expect((await later.recover(code)).code).toBe("code_wrong");
    expect((await c.account()).data.ending).toBe("01");
  });

  it("opens with the new number after the wait, for that number only", async () => {
    const { f, c, code } = await owner();
    await (await from(f, 1).verified(OTHER_NUMBER)).recover(code);
    f.clock.advanceSeconds(48 * HOUR);
    const third = await from(f, 2).verified("9000000003");
    expect((await third.recover(code)).data.next).toBe("waiting");
    // Another number replaced the waiting one, so the first has to wait again.
    const back = await from(f, 3).verified(OTHER_NUMBER);
    expect((await back.recover(code)).data.next).toBe("waiting");
    f.clock.advanceSeconds(48 * HOUR);
    const done = await from(f, 4).verified(OTHER_NUMBER);
    expect((await done.recover(code)).data.next).toBe("recovery_code");
    expect((await done.account()).data).toMatchObject({ ending: "02", numberChangesAt: null });
    expect((await done.account()).data.orders).toHaveLength(1);
    expect((await c.account()).code).toBe("signed_out");
    expect(accountsOf(f)).toHaveLength(1);
  });

  it("does not wait in the remembered browser, and gives up after 14 more days", async () => {
    const { c, code } = await owner();
    await c.verified(OTHER_NUMBER);
    expect((await c.recover(code)).data.next).toBe("recovery_code");
    expect((await c.account()).data).toMatchObject({ ending: "02", remembered: false });

    const other = await owner();
    await (await from(other.f, 1).verified(OTHER_NUMBER)).recover(other.code);
    other.f.clock.advanceSeconds(16 * DAY);
    const late = await from(other.f, 2).verified(OTHER_NUMBER);
    expect((await late.recover(other.code)).data.next).toBe("waiting");
  });

  it("is replaced on request, which also ends a waiting change", async () => {
    const { f, c, code } = await owner();
    await (await from(f, 1).verified(OTHER_NUMBER)).recover(code);
    const fresh = (await c.on("POST account/recovery-code")).data.code as string;
    expect(fresh).toMatch(/^([A-Z2-9]{4}-){4}[A-Z2-9]{4}$/);
    expect((await c.account()).data.numberChangesAt).toBeNull();
    const a = await from(f, 2).verified();
    expect((await a.recover(code)).code).toBe("code_wrong");
    expect((await a.recover(fresh)).data.next).toBe("recovery_code");
  });
});

describe("number change (C-05)", () => {
  it("needs a recent sign-in, the recovery code and a message from the new number", async () => {
    const { f, c, code } = await owner();
    const change = (body: object) => c.on("POST account/change-number", body);
    expect((await change({ phone: OTHER_NUMBER, code: "x" })).code).toBe("code_wrong");
    // Somebody else's code does not help.
    const strangerCode = await from(f, 1).join("9000000003");
    expect((await change({ phone: OTHER_NUMBER, code: strangerCode })).code).toBe("code_wrong");
    const started = await change({ phone: OTHER_NUMBER, code });
    expect(started.data).toMatchObject({ step: "send", purpose: "change_number", ending: "02" });
    c.text = started.data.message;
    expect(c.text).toContain("Use this number for my ArthaVeda account.");
    // From the old number: stopped.
    await c.message({ from: `91${KNOWN_NUMBER}` });
    expect((await c.finish()).code).toBe("signin_ended");
    c.text = (await change({ phone: OTHER_NUMBER, code })).data.message;
    await c.message({ from: `91${OTHER_NUMBER}` });
    // It cannot be used to open an account.
    expect((await c.create()).code).toBe("invalid_request");
    expect((await c.recover(code)).code).toBe("invalid_request");
    const done = await c.finish();
    expect(done.data.next).toBe("recovery_code");
    expect((await c.account()).data).toMatchObject({ ending: "02", remembered: false });
    expect((await c.account()).data.orders).toHaveLength(1);
    const old = await from(f, 2).verified(KNOWN_NUMBER);
    expect((await old.recover(code)).code).toBe("code_wrong");
  });

  it("stops when the session or the recovery code ended meanwhile", async () => {
    for (const end of ["session", "code"] as const) {
      const { c, code } = await owner();
      c.text = (
        await c.on("POST account/change-number", { phone: OTHER_NUMBER, code })
      ).data.message;
      await c.message({ from: `91${OTHER_NUMBER}` });
      if (end === "code") await c.on("POST account/recovery-code");
      else await c.on("POST account/sign-out", { scope: "here", forget: false });
      const answer = await c.finish();
      expect(answer.code).toBe(end === "code" ? "signin_ended" : "signed_out");
    }
  });
});

describe("adding older guest orders (C-07 to C-09)", () => {
  const link = (c: Customer, ref: string) => c.on("POST account/orders/[ref]/link", {}, ref);

  it("adds one that this browser can open with the same number, and nothing else", async () => {
    const { f, c, ref } = await owner();
    const second = await c.order();
    const view = (await c.account()).data;
    expect(view.orders).toHaveLength(1);
    expect(view.orders[0]).toMatchObject({ product: "Birth report", status: "received" });
    expect(await orderAccount(c.headers(), ref, f.accounts)).toBe("added");
    expect(await orderAccount(c.headers(), second, f.accounts)).toBe("can_add");
    // Twice is the same as once.
    expect((await link(c, ref)).status).toBe(200);
    expect(f.rows("account_orders")).toHaveLength(1);
    // The order keeps its own customer record and end date.
    const order = f.rows("orders").find((o) => o.$id === view.orders[0].id)!;
    const guest = f.rows("customers").find((r) => r.$id === order.customerId)!;
    expect(guest).toMatchObject({ status: "provisional" });
    expect(guest.$id).not.toBe(accountsOf(f)[0]!.$id);
  });

  it("refuses with one answer, whatever is missing", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    await c.join();
    const stranger = new Customer(f);
    // Same number, but the order was placed in another browser (C-07).
    const theirs = await stranger.order();
    // Own order access, but another number.
    const other = await c.order({ buyer: { name: "Madeup Buyer", phone: OTHER_NUMBER } });
    const cancelled = await c.order();
    await c.call("POST orders/[ref]/cancel", cancelled, { body: { confirm: true } });
    const forgotten = await c.order();
    await c.call("POST orders/[ref]/forget", forgotten);
    const expired = await c.order();
    const answers = [];
    for (const ref of [theirs, other, cancelled, forgotten, "0".repeat(32)]) {
      answers.push(await link(c, ref));
    }
    f.clock.advanceSeconds(30 * DAY - 1);
    await c.verified();
    f.clock.advanceSeconds(1);
    await c.create();
    answers.push(await link(c, expired));
    for (const a of answers) expect(a).toMatchObject({ status: 409, code: "order_refused" });
    expect(f.rows("account_orders")).toEqual([]);
    expect(await orderAccount(c.headers(), theirs, f.accounts)).toBe("none");
    // Not signed in: nothing is offered.
    c.cookies.delete(ACCOUNT_COOKIE);
    expect((await link(c, other)).code).toBe("signed_out");
    expect(await orderAccount(c.headers(), other, f.accounts)).toBe("none");
  });

  it("gives an order to one of two accounts at the same moment (C-08)", async () => {
    for (let round = 0; round < 5; round += 1) {
      const f = await accountsFixture();
      const [a, b] = [new Customer(f), new Customer(f)];
      await a.join();
      await b.join();
      const ref = await a.order();
      for (const [n, v] of a.cookies) if (n.startsWith("av_order")) b.cookies.set(n, v);
      const answers = await Promise.all([link(a, ref), link(b, ref)]);
      expect(answers.map((x) => x.status).sort()).toEqual([200, 409]);
      const orders = await Promise.all([a, b].map(async (x) => (await x.account()).data.orders));
      expect(orders.flat()).toHaveLength(1);
    }
  });

  it("never holds a cancelled guest's details when both happen at once (C-09)", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    await c.join();
    const ref = await c.order();
    const [linked, cancelled] = await Promise.all([
      link(c, ref),
      c.call("POST orders/[ref]/cancel", ref, { body: { confirm: true } }),
    ]);
    expect(cancelled.status).toBe(200);
    expect([200, 409]).toContain(linked.status);
    const guest = f.rows("customers").find((r) => r.status !== "verified")!;
    expect(guest).toMatchObject({ status: "anonymised", phoneLookup: null });
  });

  it("removes only its own orders, which can then be added again", async () => {
    const { f, c, ref } = await owner();
    const id = (await c.account()).data.orders[0].id as string;
    const other = from(f, 1);
    await other.join(OTHER_NUMBER);
    expect((await other.on("POST account/orders/unlink", { order: id })).status).toBe(200);
    expect((await c.account()).data.orders).toHaveLength(1);
    expect((await c.on("POST account/orders/unlink", { order: id })).status).toBe(200);
    expect((await c.account()).data.orders).toEqual([]);
    expect(f.rows("account_orders")[0]).toMatchObject({ status: "removed", accountId: null });
    expect((await c.view(ref)).status).toBe(200);
    expect((await link(c, ref)).status).toBe(200);
    expect((await c.account()).data.orders).toHaveLength(1);
  });
});

describe("deletion and clean-up (C-10)", () => {
  const personal = (f: AccountsFixture, id: string) => {
    const lookups = f
      .rows("customers")
      .filter((r) => r.$id === id)
      .map((r) => [r.phoneSealed, r.phoneLookup, r.phoneVerifiedAt, r.retainUntil]);
    return lookups.flat().filter((v) => v !== null);
  };

  it("empties the account, ends every access and leaves other people's rows alone", async () => {
    const { f, c, ref } = await owner();
    const other = from(f, 1);
    await other.join();
    const id = accountsOf(f).find((r) => r.$id !== f.rows("customers").at(-1)!.$id)!.$id;
    const before = (await other.account()).data;
    expect((await c.on("POST account/delete", { confirm: false })).code).toBe("invalid_request");
    expect((await c.on("POST account/delete", { confirm: true })).status).toBe(200);
    expect([...c.cookies.keys()].every((n) => n.startsWith("av_order"))).toBe(true);
    expect(personal(f, id)).toEqual([]);
    expect(f.rows("customer_access").filter((r) => r.accountId === id && !r.revokedAt)).toEqual([]);
    for (const row of f.rows("customer_access").filter((r) => r.accountId === id)) {
      expect(row).toMatchObject({ secretHash: null, senderLookup: null, label: null });
    }
    expect(f.rows("account_orders")[0]).toMatchObject({ status: "removed", accountId: null });
    // The guest order goes on, and so does the other account.
    expect((await c.view(ref)).status).toBe(200);
    expect((await other.account()).data).toEqual(before);
  });

  const cleanUp = (f: AccountsFixture, apply = true, store: RowStore = f.store) =>
    runAccountRetention(
      { store: scopedStore(store, "retention"), clock: f.clock },
      { apply, requestId: "cli_test" },
    );

  it("empties ended sign-ins after a day and ended access after 30 days", async () => {
    const { f, c } = await owner();
    await from(f, 1).begin();
    f.clock.advanceSeconds(DAY);
    expect(await cleanUp(f)).toMatchObject({ challenges: 0 });
    f.clock.advanceSeconds(600);
    const seen = f.store.snapshot();
    expect(await cleanUp(f, false)).toMatchObject({ challenges: 2, access: 0, accounts: 0 });
    expect(f.store.snapshot()).toEqual(seen);
    expect(await cleanUp(f)).toMatchObject({ challenges: 2 });
    expect(await cleanUp(f)).toMatchObject({ challenges: 0 });
    for (const row of f.rows("signin_challenges")) {
      expect(row).toMatchObject({ browserHash: null, phoneLookup: null, senderLookup: null });
      expect(row.accountId ?? null).toBeNull();
    }
    await c.on("POST account/sign-out", { scope: "here", forget: false });
    f.clock.advanceSeconds(30 * DAY);
    expect(await cleanUp(f)).toMatchObject({ access: 1, accounts: 0 });
    // The remembered browser and the code still work.
    await c.verified();
    expect((await c.finish()).data).toEqual({ next: "account" });
  });

  it("deletes an account 24 months after the last sign-in, not before", async () => {
    const { f, c, code } = await owner();
    f.clock.advanceSeconds(700 * DAY);
    const back = await from(f, 1).verified();
    const next = (await back.recover(code)).data.code as string;
    f.clock.advanceSeconds(730 * DAY - 1);
    expect(await cleanUp(f)).toMatchObject({ accounts: 0 });
    f.clock.advanceSeconds(1);
    expect(await cleanUp(f)).toMatchObject({ accounts: 1 });
    expect(accountsOf(f)).toEqual([]);
    const late = await from(f, 2).verified();
    expect((await late.recover(next)).code).toBe("code_wrong");
    expect((await c.account()).code).toBe("signed_out");
  });

  it("cuts the way from an old order record to an account (Phase 05 rule)", async () => {
    const { f, c } = await owner();
    const guests = () =>
      runRetention(
        { store: scopedStore(f.store, "retention"), clock: f.clock },
        { apply: true, requestId: "cli_test" },
      );
    f.clock.advanceSeconds(31 * DAY);
    expect(await guests()).toMatchObject({ closed: 1 });
    f.clock.advanceSeconds(181 * DAY);
    expect(await guests()).toMatchObject({ erased: 1 });
    // The account is not a guest record and stays.
    expect(accountsOf(f)).toHaveLength(1);
    expect(f.rows("account_orders")[0]!.status).toBe("linked");
    f.clock.advanceSeconds(366 * DAY);
    expect(await guests()).toMatchObject({ unlinked: 1 });
    expect(f.rows("account_orders")[0]).toMatchObject({ status: "removed", accountId: null });
    await c.verified();
  });

  it("writes IDs and codes to the activity log, never a number", async () => {
    const { f, c } = await owner();
    await c.on("POST account/sign-out", { scope: "everywhere", forget: false });
    const rows = f.rows("audit_logs").filter((r) => String(r.actionCode).startsWith("account."));
    expect(new Set(rows.map((r) => r.actionCode))).toEqual(
      new Set([
        "account.created",
        "account.browser_remembered",
        "account.order_linked",
        "account.signed_out_everywhere",
      ]),
    );
    const text = JSON.stringify(rows);
    expect(text).not.toContain(KNOWN_NUMBER);
    expect(text).not.toContain(digest(`+91${KNOWN_NUMBER}`));
  });
});
