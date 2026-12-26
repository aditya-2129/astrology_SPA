import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  NOTICE_FIELDS,
  NOTICE_KEYS,
  PAGE_FIELDS,
  REPORT_FIELDS,
  SECTIONS,
  SECTION_TYPES,
  parseSitePage,
  structureDifference,
  wordsOf,
} from "@arthaveda/core";
import { describe, expect, it } from "vitest";
import {
  addEntry,
  changedTexts,
  choicesOf,
  emptyPage,
  emptySection,
  fieldId,
  linkOptions,
  mistakesIn,
  moveEntry,
  placeName,
  removeEntry,
  setText,
  textsOf,
  wordsToSend,
  type SiteForms,
  type Words,
} from "../../apps/web/src/lib/site-form.ts";
import { findingGroups } from "../../apps/web/src/lib/admin-findings.ts";

const FORMS = {
  page: PAGE_FIELDS,
  report: REPORT_FIELDS,
  notice: NOTICE_FIELDS,
  sections: SECTIONS,
} as unknown as SiteForms;
const read = (language: string) =>
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, `../../content/site/pages.${language}.json`), "utf8"),
  ) as Record<string, never>;
const [en, hi] = [read("en"), read("hi")];
const wordsAt = (key: string): Words => ({ en: en[key]!, hi: hi[key]! });

/** Writes something short into every empty field. */
const filled = (words: Words) =>
  textsOf(FORMS, words).reduce(
    (now, { path }) => setText(setText(now, "en", path, "Text"), "hi", path, "पाठ"),
    words,
  );

describe("the form of a page", () => {
  it.each(Object.keys(en))("shows every word of %s and sends it unchanged", (key) => {
    const words = wordsAt(key);
    const shown = textsOf(FORMS, words).map((leaf) => leaf.en);
    const all = wordsOf(words.en).map(({ text }) => text);
    expect(shown.filter(Boolean).sort()).toEqual(all.sort());
    expect(mistakesIn(FORMS, words)).toEqual({});
    expect(wordsToSend(FORMS, words)).toEqual(words);
  });

  it.each([
    ["report-made-up", "landing"],
    ["home", "home"],
    ["terms", "policy"],
    ["order-notice", "policy"],
  ])("starts an empty %s that can be saved once it is filled in", (key, type) => {
    const empty = emptyPage(FORMS, type, (NOTICE_KEYS as readonly string[]).includes(key));
    expect(Object.keys(mistakesIn(FORMS, empty)).length).toBeGreaterThan(3);
    const words = wordsToSend(FORMS, filled(empty));
    expect(() => parseSitePage(key, words.en)).not.toThrow();
    expect(() => parseSitePage(key, words.hi)).not.toThrow();
  });

  it.each(SECTION_TYPES)("adds a part of the kind %s to both languages", (type) => {
    const added = addEntry(wordsAt("questions"), ["sections"], emptySection(FORMS, type));
    const words = wordsToSend(FORMS, filled(added));
    expect(() => parseSitePage("questions", words.en)).not.toThrow();
    expect(structureDifference(words.en, words.hi)).toBeNull();
  });

  it("moves and removes in both languages, and touches nothing else", () => {
    const words = wordsAt("home");
    const first = (w: Words) => (w.hi.sections as { heading: string }[])[0]!.heading;
    const moved = moveEntry(words, ["sections"], 0, 1);
    expect(first(moved)).not.toBe(first(words));
    expect(structureDifference(moved.en, moved.hi)).toBeNull();
    expect(moveEntry(moved, ["sections"], 1, 0)).toEqual(words);
    const removed = removeEntry(words, ["sections"], 0);
    expect(removed.en.sections).toHaveLength((words.en.sections as unknown[]).length - 1);
    expect(structureDifference(removed.en, removed.hi)).toBeNull();
  });

  it("names what is missing or too long at its field", () => {
    const path = ["heading"];
    const words = wordsAt("home");
    expect(mistakesIn(FORMS, setText(words, "hi", path, " "))).toEqual({
      [fieldId("hi", path)]: "Write this text.",
    });
    expect(mistakesIn(FORMS, setText(words, "en", path, "x".repeat(121)))).toEqual({
      "f-en.heading": "Use 120 characters or fewer. You have 121.",
    });
    const notice = setText(wordsAt("order-notice"), "en", ["draft"], "");
    expect(mistakesIn(FORMS, notice)["f-en.draft"]).toContain("both languages");
    // Without the note it is a final text, so the field is left out completely.
    expect(wordsToSend(FORMS, setText(notice, "hi", ["draft"], "")).hi).not.toHaveProperty("draft");
  });

  it("shows what is different from the published words", () => {
    const words = wordsAt("home");
    const next = setText(words, "en", ["heading"], "Another name");
    expect(changedTexts(FORMS, words, next, "en").added).toEqual(["Another name"]);
    expect(changedTexts(FORMS, words, next, "hi")).toEqual({ added: [], gone: [] });
  });

  it("lists what is chosen and not written, so that a new link is seen before approval", () => {
    const words = wordsAt("report-dhan-yog");
    expect(choicesOf(FORMS, words)).toContainEqual({
      name: "report, picture",
      value: "Dhan Yog sample, first page",
    });
    const home = wordsAt("home");
    const link = ["links", 0, "to"];
    const next = setText(setText(home, "en", link, "page:contact"), "hi", link, "page:contact");
    expect(changedTexts(FORMS, home, next, "en")).toEqual({ added: [], gone: [] });
    expect(choicesOf(FORMS, next)).not.toEqual(choicesOf(FORMS, home));
    expect(choicesOf(FORMS, next)).toContainEqual({
      name: "entry 1, leads to",
      value: "page:contact",
    });
  });

  it("offers only links inside the website", () => {
    const options = linkOptions(
      [
        { key: "home", type: "home", isNotice: false },
        { key: "report-dhan-yog", type: "landing", isNotice: false },
        { key: "order-notice", type: "policy", isNotice: true },
      ],
      [{ slug: "money", name: "Money" }],
      (key) => key,
    ).map(({ value }) => value);
    expect(options).toEqual([
      "page:home",
      "report:dhan-yog",
      "sample:dhan-yog",
      "order:dhan-yog",
      "topic:money",
      "account",
      "sign-in",
    ]);
  });

  it("names places and problems in words", () => {
    expect(placeName("sections[2].items[0].text")).toBe("part 3, entry 1, text");
    expect(
      findingGroups([
        {
          level: "later",
          problem: "gap",
          where: "terms",
          language: "en",
          path: "sections[0].text",
        },
        {
          level: "later",
          problem: "gap",
          where: "terms",
          language: "hi",
          path: "sections[0].text",
        },
        { level: "later", problem: "price_missing", where: "dhan-yog" },
      ]).map(({ places }) => places),
    ).toEqual([
      ["Terms (English, part 1, text)", "Terms (Hindi, part 1, text)"],
      ["Product dhan-yog"],
    ]);
  });
});
