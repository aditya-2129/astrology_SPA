/** The content endpoints: who may do what, and what is recorded about it. */
import { describe, expect, it } from "vitest";
import { StoreError } from "@arthaveda/core";
import type { ContentCard, ContentOverview, ContentVersion } from "@arthaveda/admin/contract";
import {
  DHAN_YOG_CONTENT,
  activeContentPin,
  countOrdersUsing,
  createContentRepository,
  scopedStore,
  type RowStore,
} from "@arthaveda/database";
import { activityText } from "../../apps/web/src/lib/admin-text.ts";
import { approvalOf, waitingCards } from "../../apps/web/src/lib/content-text.ts";
import {
  Browser,
  adminFixture,
  key,
  signedIn,
  type AdminFixture,
  type AdminFixtureOptions,
} from "./admin-fixture.ts";
import { WITHOUT_TEXTS, orderInput } from "./config-fixture.ts";
import { contentOf, firstContent, refusedToday } from "./content-store-fixture.ts";

const NOTE = "Please soften this made-up sentence";

async function setup(options: AdminFixtureOptions = {}) {
  const f = await adminFixture({ ...options, store: { start: WITHOUT_TEXTS, ...options.store } });
  await contentOf(f.store, DHAN_YOG_CONTENT).importer.importItems(firstContent());
  return f;
}
const list = async (browser: Browser) =>
  (await browser.call("GET content")).data as ContentOverview;
const cards = (data: ContentOverview) => data.chapters.flatMap((c) => c.cards);
const cardOf = (data: ContentOverview, name: string): ContentCard =>
  cards(data).find((c) => c.key === name)!;
const approve = (browser: Browser, items: unknown, idempotencyKey = key()) =>
  browser.call("POST content/approve", { body: { items, idempotencyKey } });
const itemsOf = (card: ContentCard) => approvalOf([card], 45).items;

async function approveAll(browser: Browser) {
  for (const chapter of (await list(browser)).chapters) {
    // A chapter with more than 45 rows takes more than one approval, as on the screen.
    for (let waiting = waitingCards(chapter.cards); waiting.length > 0;) {
      const { cards: taken, items } = approvalOf(waiting, 45);
      expect(taken).toBeGreaterThan(0);
      expect((await approve(browser, items)).data).toEqual({
        approved: items.length,
        replayed: false,
      });
      waiting = waiting.slice(taken);
    }
  }
}
const preview = async (browser: Browser, body = {}) =>
  (await browser.call("POST content/preview", { body })).data;
async function publish(browser: Browser, idempotencyKey = key()) {
  const { checksum, expectedActivation } = await preview(browser);
  return browser.call("POST content/publish", {
    body: { approvedChecksum: checksum, expectedActivation, idempotencyKey },
  });
}
const withdraw = (browser: Browser, version: ContentVersion, idempotencyKey = key()) =>
  browser.call("POST content/items/[id]/withdraw", {
    path: `content/items/${version.id}/withdraw`,
    body: { expectedRev: version.rev, reason: "wrong", idempotencyKey },
  });
const sendBack = (browser: Browser, version: ContentVersion, note = NOTE) =>
  browser.call("POST content/items/[id]/send-back", {
    path: `content/items/${version.id}/send-back`,
    body: { expectedRev: version.rev, note, idempotencyKey: key() },
  });
const recorded = (f: AdminFixture) =>
  f
    .auditRows()
    .filter((r) => String(r.actionCode).startsWith("content."))
    .map((r) => `${r.actionCode}:${r.outcome}`);

describe("who may do what", () => {
  it("lets only the owner decide, lets editors read, and shows others nothing", async () => {
    const f = await setup();
    const reader = await signedIn(f, "administrator");
    const data = await list(reader);
    const card = cardOf(data, "dhan.second_in_eleventh");
    expect((await approve(reader, itemsOf(card))).code).toBe("forbidden");
    expect((await sendBack(reader, card.en[0]!)).code).toBe("forbidden");
    expect((await withdraw(reader, card.en[0]!)).code).toBe("forbidden");
    expect((await reader.call("POST content/preview")).code).toBe("forbidden");
    expect((await publishBlind(reader)).code).toBe("forbidden");
    const support = await signedIn(f, "support");
    expect((await support.call("GET content")).code).toBe("forbidden");
    expect(recorded(f).every((entry) => entry.endsWith(".refused:denied"))).toBe(true);
    expect((await list(reader)).releaseNumber).toBeNull();
    expect(cardOf(await list(reader), card.key)).toEqual(card);
  });

  const publishBlind = (browser: Browser) =>
    browser.call("POST content/publish", {
      body: { approvedChecksum: "0".repeat(64), expectedActivation: 0, idempotencyKey: key() },
    });

  it("asks for a new code before approving, publishing and withdrawing", async () => {
    const f = await setup();
    const owner = await signedIn(f, "owner");
    const card = cardOf(await list(owner), "dhan.second_in_eleventh");
    f.clock.advanceSeconds(11 * 60);
    expect((await approve(owner, itemsOf(card))).code).toBe("fresh_auth_required");
    expect((await withdraw(owner, card.en[0]!)).code).toBe("fresh_auth_required");
    expect((await publishBlind(owner)).code).toBe("fresh_auth_required");
    expect(cardOf(await list(owner), card.key)).toEqual(card);
  });
});

describe("reading and approving", () => {
  it("shows every rule and text once, in both languages, with what the check found", async () => {
    const f = await setup();
    const data = await list(await signedIn(f, "owner"));
    const all = cards(data).flatMap((c) => [...c.rule, ...c.en, ...c.hi]);
    expect(all).toHaveLength(firstContent().length);
    expect(new Set(all.map((v) => v.id)).size).toBe(all.length);
    expect(cards(data).every((c) => c.en.length === 1 && c.hi.length === 1)).toBe(true);
    expect(all.every((v) => v.check?.note && v.status === "ai_checked")).toBe(true);
    const rule = cardOf(data, "dhan.second_in_eleventh").rule[0]!;
    expect(rule.lines.length).toBeGreaterThan(0);
    expect(rule.sources[0]!.verses).toContain("24.23");
    // Everything else under the checksum that is approved.
    expect(rule.facts.join(" ")).toMatch(/good sign for wealth.*border.*Place in its chapter/);
    expect(cardOf(data, "words.names").en[0]!.words).toMatchObject({ "sign.aries": "Aries" });
    // One approval takes 45 rows, a whole card or none of it. The rest waits for the next one.
    for (const c of data.chapters) {
      const { cards: taken, items } = approvalOf(c.cards, 45);
      expect(taken).toBeGreaterThan(Math.min(c.cards.length, 15) - 1);
      expect(items.length).toBeLessThanOrEqual(45);
    }
  });

  it("approves a rule with its texts once, whatever is repeated", async () => {
    const f = await setup();
    const owner = await signedIn(f, "owner");
    const items = itemsOf(cardOf(await list(owner), "dhan.second_in_eleventh"));
    const same = key();
    expect((await approve(owner, items, same)).data).toEqual({ approved: 3, replayed: false });
    expect((await approve(owner, items, same)).data).toEqual({ approved: 3, replayed: true });
    expect(recorded(f)).toEqual(["content.approved:success"]);
    expect((await approve(owner, items)).code).toBe("stale");
  });

  it("approves nothing when one of them changed in the meantime", async () => {
    const f = await setup();
    const owner = await signedIn(f, "owner");
    const data = await list(owner);
    const [one, two] = [cardOf(data, "dhan.second_in_eleventh"), cardOf(data, "dhan.sunapha")];
    expect((await sendBack(owner, two!.hi[0]!)).ok).toBe(true);
    expect((await approve(owner, [...itemsOf(one!), ...itemsOf(two!)])).code).toBe("stale");
    const after = await list(owner);
    expect(cardOf(after, one!.key)).toEqual(one);
    expect(cardOf(after, two!.key).hi[0]!.ownerNote).toBe(NOTE);
  });

  it("refuses other words than were read, too many, and extra fields", async () => {
    const f = await setup();
    const owner = await signedIn(f, "owner");
    const [item] = itemsOf(cardOf(await list(owner), "dhan.sunapha"));
    expect((await approve(owner, [{ ...item!, checksum: "0".repeat(64) }])).code).toBe("stale");
    expect((await approve(owner, [{ ...item!, status: "approved" }])).code).toBe("invalid_request");
    expect((await approve(owner, [])).code).toBe("invalid_request");
    expect((await approve(owner, Array(46).fill(item))).code).toBe("limit");
    expect((await approve(owner, [item, item])).code).toBe("invalid_request");
  });

  it("keeps the note with the text and never in the log", async () => {
    const f = await setup();
    const owner = await signedIn(f, "owner");
    const text = cardOf(await list(owner), "dhan.sunapha").en[0]!;
    expect((await sendBack(owner, text, "Call 9876543210 today")).code).toBe("config_invalid");
    expect((await sendBack(owner, text)).ok).toBe(true);
    expect(JSON.stringify(f.auditRows()) + f.logs.join()).not.toMatch(/soften|98765/);
  });
});

describe("publishing", () => {
  it("publishes, replaces and goes back, each with its entry in the log", async () => {
    const f = await setup();
    const owner = await signedIn(f, "owner");
    expect((await owner.call("POST content/preview")).code).toBe("config_invalid");
    await approveAll(owner);
    const first = await preview(owner);
    expect(first).toMatchObject({ rules: 167, changed: [], removed: [], waiting: [] });
    expect((await publish(owner)).data).toEqual({ activation: 1, releaseNumber: 1 });
    const live = cardOf(await list(owner), "dhan.sunapha");
    expect([live.rule[0], live.en[0], live.hi[0]].every((v) => v!.isLive)).toBe(true);

    expect((await withdraw(owner, live.rule[0]!)).ok).toBe(true);
    const next = await preview(owner);
    expect(next.removed).toEqual(["dhan.sunapha", "dhan.sunapha/en", "dhan.sunapha/hi"]);
    expect((await publish(owner)).data).toEqual({ activation: 2, releaseNumber: 2 });
    // Release 1 holds the withdrawn rule.
    expect((await owner.call("POST content/preview", { body: { toRelease: 1 } })).code).toBe(
      "invalid_transition",
    );

    const other = cardOf(await list(owner), "dhan.khadga");
    expect((await sendBack(owner, other.en[0]!)).code).toBe("invalid_transition");
    const history = (await owner.call("GET content/releases")).data.releases;
    expect(history.map((r: { activation: number }) => r.activation)).toEqual([2, 1]);
    expect(history[0].actorName).toBe("Made-up owner");
    expect(recorded(f)).toContain("content.withdrawn:success");
    expect(recorded(f).filter((entry) => entry === "content.published:success")).toHaveLength(2);
  });

  it("goes back to an earlier release", async () => {
    const f = await setup();
    const owner = await signedIn(f, "owner");
    const cardsNow = (await list(owner)).chapters;
    const late = cardOf(await list(owner), "dhan.sunapha");
    for (const chapter of cardsNow) {
      let rest = chapter.cards.filter((c) => c.key !== late.key);
      while (rest.length > 0) {
        const { cards: taken, items } = approvalOf(rest, 45);
        await approve(owner, items);
        rest = rest.slice(taken);
      }
    }
    await publish(owner);
    await approve(owner, itemsOf(late));
    await publish(owner);
    const back = await preview(owner, { toRelease: 1 });
    expect(back.removed).toHaveLength(3);
    const answer = await owner.call("POST content/rollback", {
      body: {
        toRelease: 1,
        approvedChecksum: back.checksum,
        expectedActivation: back.expectedActivation,
        idempotencyKey: key(),
      },
    });
    expect(answer.data).toEqual({ activation: 3, releaseNumber: 1 });
    expect((await list(owner)).releaseNumber).toBe(1);
  });

  it("lets one of two people win, and a repeated click publish once", async () => {
    const f = await setup();
    const owner = await signedIn(f, "owner");
    await approveAll(owner);
    const twin = new Browser(f, f.runtimeFor());
    for (const [name, value] of owner.cookies) twin.cookies.set(name, value);
    const answers = await Promise.all([publish(owner), publish(twin)]);
    expect(answers.map((a) => a.code ?? "done").sort()).toEqual(["done", "stale"]);
    const { checksum, expectedActivation } = await preview(owner);
    const body = { approvedChecksum: checksum, expectedActivation, idempotencyKey: key() };
    const twice = await Promise.all([
      owner.call("POST content/publish", { body }),
      twin.call("POST content/publish", { body }),
    ]);
    expect(twice.map((a) => a.data)).toEqual([
      { activation: 2, releaseNumber: 2 },
      { activation: 2, releaseNumber: 2 },
    ]);
  });

  it("changes nothing when the log cannot be written", async () => {
    let broken = false;
    const f = await setup({
      wrapStore: (store): RowStore => ({
        get: (table, id) => store.get(table, id),
        list: (table, query) => store.list(table, query),
        commit: async (operations) => {
          if (broken && operations.some((o) => o.table === "audit_logs")) {
            throw new StoreError("unavailable", "Made-up fault");
          }
          return store.commit(operations);
        },
      }),
    });
    const owner = await signedIn(f, "owner");
    const card = cardOf(await list(owner), "dhan.sunapha");
    broken = true;
    expect((await approve(owner, itemsOf(card))).code).toBe("unavailable");
    broken = false;
    expect(cardOf(await list(owner), card.key)).toEqual(card);
  });
});

describe("a release that today's checks refuse", () => {
  it("does not close the screen, and its bad text can be withdrawn", async () => {
    const f = await setup();
    const owner = await signedIn(f, "owner");
    await approveAll(owner);
    await publish(owner);
    const store = scopedStore(f.store, "content_reader");
    const pin = (await activeContentPin(store, DHAN_YOG_CONTENT))!;
    await refusedToday(f.store, pin, "dhan.sunapha");
    const data = await list(owner);
    expect(data).toMatchObject({ releaseNumber: 1, isLiveBroken: true });
    const bad = cardOf(data, "dhan.sunapha").en[0]!;
    expect(bad).toMatchObject({ isUsable: false, lines: [{ text: "You will be rich." }] });
    expect((await withdraw(owner, bad)).ok).toBe(true);
    expect((await publish(owner)).data).toEqual({ activation: 2, releaseNumber: 2 });
    expect((await list(owner)).isLiveBroken).toBe(false);
  });
});

describe("withdrawing", () => {
  it("counts the orders that wait with it, and nothing more about them", async () => {
    const f = await setup();
    const owner = await signedIn(f, "owner");
    await approveAll(owner);
    await publish(owner);
    const card = cardOf(await list(owner), "dhan.sunapha");
    const use = () =>
      owner.call("GET content/items/[id]/use", { path: `content/items/${card.rule[0]!.id}/use` });
    expect((await use()).data).toEqual({ orders: 0, stopsOrders: false });
    await f.orders.create(orderInput());
    await f.orders.create(orderInput());
    expect((await use()).data).toEqual({ orders: 2, stopsOrders: false });
    // An order that cannot be read counts, and stops nobody from withdrawing.
    const [first] = await f.store.list("orders", {});
    await f.store.commit([
      {
        kind: "update",
        table: "orders",
        rowId: first!.$id,
        data: { snapshotChecksum: "0".repeat(64) },
      },
    ]);
    expect((await use()).data.orders).toBe(2);
    // The second set's sentence about cancelled results stops orders too, once it is in use.
    const cards = await list(owner);
    for (const needed of [
      cardOf(cards, "frame.about").hi[0]!,
      cardOf(cards, "frame.cancelled").en[0]!,
    ]) {
      const asked = await owner.call("GET content/items/[id]/use", {
        path: `content/items/${needed.id}/use`,
      });
      expect(asked.data).toEqual({ orders: 2, stopsOrders: true });
    }
    const [rule] = await createContentRepository({
      store: scopedStore(f.store, "content_reader"),
      set: DHAN_YOG_CONTENT,
    }).listItems();
    // Only the unreadable one: nobody knows what it holds.
    expect(await countOrdersUsing(f.store, "another-set", rule!)).toBe(1);
    await expect(scopedStore(f.store, "content_impact").list("orders", {})).rejects.toThrow();
    await expect(scopedStore(f.store, "content_admin").list("orders", {})).rejects.toThrow();
  });

  it("answers nothing about an item that does not exist, and records no invented name", async () => {
    const f = await setup();
    const owner = await signedIn(f, "owner");
    const invented = "irl_00000000000000000000000000000000";
    const answer = await owner.call("POST content/items/[id]/withdraw", {
      path: `content/items/${invented}/withdraw`,
      body: { expectedRev: 0, reason: "wrong", idempotencyKey: key() },
    });
    expect(answer.code).toBe("not_found");
    expect(JSON.stringify(f.auditRows())).not.toContain(invented);
  });
});

it("says in Activity what happened", async () => {
  const f = await setup();
  const owner = await signedIn(f, "owner");
  await approveAll(owner);
  await publish(owner);
  const page = (await owner.call("GET audit", { path: "audit?group=content" })).data;
  const texts = page.records.map(activityText);
  expect(texts).toContain("Report texts published, release 1");
  expect(texts).toContain("42 rules and texts approved");
});
