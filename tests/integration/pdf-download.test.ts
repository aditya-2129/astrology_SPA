/** Who gets the PDF of a report: its own customer, the owner, and nobody else. No network. */
import { describe, expect, it } from "vitest";
import {
  DownloadFile,
  PDF_DOWNLOAD_LIMIT,
  StoreError,
  createLogger,
  isPrintable,
} from "@arthaveda/core";
import { createSimulatedSender } from "@arthaveda/astrology";
import { handleAccount } from "@arthaveda/accounts";
import { handleAdmin } from "@arthaveda/admin";
import type { ReportDetail } from "@arthaveda/admin/contract";
import {
  createCheckoutRuntime,
  handleCheckout,
  myReportPage,
  pdfFileName,
} from "@arthaveda/checkout";
import type { MemoryRowStore, RowStore } from "@arthaveda/database";
import { SOURCE_PLACE, hasAllLetters, lettersOf } from "@arthaveda/pdf";
import type { Clock } from "@arthaveda/core";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { handleDeliveryRequest } from "../../functions/delivery-engine/src/handler.ts";
import { handleReportRequest } from "../../functions/report-engine/src/handler.ts";
import { Customer, accountsFixture } from "./accounts-fixture.ts";
import {
  Browser,
  KEYS,
  adminFixture,
  signedIn,
  type AdminFixtureOptions,
} from "./admin-fixture.ts";
import { ORIGIN, Shopper, details } from "./checkout-fixture.ts";
import { publishNotices } from "./notices-fixture.ts";
import { filesOf, quickPdf } from "./pdf-fixture.ts";

const PERSON = "Madeup Person";
const HOUR = 3_600;
const DAY = 24 * HOUR;
const drain = { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 5 }) };
const born = (birthTime = "10:47") => ({
  buyer: { name: PERSON, phone: "9000000001" },
  subject: { ...details().subject, birthDate: "1987-11-23", birthTime },
});

async function work({ store, clock }: { store: MemoryRowStore; clock: Clock }, isDelivered = true) {
  const logger = createLogger(() => undefined);
  const files = filesOf(store);
  await handleReportRequest(drain, {
    ...{ store, clock, logger, pdf: { maker: quickPdf(), files } },
    calculation: {
      sender: createSimulatedSender(),
      keys: KEYS,
      timeoutMs: 40,
      sleep: async () => undefined,
    },
  });
  if (isDelivered) await handleDeliveryRequest(drain, { store, clock, keys: KEYS, files, logger });
}
const PAGE = { "sec-fetch-mode": "navigate" };
async function fetchPdf(shopper: Shopper, ref: string, headers: Record<string, string> = {}) {
  const request = shopper.request("GET orders/[ref]/pdf", ref, { headers });
  return handleCheckout("GET orders/[ref]/pdf", request, { runtime: shopper.runtime });
}
const codeOf = async (response: Response) => ((await response.json()) as { code: string }).code;

async function ready() {
  const f = await accountsFixture();
  const mine = new Customer(f);
  const ref = await mine.order(born());
  await work(f);
  const order = f.rows("orders").at(-1)!;
  const row = f.rows("reports").at(-1)!;
  return { f, mine, ref, order, row, files: filesOf(f.store) };
}

describe("a customer", () => {
  it("downloads the PDF of their own finished report, with private headers", async () => {
    const { f, mine, ref, order, row } = await ready();
    const answer = await fetchPdf(mine, ref);
    expect(answer.status).toBe(200);
    const bytes = Buffer.from(await answer.arrayBuffer());
    expect(bytes.toString()).toContain("%PDF-quick");
    expect(bytes.toString()).toContain(PERSON);
    expect(Object.fromEntries(answer.headers)).toMatchObject({
      "cache-control": "private, no-store",
      "content-type": "application/pdf",
      "content-length": String(bytes.length),
      "content-disposition": `attachment; filename="ArthaVeda-Dhan-Yog-${order.orderNumber}.pdf"`,
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex",
    });
    expect(JSON.stringify([...answer.headers])).not.toMatch(/Madeup|1987|ord_|rpt_/);
    const page = await myReportPage(
      new Headers({ cookie: [...mine.cookies].map((c) => c.join("=")).join("; ") }),
      ref,
      f.runtime,
    );
    expect(page.ok && page.data.pdf).toEqual({ pages: 11, sizeBytes: row.sizeBytes });
  });

  it("gets nothing before the delivery, and a stranger never does", async () => {
    const f = await accountsFixture();
    const mine = new Shopper(f);
    const ref = await mine.order(born());
    expect(await codeOf(await fetchPdf(mine, ref))).toBe("no_report");
    await work(f, false);
    expect(await codeOf(await fetchPdf(mine, ref))).toBe("no_report");
    await work(f);
    expect((await fetchPdf(mine, ref)).status).toBe(200);

    // The same refusal for a wrong cookie, no cookie, another order and one that does not exist.
    const stranger = new Shopper(f);
    const theirs = await stranger.order(born("11:47"));
    const [[name, value]] = [...mine.cookies].filter(([n]) => n.endsWith(ref)) as [
      [string, string],
    ];
    stranger.cookies.set(name.replace(ref, theirs), value);
    for (const at of [ref, theirs, "0".repeat(32)]) {
      const refused = await fetchPdf(stranger, at);
      expect(refused.status).toBe(404);
      expect(await codeOf(refused)).toBe("order_unavailable");
    }
    // Access that was given up ends for the PDF as well, also with a copy of the cookie.
    const copy = new Shopper(f);
    copy.cookies.set(name, value);
    await mine.call("POST orders/[ref]/forget", ref);
    expect((await fetchPdf(copy, ref)).status).toBe(404);
  });

  it("gets nothing once the time is over, also when no clean-up ran", async () => {
    const { f, mine, ref, files } = await ready();
    f.clock.advanceSeconds(181 * DAY);
    const answer = await fetchPdf(mine, ref);
    expect(answer.status).not.toBe(200);
    expect(files.files.size).toBe(1);
  });

  it("never gets a lost, changed or exchanged file, and reads an honest page instead", async () => {
    const { f, mine, ref, row, files } = await ready();
    const id = String(row.pdfFileId);
    const good = files.files.get(id)!;
    const half = { ...good, content: good.content.slice(0, 200) };
    for (const broken of [null, half, { ...good, content: "{}" }]) {
      if (broken) files.files.set(id, broken);
      else files.files.delete(id);
      const answer = await fetchPdf(mine, ref);
      expect([answer.status, await codeOf(answer)]).toEqual([409, "no_pdf"]);
    }
    expect(f.logs.filter((line) => line.includes("pdf_lost"))).toHaveLength(3);
    const page = await fetchPdf(mine, ref, PAGE);
    expect(page.status).toBe(303);
    expect(page.headers.get("location")).toBe(`/my-order/${ref}/report?pdf=later`);
    files.faults.read.push(true);
    expect((await fetchPdf(mine, ref)).status).toBe(503);
    files.files.set(id, good);
    await f.store.commit([
      { kind: "update", table: "reports", rowId: row.$id, data: { pdfChecksum: "0".repeat(64) } },
    ]);
    expect(await codeOf(await fetchPdf(mine, ref))).toBe("no_pdf");
  });

  it("can press the button a sensible number of times an hour, whichever way it is opened", async () => {
    const { f, mine, ref, order } = await ready();
    await mine.join();
    await mine.on("POST account/orders/[ref]/link", {}, ref);
    const account = (headers = {}) =>
      handleAccount(
        "GET account/orders/[ref]/pdf",
        mine.accountRequest("GET account/orders/[ref]/pdf", order.$id, { headers }),
        { runtime: f.accounts },
      );
    expect((await account()).status).toBe(200);
    for (let n = 1; n < PDF_DOWNLOAD_LIMIT.max; n += 1) {
      expect((await fetchPdf(mine, ref)).status).toBe(200);
    }
    const full = await fetchPdf(mine, ref);
    expect([full.status, await codeOf(full)]).toEqual([429, "busy"]);
    expect(Number(full.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await account()).status).toBe(429);
    expect((await account(PAGE)).headers.get("location")).toBe(
      `/account/orders/${order.$id}/report?pdf=busy`,
    );
    f.clock.advanceSeconds(HOUR);
    expect((await fetchPdf(mine, ref)).status).toBe(200);
    // The counter does not say whose order it is.
    expect(JSON.stringify(f.rows("usage_counters"))).not.toContain(order.$id);
  });

  it("reaches it through their own account only", async () => {
    const { f, mine, ref, order } = await ready();
    const ask = (customer: Customer, id = String(order.$id)) =>
      handleAccount(
        "GET account/orders/[ref]/pdf",
        customer.accountRequest("GET account/orders/[ref]/pdf", id),
        { runtime: customer.accounts },
      );
    expect(await codeOf(await ask(mine))).toBe("signed_out");
    await mine.join();
    expect(await codeOf(await ask(mine))).toBe("order_unavailable");
    await mine.on("POST account/orders/[ref]/link", {}, ref);
    const answer = await ask(mine);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-disposition")).toContain("ArthaVeda-Dhan-Yog-");
    const other = new Customer(f, f.accountsFor({ address: "203.0.113.9" }));
    await other.join("9000000002");
    for (const id of [String(order.$id), `ord_${"0".repeat(32)}`, "%2e%2e", "a b"]) {
      const refused = await ask(other, encodeURIComponent(id));
      expect([refused.status, await codeOf(refused)]).toEqual([404, "order_unavailable"]);
    }
  });
});

describe("the owner", () => {
  async function world(options: AdminFixtureOptions = {}) {
    const f = await adminFixture({ ...options, store: { forSale: true, ...options.store } });
    await publishNotices(f.store);
    const runtime = createCheckoutRuntime({
      mode: "simulated",
      fixtureStart: true,
      store: f.store,
      keys: KEYS,
      files: filesOf(f.store),
      guestSecret: Buffer.alloc(32, 3),
      origin: ORIGIN,
      clock: f.clock,
      logger: createLogger(() => undefined),
    });
    const shopper = new Shopper({ runtime } as never, runtime);
    await shopper.order(born());
    await work(f);
    const { $id: id } = Object.values(f.store.snapshot().tables.orders!).at(-1)!;
    return { f, id };
  }
  const ask = (b: Browser, id: string, query = "?version=1", headers = {}) =>
    handleAdmin(
      "GET reports/[id]/pdf",
      b.request("GET reports/[id]/pdf", { path: `reports/${id}/pdf${query}`, headers }),
      { runtime: b.runtime },
    );
  const detail = async (b: Browser, id: string) =>
    (await b.call("GET reports/[id]", { path: `reports/${id}` })).data as ReportDetail;
  const again = (b: Browser, id: string, body: object = {}) =>
    b.call("POST reports/[id]/pdf", { path: `reports/${id}/pdf`, body });

  it("opens the same file, on the record, and only with the right to read reports", async () => {
    const { f, id } = await world();
    const owner = await signedIn(f, "owner");
    const answer = await ask(owner, id);
    expect(answer.status).toBe(200);
    expect(Buffer.from(await answer.arrayBuffer()).toString()).toContain(PERSON);
    expect(answer.headers.get("content-disposition")).toMatch(
      /^attachment; filename="ArthaVeda-Report-[A-Z0-9-]+-V1\.pdf"$/,
    );
    const opened = f.auditRows().filter((r) => r.actionCode === "report.pdf_opened");
    expect(opened).toMatchObject([{ outcome: "success", resourceId: id }]);
    for (const role of ["administrator", "content", "support", "analyst"]) {
      const refused = await ask(await signedIn(f, role), id);
      expect([refused.status, await codeOf(refused)], role).toEqual([403, "forbidden"]);
    }
    const last = await signedIn(f, "owner");
    for (const query of ["", "?version=0", "?version=1&more=1"]) {
      expect((await ask(last, id, query)).status).toBe(400);
    }
    expect((await ask(last, id, "?version=2")).status).toBe(404);
    expect((await ask(last, "ord_nothing")).status).toBe(404);
    const page = await ask(last, "ord_nothing", "?version=1", PAGE);
    expect(page.headers.get("location")).toBe("/admin/reports/ord_nothing?pdf=later");
  });

  it("sends nothing when the opening cannot be written down", async () => {
    let isFailing = false;
    const wrapStore = (store: RowStore): RowStore => ({
      get: (table, id) => store.get(table, id),
      list: (table, query) => store.list(table, query),
      commit: (operations) => {
        const opens = operations.some(
          (op) => op.kind === "create" && op.data.actionCode === "report.pdf_opened",
        );
        if (isFailing && opens) throw new StoreError("unavailable", "Made-up failure");
        return store.commit(operations);
      },
    });
    const { f, id } = await world({ wrapStore });
    const owner = await signedIn(f, "owner");
    isFailing = true;
    expect((await ask(owner, id)).status).toBe(503);
  });

  it("has a lost PDF made again with a fresh code, and it is on the record", async () => {
    const { f, id } = await world();
    const owner = await signedIn(f, "owner");
    expect(await detail(owner, id)).toMatchObject({
      shown: { pdf: { pages: 11 }, isPdfBeingMade: false },
      may: { remakePdf: true },
    });
    filesOf(f.store).files.clear();
    expect((await ask(owner, id)).status).not.toBe(200);
    expect((await again(owner, id, { more: 1 })).code).toBe("invalid_request");
    expect((await again(owner, id)).data).toEqual({});
    expect(await detail(owner, id)).toMatchObject({
      order: { state: "delivered" },
      shown: { isPdfBeingMade: true },
      may: { remakePdf: false },
    });
    expect((await again(owner, id)).code).toBe("invalid_transition");
    await work(f);
    expect((await ask(owner, id)).status).toBe(200);
    expect((await detail(owner, id)).may.remakePdf).toBe(true);
    f.clock.advanceSeconds(11 * 60);
    expect((await again(owner, id)).code).toBe("fresh_auth_required");
    const recorded = f.auditRows().map((r) => `${r.actionCode}:${r.outcome}`);
    expect(recorded.filter((r) => r === "report.pdf_remade:success")).toHaveLength(1);
    expect(recorded).toContain("report.pdf_remade.refused:failed");
  });
});

describe("names", () => {
  it("of files hold the product and the order number only", () => {
    expect(pdfFileName("syn-dhan-yog", "AV-26-12AB")).toBe("ArthaVeda-Dhan-Yog-AV-26-12AB.pdf");
    expect(pdfFileName(undefined, "X1")).toBe("ArthaVeda-Report-X1.pdf");
    expect(pdfFileName('a"\r\nb', "X1")).toBe("ArthaVeda-Ab-X1.pdf");
    expect(() => new DownloadFile('a"b.pdf', Buffer.from(""))).toThrow();
  });

  const folder = join(SOURCE_PLACE.assets, "fonts");
  const fonts = readdirSync(folder)
    .filter((file) => file.endsWith(".ttf"))
    .map((file) => ({ file, letters: lettersOf(readFileSync(join(folder, file))) }));

  it("of people are taken only when the fonts have every letter", () => {
    for (let point = 0x20; point < 0x3000; point += 1) {
      const letter = String.fromCodePoint(point);
      if (!/\p{Assigned}/u.test(letter) || !isPrintable(letter)) continue;
      expect(hasAllLetters(letter, fonts), point.toString(16)).toBe(true);
    }
    for (const name of ["Asha O’Neil", "Zoë Łuczak", "आशा शर्मा", "श्री क्‍ष", "Madeup-Person"]) {
      expect(isPrintable(name), name).toBe(true);
    }
    for (const name of ["அருண்", "অরুণ", "محمد", "明", "Asha 😀"]) {
      expect(isPrintable(name), name).toBe(false);
    }
  });

  it("with other letters are refused in the order form, before anything is paid", async () => {
    const f = await accountsFixture();
    const mine = new Shopper(f);
    const { ref } = (await mine.start()).data as { ref: string };
    const tamil = { ...born(), buyer: { name: "அருண்", phone: "9000000001" } };
    expect((await mine.submit(ref, tamil)).body.fields).toEqual({ buyerName: "letters_unknown" });
    const forOther = {
      ...born(),
      subject: { ...born().subject, relation: "child" as const, name: "அருண்" },
    };
    expect((await mine.submit(ref, forOther)).body.fields).toEqual({
      subjectName: "letters_unknown",
    });
  });
});
