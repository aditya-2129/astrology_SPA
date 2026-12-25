/** Groups M, W, X and T of the Phase 09 plan: findings become statements, or a reason why not. */
import {
  CONTENT_PLANETS,
  contentProblem,
  contentRef,
  mostSteps,
  type ContentPlanet,
  type RuleDefinition,
} from "@arthaveda/core";
import { ChartReader, interpret, type InterpretInput } from "@arthaveda/interpretation";
import type { Interpretation } from "@arthaveda/core";
import { describe, expect, it } from "vitest";
import {
  ORDERED,
  OUTLOOK,
  PIN,
  SIGN,
  firstRelease,
  randomChart,
  randomFrom,
  readContent,
  releasedRule,
  resultOf,
  type MadeUpChart,
} from "./content-fixture.ts";

const release = firstRelease();
const outcomeOf = (chart: MadeUpChart, more: Partial<InterpretInput> = {}) =>
  interpret({
    result: resultOf(chart),
    content: release,
    pin: PIN,
    withdrawn: new Set(),
    language: "en",
    outlook: OUTLOOK,
    ...ORDERED,
    ...more,
  });
const read = (chart: MadeUpChart, more: Partial<InterpretInput> = {}): Interpretation => {
  const outcome = outcomeOf(chart, more);
  if (outcome.status !== "done") throw new Error(outcome.code);
  return outcome.interpretation;
};
const statementsOf = (i: Interpretation) => i.chapters.flatMap((c) => c.statements);
const keysOf = (i: Interpretation) => [...new Set(statementsOf(i).map((s) => s.rule.key))];
const reasonOf = (i: Interpretation, rule: string) =>
  i.leftOut.find((l) => l.rule === rule)?.reason;
const chapter = (i: Interpretation, key: string) => i.chapters.find((c) => c.key === key)!;
const notesOf = (i: Interpretation, key: string) => chapter(i, key).notes.map((n) => n.key);

/** Aries rises. Planets by house, so sign = house - 1. */
const aries = (houses: Partial<Record<ContentPlanet, number>>, more: Partial<MadeUpChart> = {}) => {
  const base = {
    sun: 3,
    moon: 1,
    mars: 3,
    mercury: 3,
    jupiter: 3,
    venus: 8,
    saturn: 3,
    rahu: 3,
    ketu: 9,
  };
  const signs = Object.fromEntries(
    Object.entries({ ...base, ...houses }).map(([planet, house]) => [planet, house - 1]),
  ) as Record<ContentPlanet, number>;
  return { rising: 0, signs, ...more } satisfies MadeUpChart;
};

/**
 * A second program, written from the verses with plain numbers and without the rule language.
 * Both must agree on every chart.
 */
function second(chart: MadeUpChart): Record<string, boolean> {
  const LORD = "mars venus mercury moon sun mercury venus mars jupiter saturn saturn jupiter".split(
    " ",
  );
  const s = chart.signs as Record<string, number>;
  const H = (p: string) => ((s[p]! - chart.rising + 12) % 12) + 1;
  const l = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(
    (n) => LORD[(chart.rising + n + 11) % 12]!,
  );
  const near = (a: string, b: string) => a !== b && s[a] === s[b];
  const sees = (a: string, b: string) => {
    const step = ((s[b]! - s[a]! + 12) % 12) + 1;
    if (a === "rahu" || a === "ketu" || a === b) return false;
    if (step === 7) return true;
    if (a === "mars") return step === 4 || step === 8;
    if (a === "jupiter") return step === 5 || step === 9;
    return a === "saturn" && (step === 3 || step === 10);
  };
  const high: Record<string, number> = {
    sun: 0,
    moon: 1,
    mars: 9,
    mercury: 5,
    jupiter: 3,
    venus: 11,
    saturn: 6,
  };
  const own = (p: string) => LORD[s[p]!] === p;
  const top = (p: string) => high[p] === s[p];
  const low = (p: string) => (high[p]! + 6) % 12 === s[p];
  const d9 = (p: string) => LORD[(chart.d9 as Record<string, number>)[p]!] === p;
  const bad = ["sun", "mars", "saturn", "rahu", "ketu"];
  const good = bad.some((p) => near(p, "mercury"))
    ? ["jupiter", "venus"]
    : ["jupiter", "venus", "mercury"];
  const stars = ["mars", "mercury", "jupiter", "venus", "saturn"];
  const fromMoon = (p: string) => ((s[p]! - s.moon! + 12) % 12) + 1;
  const after = stars.some((p) => fromMoon(p) === 2);
  const before = stars.some((p) => fromMoon(p) === 12);
  const strong = (p: string) => (chart.strong as string[]).includes(p);
  const eleven: Record<string, string[]> = {
    venus: ["mars"],
    mercury: ["moon", "mars", "jupiter"],
    sun: ["saturn", "moon", "jupiter"],
    saturn: ["sun", "moon"],
    jupiter: ["mercury"],
    mars: ["venus"],
    moon: ["saturn"],
  };
  const helpers: Record<string, string[]> = {
    sun: ["mars", "jupiter"],
    moon: ["mercury", "jupiter"],
    mars: ["mercury", "venus", "saturn"],
    mercury: ["saturn", "jupiter"],
    jupiter: ["mercury", "mars"],
    venus: ["saturn", "mercury"],
    saturn: ["mars", "jupiter"],
  };
  const [L1, L2, L4, L5, L9, L10, L11, L12] = [1, 2, 4, 5, 9, 10, 11, 12].map((n) => l[n]!) as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const base = [1, 4, 5, 7, 9, 10];
  const weak = low(L11) || ([6, 8, 12].includes(H(L11)) && bad.some((p) => near(p, L11)));
  const spend =
    (own(L12) || top(L12) || good.some((p) => near(p, L12))) && good.some((p) => H(p) === 12);
  const trio = ["mercury", "jupiter", "venus"];
  const grow = [3, 6, 10, 11];
  const p = chart.points!;
  const enemy: Record<string, string[]> = {
    sun: ["venus", "saturn"],
    moon: [],
    mars: ["mercury"],
    mercury: ["moon"],
    jupiter: ["mercury", "venus"],
    venus: ["sun", "moon"],
    saturn: ["sun", "moon", "mars"],
  };
  const runs = (x: string) =>
    chart.periods!.some(
      (d) => !d.sub && d.planet === x && d.end > OUTLOOK.from && d.start < OUTLOOK.until,
    );
  const speaks = (x: string) =>
    !low(x) &&
    !enemy[x]!.includes(LORD[s[x]!]!) &&
    ![6, 8, 12].includes(H(x)) &&
    !(chart.combust as string[]).includes(x) &&
    runs(x);
  const seen = (x: string) => good.some((g) => near(g, x) || sees(g, x));
  const isCombust = (x: string) => (chart.combust as string[]).includes(x);
  const foe = (x: string) => (enemy[x] ?? []).includes(LORD[s[x]!]!);
  const NTH =
    "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth".split(" ");
  // Every place by its verse: which house's lord, and where BPHS 24 says something we tell.
  const PLACES: Record<number, number[]> = {
    1: [2, 3, 9, 10, 11, 12],
    2: [1, 2, 4, 5, 9, 10],
    4: [2, 3, 4, 5, 7, 8, 9, 10, 12],
    5: [2, 4, 10, 11],
    9: [1, 2, 3, 4, 5, 6, 8, 9, 10, 12],
    10: [1, 2, 4, 5, 6, 8, 9, 10, 12],
    11: [1, 3, 4, 8, 9, 10, 11, 12],
    12: [1, 4, 8, 10],
  };
  const places = Object.entries(PLACES).flatMap(([n, houses]) =>
    houses.map((h) => {
      const isThere = H(l[+n]!) === h && !(n === "1" && h === 12 && seen(L1));
      return [`place.${NTH[+n - 1]}_in_${NTH[h - 1]}`, isThere];
    }),
  );
  // BJ 20.11: a good result is gone in the lowest sign or too near the Sun.
  const GOOD_AT: Record<string, number[]> = {
    sun: [10, 11],
    moon: [2, 4, 10, 11],
    mars: [10, 11],
    mercury: [2, 4, 10, 11],
    jupiter: [2, 4, 10, 11],
    venus: [2, 4, 10, 11],
    saturn: [10, 11],
  };
  const stands = CONTENT_PLANETS.flatMap((x) =>
    [2, 4, 10, 11]
      .filter((h) => !(x === "rahu" && h === 4))
      .map((h) => {
        const isLost = GOOD_AT[x]?.includes(h) && (low(x) || isCombust(x));
        return [`stands.${x}_${NTH[h - 1]}`, H(x) === h && !isLost];
      }),
  );
  const counted = [2, 4, 10, 11].flatMap((h) => [
    [`points.${NTH[h - 1]}_many`, p[h - 1]! > 30],
    [`points.${NTH[h - 1]}_few`, p[h - 1]! < 25],
  ]);
  const easy = [1, 4, 5, 7, 9, 10, 11];
  /** BPHS 48.18: in the 11th with the lord of the 3rd or 6th. */
  const isSpoilt = (x: string) => H(x) === 11 && (near(x, l[3]!) || near(x, l[6]!));
  const periods = CONTENT_PLANETS.flatMap((x) => {
    const isNode = x === "rahu" || x === "ketu";
    const home = !isNode && (own(x) || top(x));
    const needsHelp =
      isNode || x === "moon" || x === "mars" || (x === "saturn" && ![9, 11].includes(H(x)));
    const well =
      easy.includes(H(x)) &&
      (!needsHelp || home || seen(x)) &&
      !isSpoilt(x) &&
      (isNode || (!low(x) && !foe(x) && !isCombust(x)));
    const same = s[x] === (chart.d9 as Record<string, number>)[x];
    const badly = isNode
      ? (x === "ketu" ? [2, 8, 12] : [8, 12]).includes(H(x)) &&
        (x === "rahu" || bad.some((b) => near(b, x) || sees(b, x)))
      : !home &&
        ((x === "venus" ? [6, 8] : [6, 8, 12]).includes(H(x)) ||
          ([2, 3].includes(H(x)) && (low(x) || foe(x)))) &&
        !(same && (low(x) || isCombust(x)));
    return [
      [`period.${x}_good`, runs(x) && well],
      [`period.${x}_hard`, runs(x) && badly],
    ];
  });
  const lordly = (x: string) => speaks(x) && easy.includes(H(x)) && !isSpoilt(x);
  // PD 20.29: the place of the shorter period's planet counted from that of the main period.
  const subs = chart
    .periods!.filter((d) => d.sub && d.end > OUTLOOK.from && d.start < OUTLOOK.until)
    .flatMap((d) => {
      const middle = (Date.parse(d.start) + Date.parse(d.end)) / 2;
      const main = chart.periods!.find(
        (m) => !m.sub && Date.parse(m.start) <= middle && middle < Date.parse(m.end),
      );
      if (!main || main.planet === d.planet) return [];
      const place = ((s[d.planet]! - s[main.planet]! + 12) % 12) + 1;
      const areFoes = (a: string, b: string) =>
        (enemy[a] ?? []).includes(b) || (enemy[b] ?? []).includes(a);
      if ([6, 8, 12].includes(place)) return ["patience"];
      if (areFoes(d.planet, main.planet) || areFoes(d.planet, L1)) return [];
      return [
        ({ 2: "second", 4: "fourth", 10: "tenth", 11: "eleventh" } as never)[place] ?? "easy",
      ];
    });
  return {
    ...(Object.fromEntries([...places, ...stands, ...counted, ...periods]) as Record<
      string,
      boolean
    >),
    ...Object.fromEntries(
      Object.keys(high).map((x) => [
        `work.kind_${x}`,
        LORD[(chart.d9 as Record<string, number>)[L10]!] === x,
      ]),
    ),
    ...Object.fromEntries(
      ["second", "fourth", "tenth", "eleventh", "easy", "patience"].map((k) => [
        `sub.${k}`,
        (subs as string[]).includes(k),
      ]),
    ),
    "keep.second_lord_dignity": own(L2) || top(L2),
    "work.tenth_lord_benefic": base.includes(H(L10)) && good.some((g) => near(g, L10)),
    "home.fourth_tenth_together": base.includes(H(L4)) && near(L4, L10),
    "period.first": lordly(L1),
    "period.fourth": lordly(L4),
    "period.tenth": lordly(L10),
    "dhan.five_eleven": H(L5) === 5 && eleven[L5]!.every((x) => H(x) === 11),
    "dhan.own_ascendant": H(L1) === 1 && helpers[L1]!.every((x) => near(x, L1) || sees(x, L1)),
    "dhan.khadga": H(L2) === 9 && H(L9) === 2 && base.includes(H(L1)),
    "dhan.lakshmi": [1, 4, 7, 10].includes(H(L9)) && (own(L9) || top(L9)) && strong(L1),
    "dhan.vasumat":
      (trio.every((x) => grow.includes(H(x))) || trio.every((x) => grow.includes(fromMoon(x)))) &&
      good.includes("mercury"),
    "dhan.second_eleventh_swap": H(L2) === 11 && H(L11) === 2,
    "dhan.jupiter_second_lord": L2 === "jupiter" && (H(L2) === 2 || near(L2, "mars")),
    "dhan.second_in_eleventh": H(L2) === 11,
    "dhan.eleventh_in_second": H(L11) === 2,
    "dhan.ninth_in_eleventh": H(L9) === 11,
    "dhan.durudhura": after && before,
    "dhan.sunapha": after && !before,
    "dhan.eleventh_lord_placed":
      ([...base, 11].includes(H(L11)) || top(L11)) &&
      !weak &&
      !(chart.combust as string[]).includes(L11),
    "dhan.second_lord_placed": [2, ...base].includes(H(L2)),
    "care.eleventh_lord_weak": weak,
    "care.second_lord_away": H(L2) === 12 || (H(L2) === 6 && !good.some((x) => near(x, L2))),
    "care.second_lord_eighth": H(L2) === 8,
    "care.mars_saturn_second": H("mars") === 2 && H("saturn") === 2 && !sees("mercury", "mars"),
    "keep.good_spending": spend,
    "keep.points": p[10]! > p[9]! && p[11]! < p[10]! && p[0]! > p[11]!,
    "keep.twelfth_in_eleventh": H(L12) === 11,
    "keep.twelfth_in_twelfth": H(L12) === 12,
    "keep.twelfth_in_second": H(L12) === 2,
    "home.fourth_supported": [L4, L1].some((x) => H(x) === 4 && good.some((g) => sees(g, x))),
    "home.fourth_lord_dignity": own(L4) || top(L4) || d9(L4),
    "work.tenth_lord_strong": strong(L10) && (own(L10) || top(L10) || d9(L10)),
    "work.tenth_in_eleventh": H(L10) === 11,
    "period.ninth": speaks(L9),
    "period.eleventh": speaks(L11),
    "period.second": speaks(L2),
    "period.fortune": speaks(L5),
  };
}

describe("the rules against a second program", () => {
  it("agrees on 6,000 random charts, for every rule, both ways", () => {
    const next = randomFrom(9);
    const seen = new Map<string, Set<boolean>>();
    for (let i = 0; i < 6_000; i += 1) {
      const chart = randomChart(next);
      const outcome = outcomeOf(chart);
      const expected = second(chart);
      if (outcome.status !== "done") {
        expect(outcome.code).toBe("too_little_to_say");
        expect(Object.values(expected)).not.toContain(true);
        continue;
      }
      const said = keysOf(outcome.interpretation);
      for (const [key, isTrue] of Object.entries(expected)) {
        const reason = reasonOf(outcome.interpretation, key);
        const found = said.includes(key) || /^(replaced|limit|cancelled)$/.test(reason ?? "");
        if (found !== isTrue) expect.fail(`${key}: ${JSON.stringify(chart)}`);
        seen.set(key, (seen.get(key) ?? new Set()).add(isTrue));
      }
    }
    // Two are rarer than one in a thousand. They have their own charts below.
    const once = [...seen].filter(([, both]) => both.size < 2).map(([key]) => key);
    expect(
      once.every((key) => /five_eleven|khadga/.test(key)),
      once.join(),
    ).toBe(true);
    expect(seen.size).toBe(167);
  }, 60_000);

  it("finds the two rarest, and not when one planet moves", () => {
    // Aries rises, so the Sun rules the 5th. Saturn, Moon and Jupiter belong in the 11th.
    const five = aries({ sun: 5, saturn: 11, moon: 11, jupiter: 11 });
    expect(keysOf(read(five))).toContain("dhan.five_eleven");
    expect(keysOf(read(aries({ sun: 5, saturn: 11, moon: 11, jupiter: 10 })))).not.toContain(
      "dhan.five_eleven",
    );
    // Venus rules the 2nd and Jupiter the 9th.
    const swapped = aries({ venus: 9, jupiter: 2, mars: 1 });
    expect(keysOf(read(swapped))).toContain("dhan.khadga");
    expect(reasonOf(read(swapped), "dhan.second_lord_placed")).toBe("replaced");
    expect(keysOf(read(aries({ venus: 9, jupiter: 2, mars: 3 })))).not.toContain("dhan.khadga");
  });
});

describe("missing and uncertain findings", () => {
  const charts = Array.from({ length: 40 }, (_, i) => randomChart(randomFrom(100 + i)));

  it("never turns a missing finding into a yes or a no", () => {
    for (const chart of charts) {
      const full = second(chart);
      for (const id of Object.keys(resultOf(chart).findings)) {
        const outcome = outcomeOf({ ...chart, missing: [id] });
        if (outcome.status !== "done") continue;
        const { interpretation } = outcome;
        for (const statement of statementsOf(interpretation)) {
          expect(full[statement.rule.key], `${id} ${statement.rule.key}`).toBe(true);
          expect(statement.evidence.map((e) => e.finding)).not.toContain(id);
        }
        for (const left of interpretation.leftOut) {
          if (left.reason === "no") expect(full[left.rule], `${id} ${left.rule}`).toBe(false);
        }
      }
    }
  }, 60_000);

  it("shows a border only with the note, and never as certain", () => {
    for (const chart of charts) {
      for (const planet of CONTENT_PLANETS) {
        const outcome = outcomeOf({ ...chart, border: [`d1.planet.${planet}`] });
        if (outcome.status !== "done") continue;
        for (const s of statementsOf(outcome.interpretation)) {
          const uses = s.evidence.some((e) => e.certainty === "near_border");
          expect(uses).toBe(s.certainty === "border");
          expect(s.note?.key ?? null).toBe(uses ? "frame.border" : null);
          if (uses) expect(s.chapter).not.toBe("dasha_periods");
        }
      }
    }
  });

  it("says nothing about houses when the ascendant is missing", () => {
    const interpretation = read(aries({ venus: 11, mercury: 2 }, { missing: ["d1.ascendant"] }));
    // Only what is counted from the Moon is left.
    const free = /sunapha|durudhura|vasumat|^period\.|^sub\./;
    expect(keysOf(interpretation).filter((key) => !free.test(key))).toEqual([]);
    expect(reasonOf(interpretation, "dhan.second_in_eleventh")).toBe("unknown");
    expect(
      interpretation.leftOut.find((l) => l.rule === "dhan.second_in_eleventh")!.missing,
    ).toEqual(["d1.ascendant"]);
  });

  it("says that nothing was found only when every rule is a certain no", () => {
    // Venus, lord of the 2nd, in the 8th. Saturn, lord of the 11th, in the 3rd.
    const none = aries({ moon: 6, mars: 3, venus: 8 });
    const sure = read(none);
    const opened = "frame.open_wealth_combinations";
    expect(notesOf(sure, "wealth_combinations")).toEqual([opened, "frame.none_found"]);
    expect(chapter(sure, "wealth_combinations").state).toBe("shown");
    const unsure = read({ ...none, missing: ["d1.planet.saturn"] });
    expect(notesOf(unsure, "wealth_combinations")).toEqual([opened, "frame.not_all_checked"]);
    expect(chapter(unsure, "wealth_combinations").state).toBe("shortened");
  });

  it("keeps quiet about periods without combustion or with an unclear border", () => {
    const chart = aries(
      { sun: 5 },
      { periods: [{ planet: "sun", start: "2026-02-01", end: "2029-06-01" }] },
    );
    const told = read(chart);
    // The Sun is never combust.
    const text = statementsOf(told).find((s) => s.rule.key === "period.fortune")!;
    expect(text.text.text).not.toMatch(/[{}]|20\d\d/);
    // The months stand once, above everything about this period.
    const [group, ...others] = chapter(told, "dasha_periods").groups;
    expect(others).toEqual([]);
    expect(group!.statements).toContain(text.id);
    expect(group!.periods).toMatchObject([
      { planet: "The Sun", range: { text: "about February 2026 to June 2029" } },
    ]);
    const saturn = aries(
      { saturn: 11 },
      { periods: [{ planet: "saturn", start: "2026-02-01", end: "2040-06-01" }] },
    );
    expect(keysOf(read(saturn))).toContain("period.eleventh");
    expect(reasonOf(read({ ...saturn, combust: ["saturn"] }), "period.eleventh")).toBe("no");
    expect(reasonOf(read({ ...saturn, missing: ["d1.combust.saturn"] }), "period.eleventh")).toBe(
      "unknown",
    );
    const onBorder = read({ ...saturn, border: ["dasha.main.1"] });
    expect(reasonOf(onBorder, "period.eleventh")).toBe("unknown");
    expect(chapter(onBorder, "outlook").state).toBe("left_out");
  });

  it("names two months when a date may fall in either, and drops a wider range", () => {
    const chart = aries(
      { sun: 5 },
      { periods: [{ planet: "sun", start: "2028-03-31", end: "2030-06-15" }] },
    );
    const result = structuredClone(resultOf(chart)) as {
      findings: Record<string, { value: unknown }>;
    };
    const set = (latest: string) => {
      (result.findings["dasha.main.1"]!.value as { start: { latest: string } }).start.latest =
        latest;
      return outcomeOf(chart, { result: result as never, language: "hi" });
    };
    const near = set("2028-04-02");
    expect(JSON.stringify(near)).toContain("लगभग मार्च 2028 या अप्रैल 2028 से जून 2030 तक");
    const wide = set("2028-09-02");
    expect(JSON.stringify(wide)).not.toContain("लगभग मार्च 2028");
    // Not sure enough for a statement, but the table may still name the year.
    if (wide.status !== "done") throw new Error(wide.code);
    expect(chapter(wide.interpretation, "dasha_periods").statements).toEqual([]);
    expect(chapter(wide.interpretation, "outlook").periods).toMatchObject([{ from: "2028" }]);
  });

  it("keeps a period that may touch the five years, and only that (audit 6)", () => {
    const rowsAfter = (which: "start" | "end", date: string, moved: Record<string, string>) => {
      const period = { planet: "sun", start: "2021-01-05", end: "2030-01-05", [which]: date };
      const chart = aries({ sun: 5 }, { periods: [period as never] });
      const result = structuredClone(resultOf(chart)) as {
        findings: Record<string, { value: Record<string, object> }>;
      };
      Object.assign(result.findings["dasha.main.1"]!.value[which]!, moved);
      const interpretation = read(chart, { result: result as never });
      return chapter(interpretation, "outlook").periods?.length ?? 0;
    };
    // By its middle date it was over before the order.
    expect(rowsAfter("end", "2026-12-10", { latest: "2026-12-31" })).toBe(0);
    expect(rowsAfter("end", "2026-12-10", { latest: OUTLOOK.from })).toBe(1);
    // By its middle date it begins after the five years.
    const later = { start: "2032-02-01", earliest: "2032-01-02" };
    expect(rowsAfter("start", later.start, { earliest: later.earliest })).toBe(0);
    expect(rowsAfter("start", later.start, { earliest: OUTLOOK.until })).toBe(1);
  });
});

describe("rules that disagree", () => {
  it("shows both sides with the sentence that joins them", () => {
    // Venus in the 11th helps. Saturn in the 1st house of Aries is in its lowest sign.
    const both = read(aries({ venus: 11, saturn: 1 }));
    expect(keysOf(both)).toEqual(
      expect.arrayContaining(["dhan.second_in_eleventh", "care.eleventh_lord_weak"]),
    );
    expect(keysOf(both)).not.toContain("dhan.eleventh_lord_placed");
    expect(notesOf(both, "strengths_weaknesses")).toContain("frame.both_signs");
    const one = read(aries({ venus: 11, saturn: 3 }));
    expect(one.chapters.flatMap((c) => c.notes.map((n) => n.key))).not.toContain(
      "frame.both_signs",
    );
  });

  it("does not call the lord of gains well placed when the Sun is too near", () => {
    // Saturn rules the 11th for Aries. The 5th has no verse of its own that we tell.
    const placed = aries({ saturn: 5 });
    expect(keysOf(read(placed))).toContain("dhan.eleventh_lord_placed");
    const near = read({ ...placed, combust: ["saturn"] });
    expect(reasonOf(near, "dhan.eleventh_lord_placed")).toBe("no");
    // The provider's word alone holds a statement back. It never causes one.
    expect(keysOf(near)).not.toContain("care.eleventh_lord_weak");
    const unknown = read({ ...placed, missing: ["d1.combust.saturn"] });
    expect(reasonOf(unknown, "dhan.eleventh_lord_placed")).toBe("unknown");
  });

  it("replaces a general rule only when the special one is certain", () => {
    const swap = aries({ venus: 11, saturn: 2 });
    expect(keysOf(read(swap))).toContain("dhan.second_eleventh_swap");
    expect(reasonOf(read(swap), "dhan.second_in_eleventh")).toBe("replaced");
    const unsure = read({ ...swap, border: ["d1.planet.saturn"] });
    expect(keysOf(unsure)).toEqual(
      expect.arrayContaining(["dhan.second_eleventh_swap", "dhan.second_in_eleventh"]),
    );
  });

  it("waits when two rules say the opposite and nobody explained it", () => {
    const content = firstRelease((all) => {
      const rule = all["care.second_lord_away"] as RuleDefinition;
      all["care.second_lord_away"] = {
        ...rule,
        when: { test: "in_house", who: "lord:2", houses: [11] },
      };
      for (const key of ["dhan.second_in_eleventh"]) {
        all[key] = { ...(all[key] as RuleDefinition), together: [] };
      }
    });
    expect(outcomeOf(aries({ venus: 11 }), { content })).toEqual({
      status: "hold",
      code: "statements_conflict",
    });
  });

  it("shows at most eight in a chapter and lists the rest", () => {
    const content = firstRelease((all) => {
      for (const [key, value] of Object.entries(all)) {
        const rule = value as RuleDefinition;
        if (rule.chapter !== "wealth_combinations") continue;
        all[key] = { ...rule, replaces: [], when: { test: "in_house", who: "sun", houses: [3] } };
      }
    });
    const many = read(aries({}), { content });
    expect(chapter(many, "wealth_combinations").statements).toHaveLength(8);
    expect(many.leftOut.filter((l) => l.reason === "limit")).toHaveLength(6);
  });
});

describe("two opposite rules, one in place of the other", () => {
  it("counts what is in the chart, and says 'told elsewhere' only when it is", () => {
    const random = randomFrom(11);
    const rules = new Map(release.rules.map((r) => [r.key, r.definition]));
    const list = [...rules].filter(([, r]) => r.chapter === "wealth_combinations");
    const seen = { elsewhere: 0, void: 0, absent: 0 };
    for (let at = 0; at < 1000; at += 1) {
      const i = read(randomChart(random));
      const said = keysOf(i);
      const others = (key: string) =>
        [...rules].filter(([, rule]) => rule.replaces.includes(key)).map(([other]) => other);
      const isCovered = (key: string): boolean =>
        others(key).some(
          (o) => said.includes(o) || (reasonOf(i, o) === "replaced" && isCovered(o)),
        );
      const { found } = chapter(i, "summary").summary!.combinations!;
      for (const [key] of list) {
        const reason = reasonOf(i, key);
        // Certain and said, or its place was taken by something that is still there.
        const isBorder = statementsOf(i).some(
          (s) => s.rule.key === key && s.certainty === "border",
        );
        const isThere =
          (said.includes(key) && !isBorder) || (reason === "replaced" && isCovered(key));
        expect(found.includes(key), key).toBe(isThere);
        if (reason === "replaced" && !isThere) seen.void += 1;
        if (reason === "no" && others(key).some((o) => said.includes(o))) seen.absent += 1;
      }
      const isShown = notesOf(i, "wealth_combinations").includes("frame.told_elsewhere");
      expect(isShown).toBe(found.some((key) => !said.includes(key)));
      if (isShown) seen.elsewhere += 1;
    }
    expect(Object.entries(seen).filter(([, count]) => count === 0)).toEqual([]);
  });

  it("does not point elsewhere when that chapter had no room left", () => {
    // Every rule about work holds, and those before the covering one fill the chapter.
    const content = firstRelease((all) => {
      const always = { test: "in_house", who: "sun", houses: [3] };
      for (const [key, value] of Object.entries(all)) {
        const rule = value as RuleDefinition;
        if (rule.chapter !== "income_career" || rule.replaces.length > 0) continue;
        all[key] = { ...rule, priority: 1, stance: "neutral", when: always };
      }
    });
    const isWork = (key: string) =>
      content.rules.find((r) => r.key === key)!.definition.chapter === "income_career";
    const random = randomFrom(5);
    let full = 0;
    for (let at = 0; at < 400; at += 1) {
      const chart = randomChart(random);
      const outcome = outcomeOf(
        { ...chart, signs: { ...chart.signs, sun: (chart.rising + 2) % 12 } },
        { content },
      );
      if (outcome.status !== "done") continue;
      const i = outcome.interpretation;
      const dropped = i.leftOut.filter((l) => l.reason === "limit" && isWork(l.rule));
      const covers = dropped.flatMap(
        ({ rule }) => content.rules.find((r) => r.key === rule)!.definition.replaces,
      );
      const { found } = chapter(i, "summary").summary!.combinations!;
      const lost = found.filter((key) => covers.includes(key) && !keysOf(i).includes(key));
      if (lost.length === 0 || found.some((key) => !keysOf(i).includes(key) && !lost.includes(key)))
        continue;
      full += 1;
      expect(notesOf(i, "wealth_combinations")).not.toContain("frame.told_elsewhere");
    }
    expect(full).toBeGreaterThan(0);
  });
  it("never says both, also when a planet stands on a border", () => {
    const [special, general] = ["keep.good_spending", "keep.twelfth_in_twelfth"];
    const sure = read(aries({ jupiter: 12 }));
    expect([keysOf(sure).includes(special), reasonOf(sure, general)]).toEqual([true, "replaced"]);
    const unsure = read(aries({ jupiter: 12 }, { border: ["d1.planet.jupiter"] }));
    expect([keysOf(unsure).includes(special), reasonOf(unsure, special)]).toEqual([
      false,
      "border",
    ]);
    // Jupiter also rules the 9th for Aries, and 24.108 speaks well of that spending where 24.144
    // does not. Both are void, so the general one is not said either.
    expect(reasonOf(unsure, general)).toBe("cancelled");
  });
});

describe("limits known before anything is paid", () => {
  it("never takes more steps than a release is measured with", () => {
    const random = randomFrom(7);
    for (let n = 0; n < 60; n += 1) {
      const result = resultOf(randomChart(random));
      for (const { key, definition } of release.rules) {
        const steps = { taken: 0 };
        new ChartReader(result, true, steps).check(definition.when);
        expect(steps.taken, key).toBeLessThanOrEqual(mostSteps(definition.when));
      }
    }
  });
  it("does not say that no period rule applies when the periods are not known", () => {
    const known = resultOf(aries({ venus: 11, saturn: 11 }));
    const findings = Object.fromEntries(
      Object.entries(known.findings).filter(([id]) => !id.startsWith("dasha.")),
    );
    const omitted = { ...known.omitted, "dasha.main.1": "changes_in_margin" as const };
    const outcome = outcomeOf(aries({ venus: 11, saturn: 11 }), {
      result: { ...known, findings, omitted },
    });
    if (outcome.status !== "done") throw new Error(outcome.code);
    const own = outcome.interpretation.chapters.find((c) => c.key === "dasha_periods")!;
    expect(own.notes.map((note) => note.key)).toEqual([
      "frame.open_dasha_periods",
      "frame.not_all_checked",
    ]);
  });
});

describe("content that may not be used", () => {
  const chart = aries({ venus: 11, saturn: 11 });
  it("drops a withdrawn rule or text, in the language of the order", () => {
    for (const ref of [
      contentRef("dhan.second_in_eleventh", "-", 1),
      contentRef("dhan.second_in_eleventh", "en", 1),
    ]) {
      const after = read(chart, { withdrawn: new Set([ref]) });
      expect(reasonOf(after, "dhan.second_in_eleventh")).toBe("withdrawn");
    }
    const other = new Set([contentRef("dhan.second_in_eleventh", "en", 2)]);
    expect(keysOf(read(chart, { withdrawn: other }))).toContain("dhan.second_in_eleventh");
  });

  it("waits when a needed text is withdrawn or the language is missing, before any payment", () => {
    const gone = new Set([contentRef("frame.made_by", "en", 1)]);
    expect(contentProblem(release, gone, "en")).toBe("content_withdrawn");
    expect(contentProblem(release, gone, "hi")).toBeNull();
    expect(contentProblem(release, new Set(), "ta")).toBe("language_missing");
    expect(contentProblem(release, new Set(), "__proto__")).toBe("language_missing");
    expect(outcomeOf(chart, { withdrawn: gone })).toEqual({
      status: "hold",
      code: "content_withdrawn",
    });
    const without = { ...release, texts: release.texts.filter((t) => t.language === "en") };
    expect(outcomeOf(chart, { content: without, language: "hi" })).toEqual({
      status: "hold",
      code: "language_missing",
    });
  });

  it("waits when a finished sentence says something blocked", () => {
    const content = structuredClone(release) as typeof release;
    const text = content.texts.find(
      (t) => t.key === "dhan.second_in_eleventh" && t.language === "en",
    )!;
    (text.definition as { text: string }).text = "You will become rich.";
    expect(outcomeOf(chart, { content })).toEqual({ status: "hold", code: "blocked_statement" });
  });

  it("leaves the practices out when all are withdrawn", () => {
    const refs = Object.keys(readContent("texts.en.json")).filter((k) => k.startsWith("practice."));
    const after = read(chart, { withdrawn: new Set(refs.map((k) => contentRef(k, "en", 1))) });
    expect(chapter(after, "practices")).toMatchObject({
      state: "left_out",
      notes: [],
      practices: [],
    });
    expect(notesOf(read(chart), "practices")).toEqual(["frame.practices"]);
  });

  it("stops a report that would take too many tests", () => {
    const steps = { taken: 0 };
    const reader = new ChartReader(resultOf(chart), true, steps);
    const rule = releasedRule(
      "dhan.own_ascendant",
      readContent("rules.json")["dhan.own_ascendant"],
    );
    expect(() => {
      for (let i = 0; i < 10_000; i += 1) reader.check(rule.definition.when);
    }).toThrow(/Too many tests/);
    expect(steps.taken).toBeLessThan(20_010);
  });
});

describe("the trail", () => {
  it("leads from every statement to its rule, text, source, release and findings", () => {
    const next = randomFrom(77);
    for (let i = 0; i < 200; i += 1) {
      const chart = randomChart(next);
      const outcome = outcomeOf(chart, { language: i % 2 ? "hi" : "en" });
      if (outcome.status !== "done") continue;
      const { findings } = resultOf(chart);
      const { interpretation } = outcome;
      for (const s of statementsOf(interpretation)) {
        const rule = release.rules.find((r) => r.key === s.rule.key)!;
        expect(s.rule).toEqual({ key: rule.key, version: rule.version, checksum: rule.checksum });
        expect(s.sources).toEqual(rule.definition.sources);
        expect(s.release).toEqual(PIN);
        const text = release.texts.find(
          (t) => t.key === s.text.key && t.language === s.text.language,
        )!;
        expect(s.text.checksum).toBe(text.checksum);
        expect(s.evidence.length).toBeGreaterThan(0);
        for (const e of s.evidence)
          expect(e).toEqual({ finding: e.finding, fact: e.fact, ...findings[e.finding]! });
      }
      // Every rule ends exactly once: shown, or left out with a reason.
      const all = [...keysOf(interpretation), ...interpretation.leftOut.map((l) => l.rule)].sort();
      expect(all).toEqual(release.rules.map((r) => r.key).sort());
      const ids = new Set(statementsOf(interpretation).map((s) => s.id));
      const { areas, now } = chapter(interpretation, "summary").summary!;
      const counted = [...areas, now!].flatMap((c) => [...c.helps, ...c.limits, ...c.neutral]);
      expect(counted.every((id) => ids.has(id))).toBe(true);
    }
  });

  it("gives the same result for the same input, whatever the order of the rules", () => {
    const chart = randomChart(randomFrom(5));
    const turned = {
      ...release,
      rules: [...release.rules].reverse(),
      texts: [...release.texts].reverse(),
    };
    expect(outcomeOf(chart, { content: turned })).toEqual(outcomeOf(chart));
  });

  it("shows the chart in the words of the glossary", () => {
    const rows = chapter(read(aries({})), "chart_overview").chart;
    expect(rows).toHaveLength(10);
    expect(rows[0]).toMatchObject({ label: "Ascendant".toLowerCase(), sign: "Aries", house: 1 });
    expect(SIGN).toHaveLength(12);
  });
});
