/** The first content as a release, and made-up charts given as signs. No provider, no network. */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { CalculationResult, Certainty, Finding, FindingValue } from "@arthaveda/astrology";
import {
  CONTENT_LANGUAGES,
  CONTENT_PLANETS,
  parseReportDefinition,
  parseRule,
  parseText,
  ruleChecksum,
  textChecksum,
  type ContentPlanet,
  type ContentRelease,
  type ReleasedRule,
} from "@arthaveda/core";

const DIR = resolve(import.meta.dirname, "../../content/dhan-yog");
export const readContent = (file: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(DIR, file), "utf8")) as Record<string, unknown>;

export function releasedRule(key: string, value: unknown, version = 1): ReleasedRule {
  const definition = parseRule(value, key);
  return { key, version, definition, checksum: ruleChecksum(key, version, definition) };
}
export function firstRelease(change: (rules: Record<string, unknown>) => void = () => undefined) {
  const source = readContent("rules.json");
  change(source);
  const rules = Object.entries(source).map(([key, value]) => releasedRule(key, value));
  const used = new Set(rules.map((rule) => rule.definition.text));
  const texts = CONTENT_LANGUAGES.flatMap((language) =>
    Object.entries(readContent(`texts.${language}.json`))
      .filter(([key]) => used.has(key) || /^(frame|title|practice|words)\./.test(key))
      .map(([key, value]) => {
        const definition = parseText(key, value, key);
        return {
          key,
          language,
          version: 1,
          definition,
          checksum: textChecksum(key, language, 1, definition),
        };
      }),
  );
  return { schema: 1, mark: "test", rules, texts } satisfies ContentRelease;
}

/** The product's own definition, and the day of a made-up order. */
export const REPORT = parseReportDefinition(
  (readContent("definitions.json").report as { definition: unknown }).definition,
);
export const ORDERED = { report: REPORT, today: "2027-01-01", revision: 1, madeOn: "2027-01-01" };
export const PIN = { release: 1, checksum: "a".repeat(64) };
export const OUTLOOK = { from: "2027-01-01", until: "2032-01-01" };
export const SIGN = [
  "aries",
  "taurus",
  "gemini",
  "cancer",
  "leo",
  "virgo",
  "libra",
  "scorpio",
  "sagittarius",
  "capricorn",
  "aquarius",
  "pisces",
];

export interface MadeUpChart {
  readonly rising: number;
  readonly signs: Readonly<Record<ContentPlanet, number>>;
  readonly d9?: Partial<Record<ContentPlanet, number>>;
  readonly strong?: readonly ContentPlanet[];
  readonly combust?: readonly ContentPlanet[];
  /** By house. */
  readonly points?: readonly number[];
  readonly periods?: readonly {
    planet: ContentPlanet;
    start: string;
    end: string;
    sub?: boolean;
  }[];
  /** Findings that stand on a border, or are missing. */
  readonly border?: readonly string[];
  readonly missing?: readonly string[];
}

export function resultOf(chart: MadeUpChart): CalculationResult {
  const findings: Record<string, Finding> = {};
  const omitted: Record<string, "changes_in_margin"> = {};
  const add = (id: string, value: FindingValue, certainty: Certainty = "certain") => {
    if (chart.missing?.includes(id)) {
      omitted[id] = "changes_in_margin";
      return;
    }
    findings[id] = {
      value,
      certainty: chart.border?.includes(id) ? "near_border" : certainty,
      source: {
        operation: "planets",
        calculatedAt: "2026-12-25T00:00:00.000Z",
        providerVersion: "test",
        checkVersion: 1,
        mappingVersion: 1,
        mode: "simulated",
        checked: "recalculated",
      },
    };
  };
  add("d1.ascendant", { sign: SIGN[chart.rising]! });
  for (const planet of CONTENT_PLANETS) {
    const sign = chart.signs[planet];
    // Without the ascendant nobody knows a house, as in the real findings.
    const isKnown = !chart.missing?.includes("d1.ascendant");
    const house = isKnown ? ((sign - chart.rising + 12) % 12) + 1 : null;
    add(`d1.planet.${planet}`, { sign: SIGN[sign]!, house });
    add(`d9.planet.${planet}`, { sign: SIGN[chart.d9?.[planet] ?? 0]! });
    if (planet !== "rahu" && planet !== "ketu") {
      add(`strength.planet.${planet}`, { isStrong: chart.strong?.includes(planet) ?? false });
      if (planet !== "sun") add(`d1.combust.${planet}`, chart.combust?.includes(planet) ?? false);
    }
  }
  SIGN.forEach((sign, at) => {
    const house = (at - chart.rising + 12) % 12;
    add(`points.sign.${sign}`, { total: chart.points?.[house] ?? 28 });
  });
  const day = (date: string) => ({ date, earliest: date, latest: date });
  (chart.periods ?? []).forEach(({ planet, start, end, sub }, at) =>
    add(
      `dasha.${sub ? "sub.1" : "main"}.${at + 1}`,
      { planet, start: day(start), end: day(end) },
      "range",
    ),
  );
  return {
    schemaVersion: 2,
    plan: { key: "test", version: 1 },
    mode: "simulated",
    conventions: {
      zodiac: "sidereal",
      ayanamsha: { name: "lahiri", degrees: 24 },
      houses: "whole_sign",
      nodes: "mean",
      dashaYearDays: 365.25,
    },
    time: { precision: "exact", marginMinutes: 0, offsetConfirmed: false },
    findings,
    omitted,
  };
}

/** The same numbers every time. */
export function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}
export function randomChart(next: (below: number) => number): MadeUpChart {
  const signs = Object.fromEntries(CONTENT_PLANETS.map((p) => [p, next(12)]));
  const rising = next(12);
  // Each planet leads at another time, so that every one falls into the five years now and then.
  const order = CONTENT_PLANETS.map((_, at) => CONTENT_PLANETS[(at + rising * 2) % 9]!);
  const some = () => CONTENT_PLANETS.slice(0, 7).filter(() => next(2) === 0);
  return {
    rising,
    signs: signs as MadeUpChart["signs"],
    d9: Object.fromEntries(CONTENT_PLANETS.map((p) => [p, next(12)])),
    strong: some(),
    combust: some().filter((p) => p !== "sun"),
    points: Array.from({ length: 12 }, () => 20 + next(15)),
    periods: [
      ...order.map((planet, at) => ({
        planet,
        start: `20${20 + at * 2}-03-10`,
        end: `20${22 + at * 2}-03-10`,
      })),
      ...order.slice(2, 8).map((planet, at) => ({
        planet,
        start: `20${26 + at}-05-10`,
        end: `20${27 + at}-02-10`,
        sub: true,
      })),
    ],
  };
}
