/** What the second set brought: places, cancelling, shorter periods, more words around them. */
import {
  LATER_FRAME_KEYS,
  MONEY_HOUSES,
  REPORT_TEXT_KEYS,
  areNeverTogether,
  blanksFor,
  contentProblem,
  contentRef,
  digest,
  mattersOf,
  mostSteps,
  opposedMatters,
  parseContentRelease,
  parseRule,
  placesOf,
  verseOfPlace,
  type ContentPlanet,
  type ContentRelease,
  type RuleDefinition,
} from "@arthaveda/core";
import type { Interpretation } from "@arthaveda/core";
import { interpret } from "@arthaveda/interpretation";
import { describe, expect, it } from "vitest";
import {
  ORDERED,
  OUTLOOK,
  PIN,
  firstRelease,
  randomChart,
  randomFrom,
  readContent,
  resultOf,
  type MadeUpChart,
} from "./content-fixture.ts";
import {
  READINGS,
  addReadTexts,
  readRecord,
  readSecondSet,
  secondSetList,
  unreadKeys,
} from "../../scripts/ai-writing-second-set.ts";

const release = firstRelease();
const read = (
  chart: MadeUpChart,
  { content = release as ContentRelease, language = "en" as "en" | "hi" } = {},
): Interpretation => {
  const outcome = interpret({
    result: resultOf(chart),
    content,
    pin: PIN,
    withdrawn: new Set(),
    language,
    outlook: OUTLOOK,
    ...ORDERED,
  });
  if (outcome.status !== "done") throw new Error(outcome.code);
  return outcome.interpretation;
};
const keysOf = (i: Interpretation) =>
  i.chapters.flatMap((c) => c.statements.map((s) => s.rule.key));
const reasonOf = (i: Interpretation, rule: string) =>
  i.leftOut.find((l) => l.rule === rule)?.reason;
const notesOf = (i: Interpretation) => i.chapters.flatMap((c) => c.notes.map((n) => n.key));

/** Planets by house. Everybody not named stands in the 3rd. */
const chartOf = (
  rising: number,
  houses: Partial<Record<ContentPlanet, number>>,
  more: Partial<MadeUpChart> = {},
): MadeUpChart => {
  const all = { sun: 3, moon: 3, mars: 3, mercury: 3, jupiter: 3, venus: 3, saturn: 3 };
  const signs = Object.fromEntries(
    Object.entries({ ...all, rahu: 3, ketu: 9, ...houses }).map(([planet, house]) => [
      planet,
      (rising + house - 1) % 12,
    ]),
  ) as Record<ContentPlanet, number>;
  return { rising, signs, ...more };
};

describe("two verses about one planet that say opposite things", () => {
  it("knows the number of a verse and what it says about each matter", () => {
    expect(verseOfPlace(9, 12)).toBe(108);
    expect([...mattersOf(9, 12)]).toEqual([
      ["fortune", "-"],
      ["money", "-"],
      ["spending", "+"],
    ]);
    expect(opposedMatters(9, 12, 12)).toEqual(["spending"]);
    expect(opposedMatters(1, 10, 1)).toEqual([]);
    expect(mattersOf(5, 1).size).toBe(0);
  });

  it("gives every statement about a place the tone that its verse has in the table", () => {
    const rules = Object.entries(readContent("rules.json")) as [string, RuleDefinition][];
    const places = rules.filter(([key]) => key.startsWith("place."));
    expect(places).toHaveLength(56);
    for (const [key, rule] of places) {
      const [at] = placesOf(rule);
      const signs = [...mattersOf(at!.lord, at!.house).values()];
      if (rule.stance === "helps") expect(signs, key).not.toContain("-");
      if (rule.stance === "limits") expect(signs, key).toContain("-");
    }
  });

  it("leaves both out, says so once, and does not bring back the general rule", () => {
    // Capricorn rises. Saturn rules the 1st and 2nd; Venus the 5th and 10th; Mars the 4th and 11th.
    // Mars in the 8th: 24.44 takes from the home, 24.128 from work. Two matters, so both stay.
    const both = read(chartOf(9, { mars: 8 }));
    expect(keysOf(both)).toEqual(
      expect.arrayContaining(["place.fourth_in_eighth", "place.eleventh_in_eighth"]),
    );
    // Aquarius rises. Jupiter rules the 2nd and 11th. In the 12th the 2nd loses money (24.24) and
    // the 11th only spends on good works (24.132): different matters again.
    expect(reasonOf(read(chartOf(10, { jupiter: 12 })), "care.second_lord_away")).toBeUndefined();
    // Libra rises. Mars rules the 2nd and 7th. In the 12th both speak against money.
    expect(keysOf(read(chartOf(6, { mars: 12 })))).toContain("care.second_lord_away");
    // Virgo rises. Venus rules the 2nd and 9th. In the 8th: money for one, less fortune for the other.
    expect(keysOf(read(chartOf(5, { venus: 8 })))).toContain("place.ninth_in_eighth");
    // Pisces rises. Saturn rules the 11th and 12th. In the 1st: money (24.121), and none (24.133).
    const none = read(chartOf(11, { saturn: 1 }));
    expect(reasonOf(none, "place.eleventh_in_first")).toBe("cancelled");
    expect(reasonOf(none, "place.twelfth_in_first")).toBe("cancelled");
    expect(reasonOf(none, "dhan.eleventh_lord_placed")).toBe("replaced");
    expect(notesOf(none).filter((key) => key === "frame.cancelled")).toHaveLength(1);
    expect(notesOf(both)).not.toContain("frame.cancelled");
  });
});

describe("results that cancel each other, when nothing else is said there", () => {
  it("still says once that something was left out", () => {
    const next = randomFrom(9027);
    let alone = 0;
    for (let i = 0; i < 1_500; i += 1) {
      const outcome = interpret({
        result: resultOf(randomChart(next)),
        content: release,
        pin: PIN,
        withdrawn: new Set(),
        language: "en",
        outlook: OUTLOOK,
        ...ORDERED,
      });
      if (outcome.status !== "done") continue;
      const { leftOut, chapters } = outcome.interpretation;
      const isVoid = leftOut.some((l) => l.reason === "cancelled");
      const said = notesOf(outcome.interpretation).filter((n) => n === "frame.cancelled");
      expect(said).toHaveLength(isVoid ? 1 : 0);
      if (chapters.some((c) => c.reason === "cancelled" && c.state === "left_out")) alone += 1;
    }
    expect(alone).toBeGreaterThan(5);
  }, 60_000);
  it("and a release with only a part of the later sentences is refused", () => {
    const without = (key: string) => ({
      ...release,
      texts: release.texts.filter((t) => t.key !== key),
    });
    expect(() => parseContentRelease(without("frame.cancelled"))).toThrow(/frame\.cancelled/);
    expect(() => parseContentRelease(without("frame.open_outlook"))).toThrow(/frame\.open_outlook/);
    // Places without any of the later sentences.
    const bare = {
      ...release,
      rules: release.rules.filter((r) => r.definition.chapter !== "outlook"),
      texts: release.texts.filter(
        (t) =>
          !(LATER_FRAME_KEYS as readonly string[]).includes(t.key) && !t.key.startsWith("sub."),
      ),
    };
    expect(() => parseContentRelease(bare)).toThrow(/missing text/);
  });
  it("and a report waits when that sentence was withdrawn", () => {
    const { key, language, version } = release.texts.find(
      (t) => t.key === "frame.cancelled" && t.language === "en",
    )!;
    const withdrawn = new Set([contentRef(key, language, version)]);
    expect(contentProblem(release, withdrawn, "en")).toBe("content_withdrawn");
    expect(contentProblem(release, withdrawn, "hi")).toBeNull();
  });
});

describe("shorter periods", () => {
  // Aries rises. The main period is Jupiter's, in the 1st.
  const main = { planet: "jupiter" as const, start: "2025-01-10", end: "2041-01-10" };
  const sub = (planet: ContentPlanet, from = "2028-02-10", to = "2029-07-10") => ({
    planet,
    start: from,
    end: to,
    sub: true,
  });
  const withSub = (planet: ContentPlanet, house: number, more = {}) =>
    read(chartOf(0, { jupiter: 1, [planet]: house }, { periods: [main, sub(planet)], ...more }));
  const outlookOf = (i: Interpretation) =>
    i.chapters.find((c) => c.key === "outlook")!.statements.map((s) => s.rule.key);

  it("are counted from the planet of the main period", () => {
    expect(outlookOf(withSub("moon", 2))).toEqual(["sub.second"]);
    expect(outlookOf(withSub("moon", 11))).toEqual(["sub.eleventh"]);
    expect(outlookOf(withSub("moon", 5))).toEqual(["sub.easy"]);
    expect(outlookOf(withSub("moon", 8))).toEqual(["sub.patience"]);
  });
  it("name the planet and the months in the heading, and nothing in the sentence", () => {
    const { statements, groups } = withSub("moon", 2).chapters.find((c) => c.key === "outlook")!;
    expect(groups).toMatchObject([
      {
        statements: ["sub.second"],
        periods: [{ planet: "The Moon", range: { text: "about February 2028 to July 2029" } }],
      },
    ]);
    expect(statements[0]!.text.text).not.toMatch(/[{}]|20\d\d/);
  });
  it("say a sentence once, below all its periods, and name the quiet ones", () => {
    const subs = [
      sub("moon", "2027-02-10", "2028-01-10"),
      sub("mars", "2028-01-10", "2029-03-10"),
      sub("venus", "2029-03-10", "2030-02-10"),
    ];
    const chart = chartOf(
      0,
      { jupiter: 1, moon: 2, mars: 2, venus: 3 },
      { periods: [main, ...subs] },
    );
    const outlook = read(chart).chapters.find((c) => c.key === "outlook")!;
    expect(outlook.statements.map((s) => s.id)).toEqual(["sub.second"]);
    expect(outlook.groups.map((g) => g.periods.map((p) => p.planet))).toEqual([
      ["The Moon", "Mars"],
    ]);
    // Its evidence is everything that any of its periods used, each thing once.
    const found = outlook.statements[0]!.evidence.map((e) => e.finding);
    expect(found).toEqual(expect.arrayContaining(["dasha.sub.1.2", "dasha.sub.1.3"]));
    expect(new Set(found).size).toBe(found.length);
    expect(outlook.after.map((t) => t.key)).toEqual(["frame.quiet_periods"]);
    expect(outlook.after[0]!.text).toContain("Venus");
    expect(outlook.after[0]!.text).not.toMatch(/Mars|Moon/);
  });
  it("keep the months in the sentence when the text itself names them", () => {
    const dated = structuredClone(release) as ContentRelease;
    for (const text of dated.texts) {
      if (text.key !== "sub.second") continue;
      const { definition } = text;
      Object.assign(definition, {
        text: `${(definition as { text: string }).text} {from} {to} {planet} {main}`,
      });
    }
    const chart = chartOf(0, { jupiter: 1, moon: 2 }, { periods: [main, sub("moon")] });
    const { statements, groups } = read(chart, { content: dated }).chapters.find(
      (c) => c.key === "outlook",
    )!;
    expect(statements[0]!.text.text).toMatch(/February 2028 July 2029 the Moon Jupiter$/);
    expect(groups).toEqual([{ periods: [], statements: [statements[0]!.id] }]);
  });
  it("are never called easy between natural enemies, but patience is still said", () => {
    expect(outlookOf(withSub("venus", 2))).toEqual([]);
    expect(outlookOf(withSub("venus", 8))).toEqual(["sub.patience"]);
  });
  it("say when one could not be checked, also beside others", () => {
    const two = [main, sub("moon"), sub("mars", "2029-07-10", "2030-06-10")];
    const half = read(
      chartOf(0, { jupiter: 1, moon: 2, mars: 2 }, { periods: two, border: ["dasha.sub.1.3"] }),
    );
    expect(outlookOf(half)).toEqual(["sub.second"]);
    expect(half.leftOut.find((l) => l.rule === "sub.second")).toMatchObject({
      reason: "unknown",
      missing: ["dasha.sub.1.3"],
    });
    const outlook = half.chapters.find((c) => c.key === "outlook")!;
    expect(outlook.state).toBe("shortened");
    expect(outlook.notes.map((n) => n.key)).toContain("frame.not_all_checked");
  });
  it("are looked at up to a fixed number, and the rest is named", () => {
    const many = Array.from({ length: 30 }, (_, at) =>
      sub("moon", `2028-01-${String(at + 1).padStart(2, "0")}`, "2029-07-10"),
    );
    const long = read(chartOf(0, { jupiter: 1, moon: 2 }, { periods: [main, ...many] }));
    expect(outlookOf(long)).toHaveLength(1);
    expect(long.chapters.find((c) => c.key === "outlook")!.groups[0]!.periods).toHaveLength(20);
    expect(reasonOf(long, "sub.second")).toBe("unknown");
    expect(mostSteps((readContent("rules.json")["sub.second"] as RuleDefinition).when)).toBe(22);
  });
  it("cannot be called easy and difficult by two rules of one release", () => {
    const both = firstRelease((all) => {
      const easy = all["sub.easy"] as RuleDefinition;
      all["sub.easy"] = { ...easy, when: { test: "sub_period", houses: [5, 6], friendly: true } };
    });
    expect(() => parseContentRelease(both)).toThrow(/says the opposite/);
  });
  it("say nothing for a planet in its own period, or when a date stands on a border", () => {
    const own = read(chartOf(0, { jupiter: 1 }, { periods: [main, sub("jupiter")] }));
    expect(outlookOf(own)).toEqual([]);
    const border = withSub("moon", 2, { border: ["dasha.sub.1.2"] });
    expect(outlookOf(border)).toEqual([]);
    expect(reasonOf(border, "sub.second")).toBe("unknown");
    expect(reasonOf(withSub("moon", 2, { missing: ["d1.planet.moon"] }), "sub.second")).toBe(
      "unknown",
    );
  });
});

describe("the wider rule language", () => {
  const rule = readContent("rules.json")["sub.second"] as RuleDefinition;
  const inHouse = (houses: number[], who = "lord:2") =>
    ({ test: "in_house", who, houses }) as RuleDefinition["when"];

  it("keeps a shorter period alone and in its chapter", () => {
    expect(blanksFor(rule.when)).toEqual(["from", "main", "planet", "to"]);
    expect(() => parseRule({ ...rule, chapter: "income_career" }, "sub.x")).toThrow();
    expect(() => parseRule({ ...rule, when: { all: [rule.when] } }, "sub.x")).toThrow();
    expect(() => parseRule({ ...rule, when: { not: rule.when } }, "sub.x")).toThrow();
    expect(() => parseRule({ ...rule, when: inHouse([2]) }, "sub.x")).toThrow();
    expect(() => parseRule({ ...rule, onBorder: "with_note" }, "sub.x")).toThrow();
  });
  it("knows which rules can never be true together, and does not guess", () => {
    expect(areNeverTogether(inHouse([2]), inHouse([12]))).toBe(true);
    expect(areNeverTogether(inHouse([2, 3]), inHouse([3]))).toBe(false);
    expect(areNeverTogether(inHouse([2]), inHouse([12], "lord:3"))).toBe(false);
    // Any of three planets: one may stand here and another there.
    expect(areNeverTogether(inHouse([2], "benefic"), inHouse([12], "benefic"))).toBe(false);
    expect(areNeverTogether(inHouse([2]), { not: inHouse([2]) })).toBe(true);
    expect(areNeverTogether(inHouse([2]), { any: [inHouse([12]), inHouse([2])] })).toBe(false);
    const points = (is: "many" | "few", house = 2) =>
      ({ test: "points_total", house, is }) as const;
    expect(areNeverTogether(points("many"), points("few"))).toBe(true);
    expect(areNeverTogether(points("many"), points("few", 4))).toBe(false);
  });
});

describe("a report with the second set", () => {
  const charts = Array.from({ length: 150 }, (_, i) => randomChart(randomFrom(500 + i)));

  it("shows the money houses as facts, and nothing when the ascendant is missing", () => {
    const table = (chart: MadeUpChart) =>
      read(chart).chapters.find((c) => c.key === "chart_overview")!.houses;
    const rows = table(chartOf(0, { venus: 11 }));
    expect(rows.map((r) => r.house)).toEqual([...MONEY_HOUSES]);
    expect(rows[0]).toEqual({
      house: 2,
      name: "Savings",
      sign: "Taurus",
      lord: "Venus",
      standsIn: 11,
      isOnBorder: false,
    });
    const noAscendant = chartOf(
      0,
      { moon: 1, mars: 2 },
      {
        missing: ["d1.ascendant"],
        periods: [
          { planet: "sun", start: "2026-01-01", end: "2030-01-01" },
          { planet: "moon", start: "2028-01-01", end: "2029-01-01", sub: true },
        ],
      },
    );
    expect(table(noAscendant)).toEqual([]);
  });

  it("says a sentence about both kinds of signs, or about cancelling, only once", () => {
    for (const chart of charts) {
      const notes = notesOf(read(chart));
      for (const key of ["frame.both_signs", "frame.cancelled"]) {
        expect(notes.filter((n) => n === key).length).toBeLessThan(2);
      }
    }
  });

  it("does not begin more than two statements of a chapter in the same way", () => {
    for (const language of ["en", "hi"] as const) {
      for (const made of charts) {
        // The shortest main period lasts six years, so no more than two touch these five.
        const chart = { ...made, periods: made.periods!.slice(3, 5) };
        for (const { key, statements, groups } of read(chart, { language }).chapters) {
          // The calendar is a list on purpose. The combinations are texts of the first set.
          if (key === "outlook" || key === "wealth_combinations") continue;
          // Below different headings the same words may come again.
          const parts = groups.length > 0 ? groups.map((g) => g.statements) : [null];
          for (const ids of parts) {
            const own = statements.filter((s) => !ids || ids.includes(s.id));
            const starts = own.map((s) => s.text.text.split(" ").slice(0, 4).join(" "));
            for (const start of starts) {
              expect(starts.filter((s) => s === start).length, `${key} ${start}`).toBeLessThan(3);
            }
          }
        }
      }
    }
  });

  it("still reads an older release, but makes no report of the present form from it", () => {
    const first = new Set(Object.values(readContent("../writing/first-set.json")) as string[]);
    const older = parseContentRelease({
      ...release,
      rules: release.rules.filter((r) => first.has(r.key)),
      texts: release.texts.filter((t) => first.has(t.key)),
    });
    expect(older.texts.some((t) => (LATER_FRAME_KEYS as readonly string[]).includes(t.key))).toBe(
      false,
    );
    // It has no sentences for the summary, so an order that needs them waits.
    const outcome = interpret({
      result: resultOf(charts[0]!),
      content: older,
      pin: PIN,
      withdrawn: new Set(),
      language: "en",
      outlook: OUTLOOK,
      ...ORDERED,
    });
    expect(outcome).toEqual({ status: "hold", code: "content_missing" });
  });
});

describe("the reading by a second company", () => {
  const files = readSecondSet();
  const list = secondSetList(files);
  it.each([
    ["second-set", 40, 20, 4],
    ["phase-11", 20, 10, 2],
  ] as const)(
    "%s has %i places, one model, and general texts only",
    (reading, most, texts, planted) => {
      expect(READINGS[reading].most).toBe(most);
      const { lines, reserve } = secondSetList(readSecondSet(reading));
      const places = [...lines.map((l) => l.no), ...Object.values(reserve).flat()];
      expect([...places].sort((a, b) => a - b)).toEqual(
        Array.from({ length: most }, (_, at) => at + 1),
      );
      expect(lines.every((l) => l.model === "openai/gpt-oss-120b")).toBe(true);
      // The runner asks nothing else before the first one was answered.
      expect(lines.filter((l) => l.step === "L1").map((l) => l.no)).toEqual([1]);
      expect(lines.filter((l) => l.step === "L5").length).toBeLessThanOrEqual(texts);
      expect(lines.filter((l) => l.step === "L4").length).toBeLessThanOrEqual(planted);
      expect(new Set(lines.map((l) => digest(l.request.input))).size).toBe(lines.length);
    },
  );
  it("asks in Phase 11 about every text that is new, but for the three words of the title", () => {
    const { newKeys } = readSecondSet("phase-11");
    expect(REPORT_TEXT_KEYS.filter((key) => !newKeys.includes(key))).toEqual(["title.report"]);
  });
  it("counts a reading only for exactly the words that were sent", () => {
    const line = list.lines.find((l) => l.id === "second set L5 group 1")!;
    const answer = { line: line.id, inputChecksum: digest(line.request.input), result: {} };
    const read = addReadTexts(files, [answer], {});
    expect(Object.keys(read)).toHaveLength(8);
    const all = unreadKeys(files, {}).length;
    expect(unreadKeys(files, read)).toHaveLength(all - 8);
    // Another text at that moment, or an answer that could not be used.
    expect(addReadTexts(files, [{ ...answer, inputChecksum: "0".repeat(64) }], {})).toEqual({});
    expect(addReadTexts(files, [{ ...answer, result: null }], {})).toEqual({});
    // A text changed after its reading is unread again.
    const [key] = Object.keys(read);
    expect(unreadKeys(files, { ...read, [key!]: "0".repeat(64) })).toContain(key);
  });
  it("keeps a record of known texts only", () => {
    // Whether all were read in their present words is said by --results, before the owner is asked.
    for (const key of Object.keys(readRecord()))
      expect(files.library.texts[key], key).toBeDefined();
  });
  it("asks about every new text", () => {
    const asked = list.lines.filter((l) => l.step === "L5").map((l) => l.request.input);
    for (const key of files.newKeys) {
      const text = JSON.stringify(files.library.texts[key]!.en).slice(1, -1);
      expect(
        asked.some((input) => input.includes(text)),
        key,
      ).toBe(true);
    }
  });
});
