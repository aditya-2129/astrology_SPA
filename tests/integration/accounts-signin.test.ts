/** Nothing revealed about a number, one-time codes, and sessions. */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACCOUNT_ROUTES,
  accountPage,
  handleAccount,
  orderAccount,
  signInPage,
  type AccountRouteName,
} from "@arthaveda/accounts";
import { ADMIN_ROUTES, handleAdmin, type AdminRouteName } from "@arthaveda/admin";
import { StoreError } from "@arthaveda/core";
import { SERVICE_ACCESS_MATRIX, scopedStore, type RowStore } from "@arthaveda/database";
import { ORIGIN as ADMIN_ORIGIN, adminFixture, signedIn } from "./admin-fixture.ts";
import {
  ACCOUNT_COOKIE,
  BROWSER_COOKIE,
  Customer,
  KNOWN_NUMBER,
  OTHER_NUMBER,
  SIGNIN_COOKIE,
  accountsFixture,
} from "./accounts-fixture.ts";
import { Shopper, recording } from "./checkout-fixture.ts";

const API = resolve(import.meta.dirname, "../../apps/web/src/app/api");
const names = Object.keys(ACCOUNT_ROUTES) as AccountRouteName[];
const accountsOf = (f: Awaited<ReturnType<typeof accountsFixture>>) =>
  f.rows("customers").filter((row) => row.status === "verified");

describe("every route", () => {
  it("on disk is declared, and nothing else is there", () => {
    const found: string[] = [];
    for (const entry of readdirSync(API, { recursive: true, withFileTypes: true })) {
      const path = relative(API, entry.parentPath).replaceAll("\\", "/");
      if (!entry.isFile() || /^(admin|checkout|orders)(\/|$)/.test(path)) continue;
      expect(entry.name).toBe("route.ts");
      const text = readFileSync(join(entry.parentPath, entry.name), "utf8");
      if (path === "webhooks/whatsapp") continue;
      if (path === "language") {
        // Holds nothing about a person. Its own rules are in tests/unit/page-language.test.ts.
        expect(text).toContain("export const POST = chooseLanguage;");
        continue;
      }
      for (const [, method] of text.matchAll(/export const (\w+) =/g)) {
        expect(text.replace(/\s+/g, " ")).toContain(`handleAccount("${method} ${path}", request)`);
        found.push(`${method} ${path}`);
      }
    }
    expect(found.sort()).toEqual([...names].sort());
  });

  it("refuses forged requests, large bodies and unknown fields", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    await c.join();
    const ref = "0".repeat(32);
    const before = f.store.snapshot();
    for (const name of names.filter((n) => n.startsWith("POST"))) {
      for (const headers of [
        { origin: "https://evil.example" },
        { origin: null },
        { "content-type": "text/plain" },
        { "x-arthaveda-account": null },
        { "sec-fetch-site": "same-site" },
      ] as Record<string, string | null>[]) {
        const answer = await c.on(name, {}, ref, { headers });
        expect(answer, name).toMatchObject({ status: 403, code: "bad_origin" });
      }
      const large = await c.on(name, {}, ref, { raw: `{"a":"${"x".repeat(5000)}"}` });
      expect(large.code, name).toBe("invalid_request");
      expect((await c.on(name, { extra: 1 }, ref)).code, name).toBe("invalid_request");
    }
    expect(f.store.snapshot()).toEqual(before);
  });

  it("answers with private headers, and is closed without settings", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    const open = await c.on("GET signin/status");
    expect(open.data).toEqual({ state: "none" });
    expect(open.headers.get("cache-control")).toBe("private, no-store");
    expect(open.headers.get("x-robots-tag")).toBe("noindex");
    for (const name of names) {
      const answer = await handleAccount(name, c.accountRequest(name, "0".repeat(32)), {
        runtime: null,
      });
      expect(answer.status).toBe(503);
    }
    expect(await signInPage(c.headers(), null)).toMatchObject({ ok: false, code: "unavailable" });
  });
});

describe("a number is never revealed (A-01 to A-04)", () => {
  it("gives a known and an unknown number the same answers and database steps", async () => {
    const run = async (number: string) => {
      const f = await accountsFixture();
      // An account and a guest order exist for the known number.
      await new Customer(f).join(KNOWN_NUMBER);
      await new Shopper(f).order();
      const { steps, store } = recording(f.store);
      const c = new Customer(f, f.accountsFor({ store, address: "198.51.100.9" }));
      const answers = [];
      answers.push(await c.begin(number));
      const cookie = c.cookies.get(SIGNIN_COOKIE)!;
      await c.message();
      answers.push(await c.on("GET signin/status"));
      answers.push(await c.finish());
      answers.push(await c.recover("ABCD-EFGH-JKLM-NPQR-STUV"));
      answers.push(await c.create());
      const seen = answers.map((a) => ({
        status: a.status,
        body: JSON.stringify(a.body)
          .replace(/[A-Z2-9]{4}(-[A-Z2-9]{4}){2,4}/g, "CODE")
          .replace(/"path":"[^"]+"/, "")
          .replace(/req_[0-9a-f]+/, "")
          .replace(/"ending":"\d\d"/, ""),
        headers: [...a.headers].map(([n]) => n),
      }));
      return { steps, seen, size: cookie.length };
    };
    const [known, unknown] = [await run(KNOWN_NUMBER), await run(OTHER_NUMBER)];
    expect(known).toEqual(unknown);
    expect(known.seen.map((s) => s.status)).toEqual([200, 200, 200, 400, 200]);
    // Which release is active is asked for the notice, and says nothing about a person.
    const aboutPeople = known.steps.filter((s) => !s.startsWith("list settings "));
    // Nothing is listed on the way, except an account's own access after it is known.
    expect(aboutPeople.filter((s) => s.startsWith("list"))).toEqual([]);
  });

  it("gives no identity of accounts a way to list or search customers (A-03)", async () => {
    const f = await accountsFixture();
    for (const id of ["whatsapp_webhook", "account_signin", "account_service"] as const) {
      const store = scopedStore(f.store, id);
      const lookup = { filters: [{ field: "phoneLookup", op: "eq", value: "x" }] } as const;
      await expect(store.list("customers", lookup)).rejects.toMatchObject({
        code: "forbidden_table",
      });
      for (const table of ["birth_profiles", "access_tokens", "settings", "jobs"] as const) {
        await expect(store.get(table, "x")).rejects.toMatchObject({ code: "forbidden_table" });
      }
      const access = store.list("customer_access", {
        filters: [{ field: "newPhoneLookup", op: "eq", value: "x" }],
      });
      await expect(access).rejects.toMatchObject({ code: "forbidden_table" });
      expect(SERVICE_ACCESS_MATRIX[id].write).not.toContain("orders");
    }
    const webhook = scopedStore(f.store, "whatsapp_webhook");
    await expect(
      webhook.commit([{ kind: "create", table: "signin_challenges", rowId: "x", data: {} }]),
    ).rejects.toMatchObject({ code: "forbidden_table" });
  });

  it("keeps two accounts with one number apart, and mentions neither (A-04)", async () => {
    const f = await accountsFixture();
    const [a, b] = [new Customer(f), new Customer(f)];
    await a.join();
    await b.join();
    expect(accountsOf(f)).toHaveLength(2);
    const [first, second] = [(await a.account()).data, (await b.account()).data];
    for (const view of [first, second]) {
      expect(view).toMatchObject({ ending: "01", orders: [], otherBrowsers: 0 });
      expect(view.sessions).toHaveLength(1);
    }
  });
});

describe("one-time codes (B-01 to B-08)", () => {
  it("works until its last second and not at its end", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    await c.begin();
    f.clock.advanceSeconds(599);
    await c.message();
    f.clock.advanceSeconds(599);
    expect((await c.finish()).data).toEqual({ next: "choose" });
    f.clock.advanceSeconds(1);
    expect((await c.finish()).code).toBe("signin_ended");
    expect((await c.create()).code).toBe("signin_ended");
    expect((await c.on("GET signin/status")).data).toEqual({ state: "stopped", reason: "expired" });
    const late = new Customer(f);
    await late.begin();
    f.clock.advanceSeconds(600);
    await late.message();
    expect((await late.on("GET signin/status")).data).toEqual({
      state: "stopped",
      reason: "expired",
    });
  });

  it("does nothing before the message arrived", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    await c.begin();
    for (const answer of [
      await c.finish(),
      await c.create(),
      await c.recover("ABCD-EFGH-JKLM-NPQR-STUV"),
    ]) {
      expect(answer.code).toBe("signin_ended");
    }
    expect(accountsOf(f)).toEqual([]);
  });

  it("opens one account, however often and with whatever it is repeated", async () => {
    const f = await accountsFixture();
    const c = await new Customer(f).verified();
    const kept = new Map(c.cookies);
    const all = await Promise.all(
      Array.from({ length: 10 }, () => {
        const copy = new Customer(f);
        for (const [n, v] of kept) copy.cookies.set(n, v);
        return copy.create();
      }),
    );
    const good = all.filter((a) => a.status === 200);
    expect(good.length).toBeGreaterThan(0);
    // A lost answer: the same browser gets the same account, session and code again.
    expect(new Set(good.map((a) => a.data.code)).size).toBe(1);
    expect(accountsOf(f)).toHaveLength(1);
    expect(f.rows("customer_access").filter((r) => r.kind === "session")).toHaveLength(1);
    for (const [n, v] of kept) c.cookies.set(n, v);
    expect((await c.finish()).data).toEqual(good[0]!.data);
    for (const [n, v] of kept) c.cookies.set(n, v);
    expect((await c.recover("anything")).data).toEqual(good[0]!.data);
    // Not after the session was ended.
    await c.on("POST account/sign-out", { scope: "here", forget: false });
    for (const [n, v] of kept) c.cookies.set(n, v);
    expect((await c.finish()).code).toBe("signin_ended");
  });

  it("belongs to the browser that started, and to nothing else (B-05 to B-07)", async () => {
    const f = await accountsFixture();
    const c = await new Customer(f).verified();
    const other = new Customer(f);
    expect((await other.create()).code).toBe("signin_ended");
    await other.begin();
    // The other browser's own sign-in stays unverified, although the number is the same.
    expect((await other.create()).code).toBe("signin_ended");
    const value = c.cookies.get(SIGNIN_COOKIE)!;
    for (const changed of [
      `${value.slice(0, -2)}AA`,
      value.slice(5),
      "",
      `${value.slice(0, 30)}${value[30] === "A" ? "B" : "A"}${value.slice(31)}`,
    ]) {
      const bad = new Customer(f);
      bad.cookies.set(SIGNIN_COOKIE, changed);
      expect((await bad.create()).code).toBe("signin_ended");
    }
    // A cookie of one kind does not open as another.
    const mixed = new Customer(f);
    mixed.cookies.set(ACCOUNT_COOKIE, value);
    mixed.cookies.set(BROWSER_COOKIE, value);
    expect((await mixed.account()).code).toBe("signed_out");
    expect(accountsOf(f)).toEqual([]);
  });

  it("replaces the open sign-in of a browser, and cancels", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    await c.begin();
    const first = c.text;
    await c.begin();
    await c.message({ text: first });
    expect((await c.on("GET signin/status")).data).toEqual({ state: "waiting" });
    expect((await c.on("POST signin/cancel")).status).toBe(200);
    expect(c.cookies.has(SIGNIN_COOKIE)).toBe(false);
    const failures = f.rows("signin_challenges").map((r) => r.failureCode);
    expect(failures.sort()).toEqual(["cancelled", "replaced"]);
    for (const row of f.rows("signin_challenges")) expect(row.phoneLookup).toBeNull();
  });

  it("limits starts for one address and for everyone, but never for a number", async () => {
    const f = await accountsFixture();
    for (let i = 0; i < 20; i += 1) expect((await new Customer(f).begin()).status).toBe(200);
    const full = await new Customer(f).begin(OTHER_NUMBER);
    expect(full).toMatchObject({ status: 429, code: "busy" });
    expect(Number(full.headers.get("retry-after"))).toBeGreaterThan(0);
    const from = (n: number) => new Customer(f, f.accountsFor({ address: `198.51.100.${n}` }));
    for (let i = 0; i < 20; i += 1) expect((await from(i).begin()).status).toBe(200);
    expect((await from(99).begin()).code).toBe("busy");
    expect(JSON.stringify(f.rows("usage_counters"))).not.toMatch(/198\.51|203\.0|90000/);
    // Orders go on.
    expect(await new Shopper(f).order()).toMatch(/^[0-9a-f]{32}$/);
  });

  it("refuses a wrong number without counting it", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    expect((await c.begin("12345")).code).toBe("phone_invalid");
    expect((await c.begin("+1 415 555 0100")).code).toBe("phone_country");
    expect(JSON.stringify(f.rows("usage_counters"))).not.toContain("customer_signins");
  });
});

describe("sessions (S-01 to S-08)", () => {
  it("lasts 30 days, not longer, and does not grow with use", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    await c.join();
    f.clock.advanceSeconds(29 * 86_400);
    expect((await c.account()).status).toBe(200);
    f.clock.advanceSeconds(86_400 - 1);
    expect((await c.account()).status).toBe(200);
    f.clock.advanceSeconds(1);
    expect((await c.account()).code).toBe("signed_out");
  });

  it("ends at once on signing out, also for a copied cookie (S-03)", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    await c.join();
    const copy = new Customer(f);
    copy.cookies.set(ACCOUNT_COOKIE, c.cookies.get(ACCOUNT_COOKIE)!);
    expect((await copy.account()).status).toBe(200);
    expect((await c.on("POST account/sign-out", { scope: "here", forget: false })).status).toBe(
      200,
    );
    expect(c.cookies.has(ACCOUNT_COOKIE)).toBe(false);
    expect((await copy.account()).code).toBe("signed_out");
    expect((await accountPage(copy.headers(), f.accounts)).ok).toBe(false);
    // Again, and without any cookie: still fine.
    expect((await copy.on("POST account/sign-out", { scope: "here", forget: true })).status).toBe(
      200,
    );
  });

  it("ends everywhere, also against a sign-in at the same moment (S-04)", async () => {
    for (let round = 0; round < 5; round += 1) {
      const f = await accountsFixture();
      const c = new Customer(f);
      const code = await c.join();
      const second = new Customer(f);
      await second.verified();
      const [out, back] = await Promise.all([
        c.on("POST account/sign-out", { scope: "everywhere", forget: false }),
        second.recover(code),
      ]);
      // Recovery ends every other session itself, so the order cannot leave an old one open.
      expect([200, 401]).toContain(out.status);
      expect((await c.account()).code).toBe("signed_out");
      if (back.status === 200) {
        const state = (await second.account()).status;
        const live = f.rows("customer_access").filter((r) => r.kind === "session" && !r.revokedAt);
        expect(live).toHaveLength(state === 200 ? 1 : 0);
      }
    }
  });

  it("keeps five browsers signed in and ends the oldest (S-05)", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    await c.join();
    await c.remember();
    const copies: Customer[] = [];
    for (let i = 0; i < 6; i += 1) {
      f.clock.advanceSeconds(60);
      // The remembered browser signs in again, each time without its session cookie.
      const again = new Customer(f, f.accountsFor({ address: `198.51.100.${i}` }));
      again.cookies.set(BROWSER_COOKIE, c.cookies.get(BROWSER_COOKIE)!);
      await again.verified();
      expect((await again.finish()).data).toEqual({ next: "account" });
      copies.push(again);
    }
    const open = await Promise.all([c, ...copies].map(async (x) => (await x.account()).status));
    expect(open).toEqual([401, 401, 200, 200, 200, 200, 200]);
    expect((await copies[5]!.account()).data.sessions).toHaveLength(5);
  });

  it("replaces this browser's session on a new sign-in, also of another account", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    await c.join();
    const old = new Customer(f);
    old.cookies.set(ACCOUNT_COOKIE, c.cookies.get(ACCOUNT_COOKIE)!);
    await c.join(OTHER_NUMBER);
    expect((await c.account()).data.ending).toBe("02");
    expect((await old.account()).code).toBe("signed_out");
  });

  it("asks for a recent sign-in before changes that matter (S-06)", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    const code = await c.join();
    f.clock.advanceSeconds(599);
    expect((await c.account()).data.recent).toBe(true);
    f.clock.advanceSeconds(1);
    expect((await c.account()).data.recent).toBe(false);
    const before = f.store.snapshot();
    for (const [route, body] of [
      ["POST account/recovery-code", {}],
      ["POST account/remember-browser", {}],
      ["POST account/forget-browser", { scope: "others" }],
      ["POST account/change-number", { phone: OTHER_NUMBER, code }],
      ["POST account/delete", { confirm: true }],
    ] as const) {
      expect((await c.on(route, body)).code, route).toBe("recent_needed");
    }
    expect(f.store.snapshot()).toEqual(before);
    expect(
      (await c.on("POST account/sign-out", { scope: "everywhere", forget: false })).status,
    ).toBe(200);
  });

  it("means nothing to the admin area, and the reverse (S-07)", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    await c.join();
    await c.remember();
    const admin = await adminFixture();
    for (const name of Object.keys(ADMIN_ROUTES) as AdminRouteName[]) {
      if (ADMIN_ROUTES[name].access === "public") continue;
      const [method, path] = name.split(" ") as [string, string];
      const headers = new Headers({
        host: "127.0.0.1:3187",
        origin: ADMIN_ORIGIN,
        "content-type": "application/json",
        "x-arthaveda-admin": "1",
        "x-arthaveda-account": "1",
        // Under its own name, and under the admin's.
        cookie: [
          ...[...c.cookies].map(([n, v]) => `${n}=${v}`),
          `av_admin_sim=${c.cookies.get(ACCOUNT_COOKIE)}`,
          `__Host-av_admin=${c.cookies.get(ACCOUNT_COOKIE)}`,
        ].join("; "),
      });
      const request = new Request(`${ADMIN_ORIGIN}/api/admin/${path.replace("[id]", "x")}`, {
        method,
        headers,
        ...(method === "GET" ? {} : { body: "{}" }),
      });
      const answer = await handleAdmin(name, request, { runtime: admin.runtime });
      expect(answer.status, name).toBe(401);
    }
    const owner = await signedIn(admin, "owner");
    const visitor = new Customer(f);
    for (const [name, value] of owner.cookies) {
      visitor.cookies.set(name, value);
      visitor.cookies.set(ACCOUNT_COOKIE, value);
    }
    expect((await visitor.account()).code).toBe("signed_out");
    expect((await visitor.on("POST account/delete", { confirm: true })).code).toBe("signed_out");
  });

  it("leaves no secret in answers, logs or the database (S-08)", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    const code = await c.join();
    await c.remember();
    const view = await c.account();
    await c.recover("x");
    const saved = JSON.stringify(f.store.snapshot());
    const signin = /[A-Z2-9]{4}(-[A-Z2-9]{4}){2}/.exec(c.text)![0];
    const cookies = [...c.cookies.values()];
    expect(cookies).toHaveLength(2);
    for (const secret of [code, code.replaceAll("-", ""), signin, KNOWN_NUMBER, ...cookies]) {
      expect(saved).not.toContain(secret);
      expect(JSON.stringify(view.body)).not.toContain(secret);
      expect(f.logs.join()).not.toContain(secret);
    }
    expect(JSON.stringify(view.body)).not.toMatch(/cus_|acc_/);
  });

  it("sets strict cookies", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    const started = await c.begin();
    expect(started.headers.getSetCookie()[0]).toMatch(
      /^av_signin_sim=[\w-]+; Path=\/; Max-Age=1200; HttpOnly; Secure; SameSite=Lax$/,
    );
    const hosted = {
      ...f.accounts,
      checkout: { ...f.accounts.checkout, mode: "appwrite" as const },
    };
    const site = new Customer(f, hosted);
    const answer = await site.begin();
    expect(answer.headers.getSetCookie()[0]).toMatch(/^__Host-av_signin=/);
    expect(answer.data.link).toMatch(/^https:\/\/wa\.me\/910000000000\?text=Sign%20me%20in/);
    expect(started.data.link).toBeNull();
  });
});

describe("when something is broken", () => {
  it("refuses, and leaves guest orders alone (G-01)", async () => {
    const f = await accountsFixture();
    const c = new Customer(f);
    await c.join();
    const ref = await c.order();
    const broken: RowStore = {
      get: async (table, id) => {
        if (table === "customer_access" || table === "signin_challenges") {
          throw new StoreError("unavailable", "down");
        }
        return f.store.get(table, id);
      },
      list: (table, query) => f.store.list(table, query),
      commit: (operations) => f.store.commit(operations),
    };
    const runtime = f.accountsFor({ store: broken });
    c.accounts = runtime;
    expect((await c.account()).code).toBe("unavailable");
    expect(await orderAccount(c.headers(), ref, runtime)).toBe("none");
    expect(await orderAccount(c.headers(), ref, null)).toBe("none");
    expect((await c.view(ref)).status).toBe(200);
    // Signed in, signed out or closed: ordering is the same.
    for (const shopper of [c, new Shopper(f)]) {
      expect(await shopper.order()).toMatch(/^[0-9a-f]{32}$/);
    }
  });

  it("finds its own account when the database saved it but the answer was lost", async () => {
    const f = await accountsFixture();
    const c = await new Customer(f).verified();
    let count = 0;
    c.accounts = f.accountsFor({
      store: {
        get: (t, id) => f.store.get(t, id),
        list: (t, q) => f.store.list(t, q),
        commit: async (operations) => {
          count += 1;
          await f.store.commit(operations);
          if (count === 1) throw new StoreError("unknown_outcome", "lost");
        },
      },
    });
    expect((await c.create()).data.next).toBe("recovery_code");
    expect(accountsOf(f)).toHaveLength(1);
    expect((await c.account()).status).toBe(200);
  });
});
