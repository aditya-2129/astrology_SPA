/** The versioned definitions of a product: form, call plan and report. */
import {
  REPORT_CHAPTERS,
  RETENTION_DAYS,
  isRuleOf,
  parseDefinitionPins,
  parseFormDefinition,
  parsePlanDefinition,
  parseReportDefinition,
  textsNeededBy,
  type ReportDefinition,
} from "@arthaveda/core";
import { DHAN_YOG_PLAN, callPlan } from "@arthaveda/astrology";
import { describe, expect, it } from "vitest";
import { REPORT, firstRelease, readContent } from "./content-fixture.ts";

const file = readContent("definitions.json") as Record<
  "form" | "plan" | "report",
  { version: number; definition: object; maxCostMicros?: number }
>;
type Loose = Record<string, unknown> & { chapters: { key: string; evidence: string[] }[] };
const report = (change: (r: Loose) => void) => () => {
  const copy = structuredClone(file.report.definition) as Loose;
  change(copy);
  return parseReportDefinition(copy);
};

describe("the definitions in the repository", () => {
  it("are of the right form, and the call plan is one the code knows", () => {
    expect(parseFormDefinition(file.form.definition)).toMatchObject({
      precisions: ["exact", "approximate"],
    });
    const { plan, planVersion } = parsePlanDefinition(file.plan.definition);
    expect(callPlan(plan, planVersion)).toBe(DHAN_YOG_PLAN);
    expect(callPlan(plan, planVersion - 1)).toBeNull();
    expect(callPlan("toString", 1)).toBeNull();
    expect(file.plan.maxCostMicros).toBe(3_000_000);
  });

  it("name every chapter once, and only answers that the plan buys", () => {
    expect(REPORT.chapters.map((c) => c.key)).toEqual([...REPORT_CHAPTERS]);
    const bought = new Set<string>(DHAN_YOG_PLAN.slots.map((s) => s.operation));
    const used = new Set(REPORT.chapters.flatMap((c) => c.evidence));
    expect([...used].filter((key) => !bought.has(key))).toEqual([]);
    // These two only prove that both sides read the birth moment in the same way.
    expect([...bought].filter((key) => !used.has(key))).toEqual(["birth_details", "astro_details"]);
  });

  it("list for each chapter every answer its rules can rest on", () => {
    // A rule names what it reads. Everything reads the planets, and the dates come with periods.
    const readBy = (part: unknown): string[] => {
      if (Array.isArray(part)) return part.flatMap(readBy);
      if (typeof part !== "object" || part === null) return [];
      const { test, in: wanted } = part as { test?: string; in?: string[] };
      const usesD9 = test === "d9_lord_is" || test === "same_sign_d9";
      return [
        ...(test === "strong" ? ["shadbala"] : []),
        ...(test?.startsWith("points_") ? ["sarvashtak"] : []),
        ...(usesD9 || wanted?.includes("own_d9") ? ["horo_chart_d9"] : []),
        ...Object.values(part).flatMap(readBy),
      ];
    };
    const { rules } = firstRelease();
    for (const { key, evidence } of REPORT.chapters) {
      const own = rules.filter((rule) => rule.definition.chapter === key);
      const wanted = new Set(own.flatMap((rule) => ["planets", ...readBy(rule.definition)]));
      expect([key, [...wanted].filter((answer) => !evidence.includes(answer as never))]).toEqual([
        key,
        [],
      ]);
    }
  });

  it("take every rule of the set, and every text they need is there", () => {
    const { rules, texts } = firstRelease();
    expect(rules.filter((r) => !isRuleOf(REPORT, r.definition)).map((r) => r.key)).toEqual([]);
    const known = new Set(texts.map((t) => t.key));
    expect(textsNeededBy(REPORT).filter((key) => !known.has(key))).toEqual([]);
  });

  it("keep a report as long as the personal details", () => {
    const seed = readContent("../configuration/seed.json");
    expect(JSON.stringify(seed)).toContain(`"retentionDays":${RETENTION_DAYS.personalDetails}`);
  });
});

describe("a definition", () => {
  it("is refused with anything unknown, twice or missing", () => {
    expect(report((r) => void (r.formula = "a + b"))).toThrow();
    expect(report((r) => void (r.schema = 2))).toThrow();
    expect(report((r) => void (r.contentSet = "../secret"))).toThrow();
    expect(report((r) => void (r.languages = ["en", "xx"]))).toThrow();
    expect(report((r) => void (r.review = "none"))).toThrow();
    expect(report((r) => void (r.chapters[2] = r.chapters[1]!))).toThrow(/duplicate/);
    expect(report((r) => void (r.chapters[0]!.key = "vastu"))).toThrow();
    expect(report((r) => void (r.chapters = r.chapters.slice(1)))).toThrow(/introduction/);
    expect(report((r) => void (r.summary = null))).toThrow(/belong together/);
    const without = (key: string) =>
      report((r) => void (r.chapters = r.chapters.filter((c) => c.key !== key)));
    expect(without("summary")).toThrow(/belong together/);
    expect(without("keeping_money")).toThrow(/unknown chapter/);
    const areas = (keep: (key: string) => boolean) =>
      report((r) => {
        const summary = r.summary as { areas: { key: string }[] };
        summary.areas = summary.areas.filter((a) => keep(a.key));
      });
    expect(areas((key) => key !== "keeping")).toThrow(/earning and keeping/);
  });

  it("of a form needs a margin exactly when a rough time is taken", () => {
    const form = file.form.definition;
    expect(() => parseFormDefinition({ ...form, precisions: ["exact"] })).toThrow(/margins/);
    expect(() => parseFormDefinition({ ...form, margins: [] })).toThrow(/margins/);
    expect(() => parseFormDefinition({ ...form, precisions: ["unknown"] })).toThrow();
    expect(parseFormDefinition({ ...form, precisions: ["exact"], margins: [] })).toMatchObject({
      margins: [],
    });
  });

  it("of an order is bound by complete pins only", () => {
    const pin = { id: "frm_abcdefgh12", version: 1, checksum: "a".repeat(64) };
    const pins = { form: pin, plan: { ...pin, id: "cpl_1" }, report: { ...pin, id: "rdf_1" } };
    expect(parseDefinitionPins(pins)).toEqual(pins);
    for (const bad of [
      null,
      [],
      { ...pins, form: undefined },
      { ...pins, extra: pin },
      { ...pins, plan: { ...pin, checksum: "short" } },
    ]) {
      expect(() => parseDefinitionPins(bad)).toThrow(
        expect.objectContaining({ detailCode: "definition_corrupt" }) as Error,
      );
    }
  });

  it("without a chapter does not ask for its texts", () => {
    const small: ReportDefinition = {
      ...REPORT,
      summary: null,
      chapters: REPORT.chapters.filter((c) =>
        ["introduction", "keeping_money", "how_made"].includes(c.key),
      ),
    };
    const needed = textsNeededBy(small);
    expect(needed).toContain("title.keeping_money");
    expect(needed.some((key) => /outlook|short_|lean_|now_|yogas|not_chapters/.test(key))).toBe(
      false,
    );
  });
});
