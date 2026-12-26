/**
 * End-to-end integration tests for Phase 15 section 6: dedicated progress projection, PDF
 * verification fallback, and one-use second-device read-only transfer. No network.
 */
import { describe, expect, it } from "vitest";
import { createLogger } from "@arthaveda/core";
import { createSimulatedSender } from "@arthaveda/astrology";
import { SERVICE_ACCESS_MATRIX, pdfFileId } from "@arthaveda/database";
import {
  handleCheckout,
  heldOrder,
  myReportPage,
  type CheckoutRouteName,
} from "@arthaveda/checkout";
import { handleDeliveryRequest } from "../../functions/delivery-engine/src/handler.ts";
import { handleReportRequest } from "../../functions/report-engine/src/handler.ts";
import { KEYS } from "./admin-fixture.ts";
import {
  ORIGIN,
  Shopper,
  checkoutFixture,
  details,
  type CheckoutFixture,
} from "./checkout-fixture.ts";
import { filesOf, quickPdf } from "./pdf-fixture.ts";

const drain = {
  method: "POST",
  body: JSON.stringify({ version: 1, action: "drain", limit: 5 }),
};

async function runOrderToCompleted(f: CheckoutFixture) {
  const { store, clock } = f;
  const calculation = {
    sender: createSimulatedSender(),
    keys: KEYS,
    timeoutMs: 40,
    sleep: async () => undefined,
  };
  const logger = createLogger(() => undefined);
  const files = filesOf(store);
  await handleReportRequest(drain, {
    store,
    clock,
    logger,
    calculation,
    pdf: { maker: quickPdf(), files },
  });
  await handleDeliveryRequest(drain, { store, clock, keys: KEYS, files, logger });
}

function cookieHeaderOf(shopper: Shopper) {
  return [...shopper.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
}

function headersOf(shopper: Shopper) {
  return new Headers({
    host: "127.0.0.1:3187",
    cookie: cookieHeaderOf(shopper),
  });
}

async function rawCall(shopper: Shopper, route: CheckoutRouteName, ref = "", body?: unknown) {
  const response = await handleCheckout(
    route,
    shopper.request(route, ref, body === undefined ? {} : { body }),
    { runtime: shopper.runtime },
  );
  for (const header of response.headers.getSetCookie()) {
    const [pair] = header.split(";") as [string];
    const at = pair.indexOf("=");
    if (pair.slice(at + 1)) shopper.cookies.set(pair.slice(0, at), pair.slice(at + 1));
    else shopper.cookies.delete(pair.slice(0, at));
  }
  const contentType = response.headers.get("content-type") ?? "";
  const parsed = contentType.includes("application/json")
    ? ((await response.json()) as Record<string, any>) // eslint-disable-line @typescript-eslint/no-explicit-any
    : null;
  return { status: response.status, headers: response.headers, body: parsed, response };
}

describe("second-device access boundaries", () => {
  it("keeps job reads out of guest_checkout and isolates transfer and progress identities", () => {
    expect(SERVICE_ACCESS_MATRIX.guest_checkout.read).not.toContain("jobs");
    const matrix = SERVICE_ACCESS_MATRIX;
    expect(matrix.order_progress).toEqual({
      read: ["jobs"],
      write: [],
      listBy: { jobs: "orderId" },
    });
    expect(matrix.guest_transfer.read).not.toContain("customers");
    expect(matrix.guest_transfer.read).not.toContain("birth_profiles");
    expect(matrix.guest_transfer.read).not.toContain("consents");
    expect(matrix.guest_transfer.read).not.toContain("jobs");
    expect(matrix.guest_transfer.read).not.toContain("reports");
    expect(matrix.guest_transfer.write).not.toContain("orders");
    expect(matrix.guest_transfer.write).not.toContain("customers");
  });
});

describe("one-use second-device transfer", () => {
  it("issues once, redeems once into a read-only cookie, shares PDF limits, and blocks onward actions", async () => {
    const f = await checkoutFixture();
    const owner = new Shopper(f);
    const ownerRef = await owner.order(
      details({
        buyer: { name: "Madeup Buyer", phone: "9000000001" },
        subject: { ...details().subject, birthDate: "1987-11-23", birthTime: "10:47" },
      }),
    );

    // Requires explicit confirmation.
    const unconfirmed = await rawCall(owner, "POST orders/[ref]/transfer", ownerRef, {
      confirm: false,
    });
    expect(unconfirmed.status).toBe(400);

    const issued = await rawCall(owner, "POST orders/[ref]/transfer", ownerRef, {
      confirm: true,
    });
    expect(issued.status).toBe(200);
    const { reference, expiresAt } = issued.body!.data as { reference: string; expiresAt: string };
    expect(reference).toMatch(/^[0-9a-f]{64}\.[A-Za-z0-9_-]{40,512}$/);
    expect(Date.parse(expiresAt) - f.clock.nowMs()).toBe(10 * 60 * 1000);
    expect(issued.headers.get("cache-control")).toBe("private, no-store");
    expect(issued.headers.get("referrer-policy")).toBe("no-referrer");

    // Token stored as keyed hash only (never plaintext secret or envelope).
    const tokenRows = f.rows("access_tokens");
    expect(JSON.stringify(tokenRows)).not.toContain(reference.split(".")[0]!);
    expect(JSON.stringify(tokenRows)).not.toContain(reference.split(".")[1]!);
    expect(tokenRows.every((t) => t.purpose === "guest_order")).toBe(true);

    // Owner cannot clear a read-only cookie.
    expect((await rawCall(owner, "POST orders/[ref]/clear", ownerRef, {})).body?.code).toBe(
      "order_unavailable",
    );

    // Redeem on a fresh second device.
    const device2 = new Shopper(f);
    const redeemed = await rawCall(device2, "POST checkout/transfer/redeem", "", { reference });
    expect(redeemed.status).toBe(200);
    const { ref: roRef, expiresAt: roExpiresAt } = redeemed.body!.data as {
      ref: string;
      expiresAt: string;
    };
    expect(roRef).not.toBe(ownerRef);
    expect(Date.parse(roExpiresAt) - f.clock.nowMs()).toBe(24 * 60 * 60 * 1000);

    const setCookie = redeemed.headers.getSetCookie()[0]!;
    expect(setCookie).toContain(`av_order_ro_sim_${roRef}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");

    // Replay is refused with the same unavailable response.
    const device3 = new Shopper(f);
    const replay = await rawCall(device3, "POST checkout/transfer/redeem", "", { reference });
    expect(replay.status).toBe(404);
    expect(replay.body?.code).toBe("order_unavailable");

    // Read-only device can view status and sees restricted actions.
    const roView = await rawCall(device2, "GET orders/[ref]", roRef);
    expect(roView.status).toBe(200);
    expect(roView.body!.data.progress).toMatchObject({
      stage: "queued",
      access: "read_only",
      canRefreshAutomatically: true,
    });
    expect(roView.body!.data.progress.allowedActions).toEqual(["clear_device"]);
    expect(roView.body!.data.canCancel).toBe(false);

    // Read-only device is excluded from cancel, forget, onward transfer and account linking.
    expect(
      (await rawCall(device2, "POST orders/[ref]/cancel", roRef, { confirm: true })).body?.code,
    ).toBe("order_unavailable");
    expect((await rawCall(device2, "POST orders/[ref]/forget", roRef, {})).body?.code).toBe(
      "order_unavailable",
    );
    expect(
      (await rawCall(device2, "POST orders/[ref]/transfer", roRef, { confirm: true })).body?.code,
    ).toBe("order_unavailable");
    expect(await heldOrder(f.runtime, headersOf(device2), roRef)).toBeNull();

    // Complete the order and verify report + PDF access and shared 10/hour download limit.
    await runOrderToCompleted(f);
    const roReport = await myReportPage(headersOf(device2), roRef, f.runtime);
    expect(roReport.ok).toBe(true);

    // 10 downloads total across owner + read-only second device.
    for (let i = 0; i < 6; i += 1) {
      const dl = await rawCall(owner, "GET orders/[ref]/pdf", ownerRef);
      expect(dl.status).toBe(200);
    }
    for (let i = 0; i < 4; i += 1) {
      const dl = await rawCall(device2, "GET orders/[ref]/pdf", roRef);
      expect(dl.status).toBe(200);
    }
    const overLimit = await rawCall(device2, "GET orders/[ref]/pdf", roRef);
    expect(overLimit.status).toBe(429);
    expect(overLimit.body?.code).toBe("busy");

    // Second device clearing its own cookie leaves owner intact.
    const copiedCookies = new Map(device2.cookies);
    const cleared = await rawCall(device2, "POST orders/[ref]/clear", roRef, {});
    expect(cleared.status).toBe(200);
    copiedCookies.forEach((value, key) => device2.cookies.set(key, value));
    expect((await rawCall(device2, "GET orders/[ref]", roRef)).body?.code).toBe(
      "order_unavailable",
    );
    expect((await rawCall(owner, "GET orders/[ref]", ownerRef)).status).toBe(200);
  });

  it("allows only one winner during simultaneous redemption", async () => {
    const f = await checkoutFixture();
    const owner = new Shopper(f);
    const ownerRef = await owner.order(details());
    const issued = await rawCall(owner, "POST orders/[ref]/transfer", ownerRef, { confirm: true });
    const { reference } = issued.body!.data as { reference: string };

    const a = new Shopper(f);
    const b = new Shopper(f);
    const [first, second] = await Promise.all([
      rawCall(a, "POST checkout/transfer/redeem", "", { reference }),
      rawCall(b, "POST checkout/transfer/redeem", "", { reference }),
    ]);
    const statuses = [first.status, second.status].sort((x, y) => x - y);
    expect(statuses).toEqual([200, 404]);
  });

  it("rejects tampered envelopes, spliced secrets, cross-cookie swaps and expired references", async () => {
    const f = await checkoutFixture();
    const owner = new Shopper(f);
    const ownerRef = await owner.order(details());

    const one = (await rawCall(owner, "POST orders/[ref]/transfer", ownerRef, { confirm: true }))
      .body!.data.reference as string;
    const two = (await rawCall(owner, "POST orders/[ref]/transfer", ownerRef, { confirm: true }))
      .body!.data.reference as string;
    const [secret1, env1] = one.split(".") as [string, string];
    const [, env2] = two.split(".") as [string, string];

    const stranger = new Shopper(f);
    // Spliced envelope from reference two onto secret one.
    expect(
      (
        await rawCall(stranger, "POST checkout/transfer/redeem", "", {
          reference: `${secret1}.${env2}`,
        })
      ).body?.code,
    ).toBe("order_unavailable");
    // Tampered envelope.
    const flipped = `${env1.slice(0, -1)}${env1.endsWith("A") ? "B" : "A"}`;
    expect(
      (
        await rawCall(stranger, "POST checkout/transfer/redeem", "", {
          reference: `${secret1}.${flipped}`,
        })
      ).body?.code,
    ).toBe("order_unavailable");
    // Raw owner token/cookie value cannot be redeemed.
    const ownerCookieValue = owner.cookies.get(`av_order_sim_${ownerRef}`)!;
    expect(
      (
        await rawCall(stranger, "POST checkout/transfer/redeem", "", {
          reference: ownerCookieValue,
        })
      ).body?.code,
    ).toBe("order_unavailable");
    // Owner cookie placed under read-only cookie name fails decryption.
    stranger.cookies.set(`av_order_ro_sim_${ownerRef}`, ownerCookieValue);
    expect((await rawCall(stranger, "GET orders/[ref]", ownerRef)).body?.code).toBe(
      "order_unavailable",
    );

    // Reference expires after 10 minutes.
    f.clock.advanceSeconds(10 * 60 + 1);
    expect(
      (await rawCall(stranger, "POST checkout/transfer/redeem", "", { reference: one })).body?.code,
    ).toBe("order_unavailable");

    // Read-only cookie expires after 24 hours even while parent still has ~29 days left.
    const fresh = (await rawCall(owner, "POST orders/[ref]/transfer", ownerRef, { confirm: true }))
      .body!.data.reference as string;
    const device = new Shopper(f);
    const { ref: roRef } = (
      await rawCall(device, "POST checkout/transfer/redeem", "", { reference: fresh })
    ).body!.data;
    expect((await rawCall(device, "GET orders/[ref]", roRef)).status).toBe(200);
    f.clock.advanceSeconds(24 * 60 * 60 + 1);
    expect((await rawCall(device, "GET orders/[ref]", roRef)).body?.code).toBe("order_unavailable");
    expect((await rawCall(owner, "GET orders/[ref]", ownerRef)).status).toBe(200);
  });

  it("caps both transfer and read-only expiry to the parent grant and revokes immediately on forget or cancel", async () => {
    const f = await checkoutFixture();
    const owner = new Shopper(f);
    const ownerRef = await owner.order(details());

    // Parent has 4 minutes left: both transfer reference and read-only cookie are capped to 4 minutes.
    f.clock.advanceSeconds(30 * 24 * 60 * 60 - 240);
    const issued = (await rawCall(owner, "POST orders/[ref]/transfer", ownerRef, { confirm: true }))
      .body!.data;
    expect(Date.parse(issued.expiresAt) - f.clock.nowMs()).toBe(240 * 1000);

    const device = new Shopper(f);
    const redeemed = (
      await rawCall(device, "POST checkout/transfer/redeem", "", { reference: issued.reference })
    ).body!.data;
    expect(Date.parse(redeemed.expiresAt) - f.clock.nowMs()).toBe(240 * 1000);

    // Also verify immediate revocation on owner forget.
    const f2 = await checkoutFixture();
    const owner2 = new Shopper(f2);
    const ref2 = await owner2.order(details());
    const unusedRef = (await rawCall(owner2, "POST orders/[ref]/transfer", ref2, { confirm: true }))
      .body!.data.reference as string;
    const activeRef = (await rawCall(owner2, "POST orders/[ref]/transfer", ref2, { confirm: true }))
      .body!.data.reference as string;
    const second = new Shopper(f2);
    const { ref: ro2 } = (
      await rawCall(second, "POST checkout/transfer/redeem", "", { reference: activeRef })
    ).body!.data;
    expect((await rawCall(second, "GET orders/[ref]", ro2)).status).toBe(200);

    await rawCall(owner2, "POST orders/[ref]/forget", ref2, {});
    expect((await rawCall(second, "GET orders/[ref]", ro2)).body?.code).toBe("order_unavailable");
    expect(
      (
        await rawCall(new Shopper(f2), "POST checkout/transfer/redeem", "", {
          reference: unusedRef,
        })
      ).body?.code,
    ).toBe("order_unavailable");

    // And immediate revocation on owner cancel.
    const f3 = await checkoutFixture();
    const owner3 = new Shopper(f3);
    const ref3 = await owner3.order(details());
    const cancelRef = (await rawCall(owner3, "POST orders/[ref]/transfer", ref3, { confirm: true }))
      .body!.data.reference as string;
    const third = new Shopper(f3);
    const { ref: ro3 } = (
      await rawCall(third, "POST checkout/transfer/redeem", "", { reference: cancelRef })
    ).body!.data;
    await rawCall(owner3, "POST orders/[ref]/cancel", ref3, { confirm: true });
    expect((await rawCall(third, "GET orders/[ref]", ro3)).body?.code).toBe("order_unavailable");
  });

  it("keeps web report readable and marks PDF unavailable when file verification fails", async () => {
    const f = await checkoutFixture();
    const owner = new Shopper(f);
    const ownerRef = await owner.order(
      details({
        buyer: { name: "Madeup Buyer", phone: "9000000001" },
        subject: { ...details().subject, birthDate: "1987-11-23", birthTime: "10:47" },
      }),
    );
    await runOrderToCompleted(f);

    const reportRow = f.rows("reports").at(-1)!;
    await filesOf(f.store).remove(pdfFileId(reportRow.$id));

    const view = await rawCall(owner, "GET orders/[ref]", ownerRef);
    expect(view.status).toBe(200);
    expect(view.body!.data.hasReport).toBe(true);
    expect(view.body!.data.progress).toMatchObject({
      stage: "completed",
      pdfAvailable: false,
      canRefreshAutomatically: false,
    });
    expect(view.body!.data.progress.allowedActions).toContain("read_report");
    expect(view.body!.data.progress.allowedActions).not.toContain("download_pdf");

    const reportPage = await myReportPage(headersOf(owner), ownerRef, f.runtime);
    expect(reportPage.ok).toBe(true);
    if (reportPage.ok) expect(reportPage.data.pdf).toBeNull();

    const pdfDownload = await rawCall(owner, "GET orders/[ref]/pdf", ownerRef);
    expect(pdfDownload.status).toBe(409);
    expect(pdfDownload.body?.code).toBe("no_pdf");

    // Origin check blocks cross-origin transfer calls.
    const badOrigin = await handleCheckout(
      "POST orders/[ref]/transfer",
      owner.request("POST orders/[ref]/transfer", ownerRef, {
        body: { confirm: true },
        headers: { origin: "https://evil.example" },
      }),
      { runtime: f.runtime },
    );
    expect(badOrigin.status).toBe(403);
    expect(ORIGIN).not.toBe("https://evil.example");
  });
});
