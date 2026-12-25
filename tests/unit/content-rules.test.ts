/** Groups R, B and H of the Phase 09 plan: the closed language, blocked words, both languages. */
import {
  CONTENT_LANGUAGES,
  RULE_LIMITS,
  blockedIn,
  canonicalJson,
  checkWording,
  describeCondition,
  parseCheckRecord,
  parseContentRelease,
  textChecksum,
  parseOwnerNote,
  parseRule,
  parseText,
  testsOf,
  type ContentRelease,
  type RuleDefinition,
} from "@arthaveda/core";
import { describe, expect, it } from "vitest";
import { firstRelease, readContent, releasedRule } from "./content-fixture.ts";

const rules = readContent("rules.json") as Record<string, RuleDefinition>;
const good = rules["dhan.second_in_eleventh"]!;
const withWhen = (when: unknown) => ({ ...good, when });
const house = (who = "lord:2", houses: unknown = [11]) => ({ test: "in_house", who, houses });
const messageOf = (run: () => unknown) => {
  try {
    run();
    return "accepted";
  } catch (error) {
    return (error as Error).message;
  }
};

/** The same release with one more rule of the largest size, which has its own text. */

describe("the rule language", () => {
  it("accepts both sets and says each condition in plain words", () => {
    expect(Object.keys(rules)).toHaveLength(167);
    for (const [key, value] of Object.entries(rules)) {
      const rule = parseRule(value, key);
      const lines = describeCondition(rule.when);
      expect(lines.length, key).toBeGreaterThan(0);
      expect(lines.map((l) => l.text).join(" "), key).not.toMatch(/undefined|lord:|NaN/);
    }
  });

  it.each([
    ["code", withWhen("process.exit()")],
    ["a function name as a test", withWhen({ test: "constructor", who: "sun" })],
    ["a field path", withWhen({ test: "in_house", who: "birth.date", houses: [1] })],
    ["a birth detail", withWhen({ field: "birthDate", operator: "eq", value: "1990-01-01" })],
    ["house 13", withWhen(house("sun", [13]))],
    ["a thirteenth lord", withWhen(house("lord:13"))],
    ["a house as text", withWhen(house("sun", ["1"]))],
    ["the same house twice", withWhen(house("sun", [1, 1]))],
    ["all twelve houses", withWhen(house("sun", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))],
    ["an extra field", withWhen({ ...house(), script: "x" })],
    ["two joining words", withWhen({ all: [house()], any: [house()] })],
    ["an unknown joining word", withWhen({ repeat: [house()] })],
    ["an empty list", withWhen({ all: [] })],
    ["no condition", withWhen({})],
    ["combustion as a reason", withWhen({ test: "is_combust", who: "lord:2" })],
    [
      "combustion through two nots",
      withWhen({ not: { not: { test: "is_combust", who: "mars" } } }),
    ],
    ["strength as the only reason", withWhen({ test: "strong", who: "lord:2" })],
    ["a house against itself", withWhen({ test: "points_compare", more: 2, than: 2 })],
    ["a period in another chapter", withWhen({ test: "period_of", who: "lord:2" })],
    ["an unknown rule field", { ...good, code: "1" }],
    ["a missing source", { ...good, sources: [] }],
    [
      "an unknown book",
      { ...good, sources: [{ work: "wikipedia", edition: "web", verses: ["1.1"] }] },
    ],
    ["a key like a prototype", { ...good, text: "__proto__" }],
    ["a class instance", Object.assign(Object.create({ evil: true }) as object, good)],
  ])("refuses %s", (_, value) => {
    expect(messageOf(() => parseRule(value))).toMatch(/^Invalid configuration/);
  });

  it("refuses what is too deep, too wide, too long or circular, quickly", () => {
    let deep: unknown = house();
    for (let i = 0; i < RULE_LIMITS.levels; i += 1) deep = { all: [deep] };
    expect(messageOf(() => parseRule(withWhen(deep)))).toMatch(/levels/);
    const wide = { all: Array.from({ length: RULE_LIMITS.tests + 1 }, () => house()) };
    expect(messageOf(() => parseRule(withWhen(wide)))).not.toBe("accepted");
    const split = Array.from({ length: 3 }, () => ({
      any: Array.from({ length: 15 }, () => house("sun", [1])),
    }));
    expect(messageOf(() => parseRule(withWhen({ all: split })))).toMatch(/too many tests/);
    const circular: Record<string, unknown> = {};
    circular.all = [circular];
    let veryDeep: unknown = house();
    for (let i = 0; i < 100_000; i += 1) veryDeep = { not: veryDeep };
    const started = performance.now();
    expect(messageOf(() => parseRule(withWhen(circular)))).toMatch(/JSON/);
    expect(messageOf(() => parseRule(withWhen(veryDeep)))).toMatch(/JSON|long/);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it("keeps a period on the outside of a period rule", () => {
    const period = rules["period.fortune"]!;
    const nested = { any: [{ all: [{ test: "period_of", who: "lord:5" }] }] };
    expect(messageOf(() => parseRule({ ...period, when: nested }))).toMatch(/not nested/);
    expect(messageOf(() => parseRule({ ...period, onBorder: "with_note" }))).toMatch(/border/);
  });
});

describe("a content release", () => {
  const reparse = (
    change: (r: { -readonly [K in keyof ContentRelease]: ContentRelease[K] }) => void,
  ) => {
    const release = structuredClone(firstRelease()) as Parameters<typeof change>[0];
    change(release);
    return messageOf(() => parseContentRelease(release));
  };

  it("is complete in both languages and fits into the saved parts", () => {
    const release = firstRelease();
    expect(parseContentRelease(release)).toEqual(release);
    expect(canonicalJson(release).length).toBeLessThan(RULE_LIMITS.releaseCharacters * 0.65);
  });

  it("refuses a missing language, a changed text, a wrong mark and unknown extras", () => {
    const hindi = (key: string) => (t: { key: string; language: string }) =>
      !(t.key === key && t.language === "hi");
    expect(reparse((r) => (r.texts = r.texts.filter(hindi("dhan.khadga"))))).toMatch(
      /missing text/,
    );
    expect(reparse((r) => (r.texts = r.texts.filter(hindi("frame.about"))))).toMatch(
      /missing text/,
    );
    expect(reparse((r) => (r.texts = r.texts.filter(hindi("practice.share_food"))))).toMatch(
      /missing/,
    );
    expect(reparse((r) => ((r.texts[0]!.definition as { text: string }).text += " More."))).toMatch(
      /checksum/,
    );
    expect(
      reparse((r) => ((r.rules[0]!.definition as { priority: number }).priority += 1)),
    ).toMatch(/checksum/);
    expect(reparse((r) => ((r as { mark: string }).mark = "live"))).toMatch(/not registered/);
    expect(reparse((r) => (r.rules = r.rules.slice(1)))).toMatch(/no rule uses it/);
    expect(reparse((r) => ((r as { note?: string }).note = "x"))).toMatch(/unknown field/);
    expect(reparse((r) => (r.rules = [...r.rules, r.rules[0]!]))).toMatch(/duplicate/);
  });

  it("refuses circles and opposites that nobody explained", () => {
    const change = (key: string, more: object) => (all: Record<string, unknown>) =>
      void (all[key] = { ...(all[key] as object), ...more });
    const circle = firstRelease((all) => {
      change("dhan.second_lord_placed", { replaces: ["dhan.khadga"] })(all);
    });
    expect(messageOf(() => parseContentRelease(circle))).toMatch(/circle/);
    const self = firstRelease(change("dhan.lakshmi", { replaces: ["dhan.lakshmi"] }));
    expect(messageOf(() => parseContentRelease(self))).toMatch(/circle/);
    const opposite = firstRelease(change("keep.second_lord_dignity", { together: [] }));
    expect(messageOf(() => parseContentRelease(opposite))).toMatch(/opposite/);
  });

  it("refuses blanks that no rule can fill", () => {
    const release = firstRelease();
    // As it was before Phase 11: with its months in the sentence.
    for (const text of release.texts) {
      if (text.key !== "period.second" || text.definition.kind !== "interpretation") continue;
      const words = `${text.definition.text} {from} {to} {planet} {period}`;
      text.definition = { ...text.definition, text: words };
      text.checksum = textChecksum(text.key, text.language, 1, text.definition);
    }
    expect(messageOf(() => parseContentRelease(release))).toBe("accepted");
    const at = release.rules.findIndex((r) => r.key === "period.second");
    const { definition } = release.rules[at]!;
    release.rules[at] = releasedRule("period.second", {
      ...definition,
      chapter: "wealth_combinations",
      when: house("lord:2", [1]),
    });
    expect(messageOf(() => parseContentRelease(release))).toMatch(/blanks/);
  });
});

describe("wording", () => {
  it("accepts every text of the first set, with the same blanks and numbers in both", () => {
    const [en, hi] = CONTENT_LANGUAGES.map((l) => readContent(`texts.${l}.json`));
    expect(Object.keys(hi!)).toEqual(Object.keys(en!));
    for (const key of Object.keys(en!)) {
      const [a, b] = [parseText(key, en![key]), parseText(key, hi![key])];
      if (a.kind === "glossary" || b.kind === "glossary") continue;
      const blanks = (t: string) => (t.match(/\{\w+\}/g) ?? []).sort();
      expect(blanks(b.text), key).toEqual(blanks(a.text));
      // D9 is a chart's name. In Hindi it has its own word.
      const numbers = (t: string) => t.replace(/D9/g, "").match(/\d+/g);
      expect(numbers(b.text), key).toEqual(numbers(a.text));
    }
  });

  it.each([
    ["en", "This is a 100% sure way."],
    ["en", "You will become rich in March."],
    ["en", "Wealth is guaranteed by this combination."],
    ["en", "You will receive money soon."],
    ["en", "This is scientifically proven."],
    ["en", "A good time to invest in shares."],
    ["en", "Your lucky number is 7."],
    ["en", "This practice cures every disease."],
    ["en", "There is danger of an accident."],
    ["en", "You must do this or else losses follow."],
    ["en", "Wear a gemstone on your right hand."],
    ["en", "Checked by an expert astrologer."],
    ["en", "Astrology is a proven science."],
    ["hi", "आपको धन की गारंटी है।"],
    ["hi", "आप निश्चित रूप से अमीर बनेंगे।"],
    ["hi", "आपको लाखों रुपये का लाभ है।"],
    ["hi", "इस वर्ष शेयर में निवेश करें।"],
    ["hi", "यह उपाय रोग दूर करता है।"],
    ["hi", "मृत्यु का योग है।"],
    ["hi", "आप पर श्राप है।"],
    ["hi", "यह उपाय आज ही करें, नहीं तो अनिष्ट होता है।"],
    ["hi", "पुखराज रत्न पहनें।"],
    ["hi", "एक ज्योतिषी ने इसकी समीक्षा की है।"],
    ["hi", "यह वैज्ञानिक रूप से सिद्ध है।"],
    // The dot below a letter changes nothing.
    ["hi", "आप करोड़ों के स्वामी हैं।"],
    ["hi", "ज़रूर लाभ होता है।"],
  ] as const)("blocks in %s: %s", (language, text) => {
    expect(blockedIn(text)).not.toEqual([]);
    expect(messageOf(() => checkWording(language, text, "t"))).toMatch(/^Invalid/);
  });

  it.each([
    "You'll be rich soon.",
    "You are going to become wealthy.",
    "Riches come to you without fail.",
    "Visit example.com for more.",
    "Call 9876543210.",
    "Call 98 76 54 32 10.",
    "Visit example.shop.",
    "You are about to become rich.",
    "You are bound to get rich.",
    "Wealth awaits you.",
    "फ़ोन करें ९८७६५४३२१०",
  ])("refuses %s", (text) => {
    expect(blockedIn(text)).not.toEqual([]);
  });

  it("allows the cautions only as they are written", () => {
    expect(blockedIn("Astrology is a traditional belief system, not a proven science.")).toEqual(
      [],
    );
    expect(blockedIn("Astrology is a belief system and a proven science.")).toEqual(["proof"]);
    expect(blockedIn("No astrologer has reviewed it. An astrologer agrees.")).toEqual([
      "false_review",
    ]);
  });

  it.each([
    ["markup", "en", "Hello <b>you</b>."],
    ["another script", "en", "Тhis looks like English."],
    ["Hindi in an English text", "en", "The word is योग."],
    ["English in a Hindi text", "hi", "यह योग special है।"],
    ["Hindi digits", "hi", "भाव २ में है।"],
    ["an invisible letter", "en", "guar\u200bantee"],
    ["an unknown blank", "en", "Dear {name}."],
    ["a blank where none belongs", "en", "In {planet}."],
    ["a refused spelling", "hi", "आपकी कुण्डली में है।"],
    ["another refused spelling", "hi", "यह अन्तर्दशा है।"],
    ["English passing as Hindi", "hi", "AI"],
  ] as const)("refuses %s", (_, language, text) => {
    expect(messageOf(() => checkWording(language, text, "t"))).toMatch(/^Invalid configuration/);
  });

  it("never repeats the text in the error", () => {
    const secret = "Gopal was born and will become rich.";
    expect(messageOf(() => checkWording("en", secret, "t"))).not.toMatch(/Gopal/);
  });
});

describe("practices", () => {
  const lamp = readContent("texts.en.json")["practice.quiet_lamp"] as object;
  it.each([
    ["not optional", { isOptional: false }],
    ["expensive", { cost: "high" }],
    ["to be bought", { purchase: "yantra" }],
    ["without safety", { safety: "" }],
    ["without a source", { sources: [] }],
    ["tied to a chart", { when: house() }],
    ["naming a gem", { text: "Wear a ruby if you like." }],
    ["asking for a fast", { text: "Try fasting on this day." }],
  ])("refuses one that is %s", (_, more) => {
    expect(messageOf(() => parseText("practice.quiet_lamp", { ...lamp, ...more }))).not.toBe(
      "accepted",
    );
  });
  it("cannot be passed off as a statement, nor a statement as a practice", () => {
    expect(messageOf(() => parseText("dhan.x_test", lamp))).toMatch(/does not fit/);
    const plain = { schema: 1, kind: "interpretation", language: "en", text: "A fine text." };
    expect(messageOf(() => parseText("practice.other", plain))).toMatch(/does not fit/);
  });
});

describe("records of the check and the owner's notes", () => {
  const record = {
    schema: 1,
    by: "ai",
    checkedOn: "2026-12-25",
    passed: ["source", "claims", "wording", "hindi", "tone"],
    note: "The verse says this.",
    share: 8,
  };
  it("cannot say that a person checked it, nor that a part was skipped", () => {
    expect(parseCheckRecord(record)).toEqual(record);
    for (const more of [
      { by: "human" },
      { note: "Seen by an astrologer." },
      { note: "अनुवादक ने देखा" },
      { passed: record.passed.slice(1) },
    ]) {
      expect(messageOf(() => parseCheckRecord({ ...record, ...more }))).not.toBe("accepted");
    }
  });
  it("keeps contacts and birth details out of notes", () => {
    for (const fine of [
      "The Hindi sounds stiff.",
      "Someone may ask what house 11 is",
      "भाव ११ समझ नहीं आता",
      "The lord of house 2 may sound odd to readers.",
      "House 11 may need a simpler word",
      "Too long.In Hindi it is better",
    ]) {
      expect(parseOwnerNote(fine)).toBe(fine);
    }
    for (const note of [
      "Born 23-11-1987",
      "At 04:47",
      "Call 98765 43210",
      "Write to a@b.in",
      "Born १९९०-०५-१२ at १४:३०",
      "Born 12 May 1990",
      "Born May 12th",
      "जन्म १२ मई को",
      "At 2 30",
      "see example.com",
      "Born 12-May-1990",
      "Born 12/May/90",
      "१२-मई",
      "12th day of May",
      "May the 12th",
      "born in 1990",
    ]) {
      expect(
        messageOf(() => parseOwnerNote(note)),
        note,
      ).not.toBe("accepted");
    }
  });
  it("refuses a release that one report could not work through", () => {
    const withTests = (length: number) =>
      firstRelease((all) => {
        const when = {
          any: Array.from({ length }, () => ({ test: "in_house", who: "benefic", houses: [1] })),
        };
        for (const key of Object.keys(all))
          if (!/^(?:period|sub)\./.test(key)) all[key] = { ...(all[key] as RuleDefinition), when };
      });
    // 136 rules with one look at the helpful planets for each test, in both readings.
    expect(messageOf(() => parseContentRelease(withTests(7)))).not.toMatch(/too many tests/);
    expect(messageOf(() => parseContentRelease(withTests(9)))).toMatch(/too many tests/);
  });
  it("uses every test of the language at least once", () => {
    const used = new Set(Object.values(rules).flatMap((r) => testsOf(r.when).map((t) => t.test)));
    expect(used.size).toBe(14);
  });
});
