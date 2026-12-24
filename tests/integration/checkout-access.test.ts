/** Who can open an order, what they see, and what every endpoint refuses. */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CHECKOUT_ROUTES,
  myOrderPage,
  orderFormPage,
  type CheckoutRouteName,
} from "@arthaveda/checkout";
import { GUEST_ACCESS_SECONDS } from "@arthaveda/core";
import { authorizePage } from "@arthaveda/admin";
import { Browser, adminFixture, signedIn } from "./admin-fixture.ts";
import { KNOWN_NUMBER, PRODUCT, Shopper, checkoutFixture, details } from "./checkout-fixture.ts";

const API = resolve(import.meta.dirname, "../../apps/web/src/app/api");
const names = Object.keys(CHECKOUT_ROUTES) as CheckoutRouteName[];
const missingRef = "0".repeat(32);

describe("every route", () => {
  it("on disk is declared, and nothing else is there", () => {
    const found: string[] = [];
    for (const entry of readdirSync(API, { recursive: true, withFileTypes: true })) {
      const path = relative(API, entry.parentPath).replaceAll("\\", "/");
      if (!entry.isFile() || !/^(checkout|orders)(\/|$)/.test(path)) continue;
      expect(entry.name).toBe("route.ts");
      const text = readFileSync(join(entry.parentPath, entry.name), "utf8");
      for (const [, method] of text.matchAll(/export const (\w+) =/g)) {
        expect(text).toContain(`handleCheckout("${method} ${path}", request)`);
        found.push(`${method} ${path}`);
      }
    }
    expect(found.sort()).toEqual([...names].sort());
  });

  it("refuses forged requests before reading them (E-06)", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const ref = await shopper.order();
    const before = f.store.snapshot();
    for (const name of names.filter((n) => n.startsWith("POST"))) {
      const forgeries: Record<string, string | null>[] = [
        { origin: "https://evil.example" },
        { origin: "null" },
        { origin: null },
        { "content-type": "application/x-www-form-urlencoded" },
        { "content-type": "text/plain" },
        { "x-arthaveda-order": null },
        { "sec-fetch-site": "cross-site" },
        { "sec-fetch-site": "same-site" },
      ];
      for (const headers of forgeries) {
        const answer = await shopper.call(name, ref, { headers });
        expect(answer, `${name} ${JSON.stringify(headers)}`).toMatchObject({
          status: 403,
          code: "bad_origin",
        });
      }
      const large = JSON.stringify({ product: "x".repeat(17 * 1024) });
      expect((await shopper.call(name, ref, { raw: large })).code).toBe("invalid_request");
      expect((await shopper.call(name, ref, { raw: "{" })).code).toBe("invalid_request");
    }
    expect(f.store.snapshot()).toEqual(before);
  });

  it("sends private headers with every answer (E-05)", async () => {
    const f = await checkoutFixture();
    for (const name of names) {
      const { headers } = await new Shopper(f).call(name, missingRef);
      expect(headers.get("cache-control")).toBe("private, no-store");
      expect(headers.get("referrer-policy")).toBe("no-referrer");
      expect(headers.get("x-robots-tag")).toBe("noindex");
      expect(headers.get("x-frame-options")).toBe("DENY");
    }
  });

  it("answers as paused when checkout is not set up", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    shopper.runtime = null as never;
    for (const name of names) {
      expect(await shopper.call(name, missingRef)).toMatchObject({
        status: 503,
        code: "ordering_paused",
      });
    }
  });
});

describe("opening an order (E)", () => {
  it("gives one identical answer for every wrong key (E-01)", async () => {
    const f = await checkoutFixture();
    const [first, second] = [new Shopper(f), new Shopper(f)];
    const a = await first.order();
    const b = await second.order();
    const value = first.cookies.get(`av_order_sim_${a}`)!;
    const attempts: [string, Record<string, string>][] = [
      [a, {}],
      [missingRef, {}],
      ["not-a-reference", {}],
      [b, { [`av_order_sim_${a}`]: value }],
      // One order's cookie under the other's name.
      [b, { [`av_order_sim_${b}`]: value }],
      [a, { [`av_order_sim_${a}`]: value.slice(0, -2) }],
      [a, { [`av_order_sim_${a}`]: `${value[0] === "A" ? "B" : "A"}${value.slice(1)}` }],
      [a, { [`__Host-av_order_${a}`]: value }],
    ];
    const seen = new Set<string>();
    for (const [ref, cookies] of attempts) {
      const stranger = new Shopper(f);
      for (const entry of Object.entries(cookies)) stranger.cookies.set(...entry);
      for (const route of ["GET orders/[ref]", "POST orders/[ref]/forget"] as const) {
        const answer = await stranger.call(route, ref);
        seen.add(JSON.stringify({ ...answer.body, requestId: "", status: answer.status }));
        expect(answer.headers.getSetCookie()).toEqual([]);
      }
    }
    expect([...seen]).toEqual([
      JSON.stringify({ ok: false, code: "order_unavailable", requestId: "", status: 404 }),
    ]);
    expect((await first.view(a)).status).toBe(200);
  });

  it("closes exactly at 30 days (E-02)", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const ref = await shopper.order();
    f.clock.advanceSeconds(GUEST_ACCESS_SECONDS - 1);
    expect((await shopper.view(ref)).status).toBe(200);
    f.clock.advanceSeconds(1);
    expect((await shopper.view(ref)).code).toBe("order_unavailable");
    // The cookie of an order that can't be opened is dropped at the next start.
    await shopper.start();
    expect(shopper.cookies.has(`av_order_sim_${ref}`)).toBe(false);
  });

  it("ends access at once when removed, also for a copied cookie (E-07)", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const ref = await shopper.order();
    const copy = new Shopper(f);
    for (const entry of shopper.cookies) copy.cookies.set(...entry);
    expect((await copy.view(ref)).status).toBe(200);
    expect((await shopper.call("POST orders/[ref]/forget", ref)).data).toEqual({});
    expect(shopper.cookies.size).toBe(0);
    expect((await copy.view(ref)).code).toBe("order_unavailable");
    // Sending the order again is no way around it, with the same or with changed details.
    for (const name of ["Madeup Buyer", "Someone Else"]) {
      const again = await copy.submit(ref, { buyer: { name, phone: KNOWN_NUMBER } });
      expect(again).toMatchObject({ status: 404, code: "order_unavailable" });
    }
    expect((await copy.start()).data.recent).toBeNull();
    // The order itself goes on.
    expect(f.rows("orders")[0]!.status).toBe("queued");
  });

  it("keeps the secret out of everything but the protected cookie (E-03)", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const started = await shopper.start();
    const cookie = started.headers.getSetCookie()[0]!;
    expect(cookie).toMatch(
      /^av_order_sim_[0-9a-f]{32}=[\w-]+; Path=\/; Max-Age=2599200; HttpOnly; Secure; SameSite=Lax$/,
    );
    const placed = await shopper.submit(started.data.ref);
    const viewed = await shopper.view(started.data.ref);
    const value = cookie.slice(cookie.indexOf("=") + 1, cookie.indexOf(";"));
    const visible = JSON.stringify([
      started.body,
      placed.body,
      viewed.body,
      f.store.snapshot(),
      f.logs,
    ]);
    expect(visible).not.toContain(value);
    // The reference leads to no row: it is not stored anywhere.
    expect(JSON.stringify(f.store.snapshot())).not.toContain(started.data.ref);
    // A view never counts a use or writes anything.
    const before = f.store.snapshot();
    await shopper.view(started.data.ref);
    expect(f.store.snapshot()).toEqual(before);
  });

  it("holds at most ten orders and drops only what is no longer needed", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const refs: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      shopper.runtime = f.runtimeFor({ address: `198.51.100.${i}` });
      refs.push(await shopper.order());
    }
    expect((await shopper.start()).code).toBe("too_many_orders_here");
    for (const ref of refs) expect((await shopper.view(ref)).status).toBe(200);
    await shopper.call("POST orders/[ref]/forget", refs[0]);
    expect((await shopper.start()).status).toBe(200);

    const other = new Shopper(f);
    const forms: string[] = [];
    for (let i = 0; i < 6; i += 1) forms.push((await other.start()).data.ref);
    // Several tabs opened together all stay usable.
    expect(other.cookies.size).toBe(6);
    expect((await other.submit(forms[0]!)).status).toBe(200);
    for (let i = 0; i < 12; i += 1) await other.start();
    // Orders and open forms together stay within the limit.
    expect(other.cookies.size).toBe(10);
    await other.call("POST orders/[ref]/forget", forms[0]);
    f.clock.advanceSeconds(10 * 60);
    await other.start();
    expect(other.cookies.size).toBe(3);
    f.clock.advanceSeconds(2 * 60 * 60);
    await other.start();
    expect(other.cookies.size).toBe(1);
  });

  it("gives a guest nothing in the admin area, and an admin nothing here (E-04)", async () => {
    const f = await checkoutFixture();
    const shopper = new Shopper(f);
    const ref = await shopper.order();
    const admin = await adminFixture();
    const guestInAdmin = new Browser(admin);
    for (const entry of shopper.cookies) guestInAdmin.cookies.set(...entry);
    expect((await guestInAdmin.call("GET me")).code).toBe("session_required");
    const headers = guestInAdmin.request("GET me").headers;
    expect(await authorizePage(headers, "overview.read", { runtime: admin.runtime })).toMatchObject(
      {
        status: "signin",
      },
    );
    const owner = await signedIn(admin, "owner");
    const adminHere = new Shopper(f);
    for (const entry of owner.cookies) adminHere.cookies.set(...entry);
    expect((await adminHere.view(ref)).code).toBe("order_unavailable");
  });
});

describe("page data", () => {
  it("gives the form its choices, and the order page nothing personal", async () => {
    const f = await checkoutFixture();
    const offer = await orderFormPage(new Headers(), PRODUCT, f.runtime);
    expect(offer).toMatchObject({
      ok: true,
      data: {
        productName: "Birth report",
        languages: [{ code: "en", name: "English" }],
        emailOffered: false,
        notice: { version: details().noticeVersion },
      },
    });
    for (const slug of ["nope", "../admin", ""]) {
      expect(await orderFormPage(new Headers(), slug, f.runtime)).toMatchObject({
        code: "product_unavailable",
      });
    }
    expect(await orderFormPage(new Headers(), PRODUCT, null)).toMatchObject({
      code: "ordering_paused",
    });
    const shopper = new Shopper(f);
    const ref = await shopper.order();
    const page = await myOrderPage(
      shopper.request("GET orders/[ref]", ref).headers,
      ref,
      f.runtime,
    );
    expect(page.ok).toBe(true);
    expect(JSON.stringify(page)).not.toMatch(/Madeup|90000/);
    expect(await myOrderPage(new Headers(), ref, f.runtime)).toMatchObject({
      code: "order_unavailable",
    });
  });
});
