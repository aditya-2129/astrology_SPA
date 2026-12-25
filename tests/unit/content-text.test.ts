/** Small decisions of the content screens. */
import { describe, expect, it } from "vitest";
import type { ContentCard, ContentVersion } from "@arthaveda/admin/contract";
import {
  approvalOf,
  cardState,
  nextChapter,
  readable,
  shareText,
} from "../../apps/web/src/lib/content-text.ts";

let ids = 0;
const version = (over: Partial<ContentVersion> = {}): ContentVersion => ({
  id: `irl_${(ids += 1)}`,
  version: 1,
  status: "ai_checked",
  rev: 0,
  checksum: "c",
  isLive: false,
  lines: [],
  facts: [],
  isUsable: true,
  words: null,
  sources: [],
  sourcesDiffer: false,
  changed: null,
  safety: null,
  check: null,
  ownerNote: null,
  withdrawReason: null,
  ...over,
});
const card = (over: Partial<ContentVersion> = {}, key = "a.one"): ContentCard => ({
  key,
  rule: [version(over)],
  en: [version(over)],
  hi: [version(over)],
});

describe("what a card needs next", () => {
  it("follows the part that is furthest behind", () => {
    expect(cardState(card())).toBe("ai_checked");
    expect(cardState(card({ status: "approved" }))).toBe("approved");
    expect(cardState(card({ status: "approved", isLive: true }))).toBe("live");
    const approved = card({ status: "approved", isLive: true });
    expect(cardState({ ...approved, hi: [version()] })).toBe("ai_checked");
    expect(cardState({ ...card(), hi: [version({ ownerNote: "Too hard" })] })).toBe("sent_back");
    expect(cardState({ ...card(), en: [version({ status: "draft" })] })).toBe("draft");
    expect(cardState({ ...card(), hi: [] })).toBe("draft");
    // Words that today's checks refuse cannot be approved.
    expect(cardState(card({ isUsable: false }))).toBe("draft");
    expect(cardState({ ...approved, en: [version({ status: "withdrawn" })] })).toBe("withdrawn");
  });
});

describe("one approval", () => {
  it("never splits a rule from its two texts", () => {
    const cards = Array.from({ length: 5 }, (_, at) => card({}, `a.card_${at}`));
    expect(approvalOf(cards, 45)).toMatchObject({ cards: 5, items: { length: 15 } });
    expect(approvalOf(cards, 8)).toMatchObject({ cards: 2, items: { length: 6 } });
    expect(approvalOf(cards, 2)).toEqual({ cards: 0, items: [] });
  });

  it("sends only the parts that still wait", () => {
    const one = { ...card(), rule: [version({ status: "approved" })] };
    expect(approvalOf([one], 45).items.map((i) => i.id)).toEqual([one.en[0]!.id, one.hi[0]!.id]);
  });
});

describe("words", () => {
  it("goes to the next chapter that waits, and starts again at the top", () => {
    const done = card({ status: "approved" });
    const data = {
      activation: 0,
      releaseNumber: null,
      publishedAt: null,
      publishedByName: null,
      isLiveBroken: false,
      chapters: [
        { key: "one", cards: [card()] },
        { key: "two", cards: [done] },
        { key: "three", cards: [card()] },
      ],
    };
    expect(nextChapter(data, null)).toBe("one");
    expect(nextChapter(data, "one")).toBe("three");
    expect(nextChapter(data, "three")).toBe("one");
    expect(nextChapter({ ...data, chapters: [data.chapters[1]!] }, null)).toBeNull();
  });

  it("shows blanks and shares in plain words", () => {
    expect(readable("From {from} to {to}, {period} of {planet}.")).toBe(
      "From [start month] to [end month], [main period] of [planet].",
    );
    expect(shareText(0)).toBe("Fewer than 1 of 100 made-up births");
    expect(shareText(null)).toBe("Not measured");
  });
});
