/** What a call must be to verify a sign-in, and that it never does more than that. */
import { describe, expect, it } from "vitest";
import { handleWhatsApp } from "@arthaveda/accounts";
import { messageCall, signBody } from "@arthaveda/accounts/simulated-whatsapp";
import { StoreError } from "@arthaveda/core";
import type { RowStore } from "@arthaveda/database";
import {
  Customer,
  KNOWN_NUMBER,
  ORIGIN,
  OTHER_NUMBER,
  accountsFixture,
} from "./accounts-fixture.ts";

const statusOf = async (c: Customer) => (await c.on("GET signin/status")).data;

async function waiting() {
  const f = await accountsFixture();
  const c = new Customer(f);
  await c.begin();
  const call = (over: object = {}) =>
    messageCall(f.own.whatsapp, [
      { text: c.text, from: `91${KNOWN_NUMBER}`, at: f.clock.nowMs(), ...over },
    ]);
  return { f, c, call };
}

describe("genuine calls only (W-01, W-02)", () => {
  it("refuses a missing, wrong, shortened or foreign signature before reading the content", async () => {
    const { f, c, call } = await waiting();
    const body = JSON.stringify(call());
    const good = signBody(f.own.whatsapp.appSecret, body);
    const before = f.store.snapshot();
    for (const signature of [
      "",
      "sha256=",
      good.slice(0, -1),
      `${good}0`,
      good.replace("sha256=", "sha1="),
      good.slice(7),
      signBody("another-secret", body),
      signBody(f.own.whatsapp.appSecret, `${body} `),
    ]) {
      const response = await f.deliver(body, { "x-hub-signature-256": signature });
      expect(response.status, signature).toBe(401);
      expect(await response.text()).toBe("");
    }
    // One changed byte.
    const changed = body.replace(KNOWN_NUMBER, OTHER_NUMBER);
    expect((await f.deliver(changed, { "x-hub-signature-256": good })).status).toBe(401);
    // Not JSON: still only the signature decides.
    expect((await f.deliver("{", { "x-hub-signature-256": good })).status).toBe(401);
    expect((await f.deliver("{")).status).toBe(200);
    expect(f.store.snapshot()).toEqual(before);
    expect(await statusOf(c)).toEqual({ state: "waiting" });
    expect((await f.deliver(body)).status).toBe(200);
    expect(await statusOf(c)).toEqual({ state: "verified" });
  });

  it("refuses a body over 3 MB, and answers the setup call only with the right token", async () => {
    const { f } = await waiting();
    const large = "x".repeat(3 * 1024 * 1024 + 1);
    expect((await f.deliver(large)).status).toBe(413);
    const setup = (query: Record<string, string>) =>
      handleWhatsApp(new Request(`${ORIGIN}/api/webhooks/whatsapp?${new URLSearchParams(query)}`), {
        runtime: f.accounts,
      });
    const good = {
      "hub.mode": "subscribe",
      "hub.verify_token": f.own.whatsapp.verifyToken,
      "hub.challenge": "1158201444",
    };
    const answer = await setup(good);
    expect([answer.status, await answer.text()]).toEqual([200, "1158201444"]);
    expect(answer.headers.get("content-type")).toContain("text/plain");
    for (const bad of [
      { ...good, "hub.verify_token": "wrong" },
      { ...good, "hub.mode": "other" },
      { ...good, "hub.challenge": "<script>" },
      {},
    ]) {
      expect((await setup(bad as Record<string, string>)).status).toBe(403);
    }
    const closed = await handleWhatsApp(new Request(`${ORIGIN}/api/webhooks/whatsapp`), {
      runtime: null,
    });
    expect(closed.status).toBe(404);
  });
});

describe("the right sender (W-03, W-04, W-07)", () => {
  it.each([
    ["another number", { from: `91${OTHER_NUMBER}` }, "other_number"],
    ["a number from abroad", { from: "14155550100" }, "other_number"],
    ["a hidden number", { from: null, userId: "IN.1" }, "no_number"],
    ["a forwarded message", { forwarded: "forwarded" }, "forwarded"],
    ["a message forwarded often", { forwarded: "frequently_forwarded" }, "forwarded"],
  ])("stops for %s", async (_, over, reason) => {
    const { f, c, call } = await waiting();
    expect((await f.deliver(JSON.stringify(call(over)))).status).toBe(200);
    expect(await statusOf(c)).toEqual({ state: "stopped", reason });
    // The right message afterwards does not bring it back.
    await c.message();
    expect(await statusOf(c)).toEqual({ state: "stopped", reason });
    expect((await c.finish()).code).toBe("signin_ended");
    expect((await c.create()).code).toBe("signin_ended");
  });

  it("drops calls for another account or number, other kinds and texts without a code", async () => {
    const { f, c, call } = await waiting();
    const before = f.store.snapshot();
    const variants: unknown[] = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const vary = (edit: (value: any) => void) => {
      const copy = structuredClone(call()) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      edit(copy);
      variants.push(copy);
    };
    vary((v) => (v.entry[0].id = "999"));
    vary((v) => (v.entry[0].changes[0].value.metadata.phone_number_id = "999"));
    vary((v) => (v.entry[0].changes[0].field = "account_update"));
    vary((v) => (v.object = "page"));
    vary((v) => (v.entry[0].changes[0].value.messages[0].timestamp = "soon"));
    vary((v) => (v.entry[0].changes[0].value.messages[0].text = null));
    vary((v) => delete v.entry[0].changes[0].value.messages);
    variants.push(call({ type: "image" }), call({ text: "hello" }), [], null, 5, { entry: 1 });
    variants.push(call({ text: c.text.replace(/[A-Z2-9]{4}-/, "2222-") }));
    for (const variant of variants) {
      expect((await f.deliver(JSON.stringify(variant))).status).toBe(200);
    }
    expect(f.store.snapshot()).toEqual(before);
    expect(f.logs).toEqual([]);
  });

  it("handles many messages in one call, whatever is among them", async () => {
    const f = await accountsFixture();
    const [a, b] = [new Customer(f), new Customer(f)];
    await a.begin(KNOWN_NUMBER);
    await b.begin(OTHER_NUMBER);
    const at = f.clock.nowMs();
    const body = messageCall(f.own.whatsapp, [
      { text: "hello", from: "919000000009", at },
      { text: a.text, from: `91${KNOWN_NUMBER}`, at },
      { text: "x", from: null, at, type: "sticker" },
      { text: b.text, from: `91${OTHER_NUMBER}`, at },
    ]);
    expect((await f.deliver(JSON.stringify(body))).status).toBe(200);
    expect(await statusOf(a)).toEqual({ state: "verified" });
    expect(await statusOf(b)).toEqual({ state: "verified" });
  });
});

describe("fresh and once (W-05, W-06, W-08)", () => {
  it("changes nothing when the same call comes again, at once or ten times together", async () => {
    const { f, c, call } = await waiting();
    const body = JSON.stringify(call());
    const all = await Promise.all(Array.from({ length: 10 }, () => f.deliver(body)));
    expect(all.map((r) => r.status)).toEqual(Array(10).fill(200));
    const after = f.store.snapshot();
    await f.deliver(body);
    expect(f.store.snapshot()).toEqual(after);
    await c.create();
    const used = f.store.snapshot();
    await f.deliver(body);
    expect(f.store.snapshot()).toEqual(used);
  });

  it("accepts one minute of clock difference before the start, and nothing after the end", async () => {
    const start = Date.parse("2026-12-23T12:00:00.000Z");
    for (const [sent, arrives, ok] of [
      [start - 60_000, 0, true],
      [start - 61_000, 0, false],
      [start + 599_000, 599, true],
      [start + 600_000, 599, false],
      // Sent in time, delivered late.
      [start + 5_000, 600, false],
      [start + 5_000, 6 * 3600, false],
    ] as const) {
      const { f, c } = await waiting();
      f.clock.advanceSeconds(arrives);
      await c.message({ at: sent });
      const { state } = await statusOf(c);
      expect(state === "verified", `${sent - start} ${arrives}`).toBe(ok);
    }
  });

  it("asks Meta to try again only when the database fails", async () => {
    const { f, c, call } = await waiting();
    const broken: RowStore = {
      ...f.store,
      get: async () => {
        throw new StoreError("unavailable", "down");
      },
      list: async () => [],
      commit: async () => undefined,
    };
    const body = JSON.stringify(call());
    expect((await f.deliver(body, {}, f.accountsFor({ store: broken }))).status).toBe(500);
    expect(f.logs.join()).toContain("webhook_failed");
    expect(f.logs.join()).not.toContain(KNOWN_NUMBER);
    expect((await f.deliver(body)).status).toBe(200);
    expect(await statusOf(c)).toEqual({ state: "verified" });
  });

  it("signs nobody in and keeps no text, name or number", async () => {
    const { f, c } = await waiting();
    await c.message();
    expect(f.rows("customer_access")).toEqual([]);
    expect(f.rows("customers")).toEqual([]);
    const saved = JSON.stringify(f.rows("signin_challenges"));
    for (const text of [KNOWN_NUMBER, "Madeup", "Sign me in", /[A-Z2-9]{4}-/.exec(c.text)![0]]) {
      expect(saved).not.toContain(text);
    }
    expect((await c.account()).code).toBe("signed_out");
  });
});
