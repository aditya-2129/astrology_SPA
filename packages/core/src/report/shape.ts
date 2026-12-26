/**
 * The parts of a composed report. Everything a reader sees is a `TextRef` or a fact of the chart.
 * It stands here so that a page, the admin and the delivery can read one without the engine.
 */
import type { ContentLanguage } from "../content/blocked.ts";
import type { ClassicalSource, ReportChapter, Topic } from "../content/rules.ts";
import type { SummaryArea } from "./definitions.ts";

export type ReportMode = "simulated" | "live";

export interface ReleasePin {
  /** The number and checksum of the release that the order was placed with. */
  readonly release: number;
  readonly checksum: string;
}

export interface TextRef {
  readonly key: string;
  readonly language: ContentLanguage;
  readonly version: number;
  readonly checksum: string;
  readonly text: string;
}

export interface Evidence {
  readonly finding: string;
  readonly value: unknown;
  readonly certainty: "certain" | "near_border" | "range";
  readonly source: {
    readonly operation: string;
    readonly calculatedAt: string;
    readonly providerVersion: string;
    readonly checkVersion: number;
    readonly mappingVersion: number;
    readonly mode: ReportMode;
    readonly checked: string;
  };
  /** The same in the reader's words. Null: it stands in the heading. */
  readonly fact: string | null;
}

export interface Statement {
  readonly id: string;
  readonly chapter: ReportChapter;
  readonly certainty: "certain" | "border";
  readonly topic: Topic;
  readonly stance: "helps" | "limits" | "neutral";
  readonly about: string;
  readonly rule: { readonly key: string; readonly version: number; readonly checksum: string };
  readonly text: TextRef;
  /** Only for something on a border. */
  readonly note: TextRef | null;
  readonly sources: readonly ClassicalSource[];
  readonly sourcesDiffer: boolean;
  readonly release: ReleasePin;
  readonly evidence: readonly Evidence[];
}

export type LeftOutReason =
  | "no"
  | "unknown"
  | "border"
  | "replaced"
  /** Two verses about one planet say opposite things and are void, BPHS 24.146. */
  | "cancelled"
  | "withdrawn"
  | "limit";
export interface LeftOut {
  readonly rule: string;
  readonly version: number;
  readonly reason: LeftOutReason;
  /** The findings that were missing. */
  readonly missing: readonly string[];
}

export interface ChartRow {
  readonly finding: string;
  readonly label: string;
  readonly sign: string;
  /** 1 is Aries. Reports from before the PDF have none, and get no drawing of the chart. */
  readonly signNumber?: number;
  readonly house: number | null;
  readonly isOnBorder: boolean;
}
/** One of the houses that speak of money: facts of the chart, no meaning. */
export interface HouseRow {
  readonly house: number;
  readonly name: string;
  readonly sign: string;
  readonly lord: string;
  readonly standsIn: number;
  readonly isOnBorder: boolean;
}
export interface PeriodRow {
  readonly finding: string;
  readonly level: "main" | "sub";
  readonly planet: string;
  readonly period: string;
  /** Months, never days. */
  readonly from: string;
  readonly to: string;
}
/** Statements below one heading. Without periods the statements name their months themselves. */
export interface PeriodGroup {
  readonly periods: readonly {
    readonly finding: string;
    readonly planet: string;
    readonly period: string;
    readonly range: TextRef;
  }[];
  readonly statements: readonly string[];
}
export interface Practice {
  readonly text: TextRef;
  readonly sources: readonly ClassicalSource[];
}

export const LEANS = ["clear", "slight", "even", "care", "few"] as const;
export type Lean = (typeof LEANS)[number];
export const HEADLINES = [
  "both",
  "earning_over_keeping",
  "earning_only",
  "keeping_over_earning",
  "keeping_only",
  "care",
  "even",
  "open",
] as const;
export type Headline = (typeof HEADLINES)[number];

/** IDs of the statements behind a number. */
export interface Counted {
  readonly helps: readonly string[];
  readonly limits: readonly string[];
  readonly neutral: readonly string[];
}
export interface AreaSummary extends Counted {
  readonly area: SummaryArea;
  readonly lean: Lean;
  readonly name: string;
  readonly says: TextRef;
  /** How many made-up charts lean the same way, when most of them do. */
  readonly common: TextRef | null;
  /** Where the counted points stand. */
  readonly chapters: readonly ReportChapter[];
}
export interface Summary {
  readonly headline: Headline;
  readonly says: TextRef;
  readonly areas: readonly AreaSummary[];
  readonly now:
    (Counted & { readonly period: string | null; readonly says: readonly TextRef[] }) | null;
  readonly combinations: {
    readonly found: readonly string[];
    readonly total: number;
    readonly says: TextRef;
  } | null;
  readonly how: TextRef;
}

export interface Chapter {
  readonly key: ReportChapter;
  readonly title: TextRef;
  readonly state: "shown" | "shortened" | "left_out";
  readonly reason: "nothing_to_say" | "not_checked" | "cancelled" | null;
  readonly notes: readonly TextRef[];
  readonly statements: readonly Statement[];
  /** Only in the chapters about periods. Every statement of them stands in one group. */
  readonly groups: readonly PeriodGroup[];
  /** Below the statements. */
  readonly after: readonly TextRef[];
  readonly practices: readonly Practice[];
  readonly chart: readonly ChartRow[];
  readonly houses: readonly HouseRow[];
  readonly terms: readonly TextRef[];
  readonly periods: readonly PeriodRow[];
  readonly summary: Summary | null;
}

export interface Interpretation {
  readonly schemaVersion: 2;
  readonly interpretationVersion: number;
  readonly summaryVersion: number;
  readonly language: ContentLanguage;
  readonly mode: ReportMode;
  readonly release: ReleasePin;
  readonly title: TextRef;
  readonly opening: TextRef;
  /** Short words for the page: marks, table heads, names of works. */
  readonly labels: {
    readonly key: string;
    readonly version: number;
    readonly checksum: string;
    readonly words: Readonly<Record<string, string>>;
  };
  readonly chapters: readonly Chapter[];
  readonly leftOut: readonly LeftOut[];
}

/** Every text with a version in a report, once for each place it stands in. */
export function textsOf(report: Pick<Interpretation, "title" | "opening" | "chapters">): TextRef[] {
  return [
    report.title,
    report.opening,
    ...report.chapters.flatMap(({ summary, ...chapter }) => [
      chapter.title,
      ...chapter.notes,
      ...chapter.terms,
      ...chapter.after,
      ...chapter.practices.map((practice) => practice.text),
      ...chapter.groups.flatMap((group) => group.periods.map((period) => period.range)),
      ...chapter.statements.flatMap((s) => (s.note ? [s.text, s.note] : [s.text])),
      ...(summary
        ? [
            summary.says,
            ...summary.areas.flatMap((area) =>
              area.common ? [area.says, area.common] : [area.says],
            ),
            ...(summary.now?.says ?? []),
            ...(summary.combinations ? [summary.combinations.says] : []),
            summary.how,
          ]
        : []),
    ]),
  ];
}
