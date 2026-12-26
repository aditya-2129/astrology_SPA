/**
 * A saved report as a page needs it: only words, in reading order. Rules, checksums, costs, raw
 * values and what was left out stay behind. It decides nothing and adds no sentence of its own.
 */
import type { ContentLanguage } from "../content/blocked.ts";
import type { ReportChapter } from "../content/rules.ts";
import { statementsOf, type SavedReport } from "./saved.ts";
import type { Chapter, ReportMode, Statement, TextRef } from "./shape.ts";
import { CHART_PLANETS, type ChartPlanet } from "./words.ts";

/** Only for the owner: where a statement comes from. */
export interface StatementOrigin {
  readonly rule: string;
  readonly version: number;
  readonly isOnBorder: boolean;
  readonly findings: readonly string[];
}
export interface StatementView {
  /** Its place in the report. The name of the rule stays behind. */
  readonly id: string;
  readonly tone: Statement["stance"];
  readonly tag: string;
  readonly text: string;
  readonly note: string | null;
  /** Facts of the chart it rests on. Null: they stand in the heading above. */
  readonly inChart: string | null;
  readonly source: string;
  readonly sourcesDiffer: string | null;
  readonly origin: StatementOrigin | null;
}
export interface TableView {
  readonly title: string | null;
  readonly head: readonly string[];
  readonly rows: readonly (readonly string[])[];
}
export interface BlockView {
  /** The periods the statements below are about. */
  readonly headings: readonly { readonly name: string; readonly when: string }[];
  readonly statements: readonly StatementView[];
}
export interface SummaryView {
  readonly says: string;
  readonly areas: readonly {
    readonly name: string;
    readonly says: string;
    readonly common: string | null;
    readonly helps: number;
    readonly limits: number;
    readonly chapters: readonly { readonly key: ReportChapter; readonly title: string }[];
  }[];
  readonly now: { readonly label: string; readonly says: readonly string[] } | null;
  readonly combinations: { readonly label: string; readonly says: string } | null;
  readonly how: string;
}
export interface ChapterView {
  readonly key: ReportChapter;
  readonly title: string;
  readonly summary: SummaryView | null;
  readonly notes: readonly string[];
  readonly tables: readonly TableView[];
  readonly blocks: readonly BlockView[];
  readonly after: readonly string[];
  readonly practices: readonly { readonly text: string; readonly source: string }[];
  readonly terms: { readonly title: string; readonly texts: readonly string[] } | null;
}
export interface ReportView {
  readonly language: ContentLanguage;
  readonly mode: ReportMode;
  readonly revision: number;
  readonly title: string;
  readonly opening: string;
  readonly labels: {
    readonly inChart: string;
    readonly source: string;
    readonly readMore: string;
    readonly helps: string;
    readonly limits: string;
  };
  readonly chapters: readonly ChapterView[];
}

/** What a drawing of the chart needs: the first sign, and who stands in which house. */
export interface ChartDrawing {
  readonly firstSign: number;
  readonly houses: readonly (readonly ChartPlanet[])[];
}
/** Null: a report without the numbers of the signs, or with a place missing. The table is enough. */
export function chartDrawing(report: Pick<SavedReport, "chapters">): ChartDrawing | null {
  const rows = report.chapters.flatMap((chapter) =>
    chapter.state === "left_out" ? [] : chapter.chart,
  );
  const firstSign = rows.find((row) => row.finding === "d1.ascendant")?.signNumber;
  if (!Number.isInteger(firstSign) || firstSign! < 1 || firstSign! > 12) return null;
  const houses: ChartPlanet[][] = Array.from({ length: 12 }, () => []);
  for (const planet of CHART_PLANETS) {
    const row = rows.find(({ finding }) => finding === `d1.planet.${planet}`);
    const isDrawable = row !== undefined && row.house !== null && row.house >= 1 && row.house <= 12;
    // The sign in the table and the number in the drawing must be the same.
    if (!isDrawable || ((firstSign! + row.house! - 2) % 12) + 1 !== row.signNumber) return null;
    houses[row.house! - 1]!.push(planet);
  }
  return { firstSign: firstSign!, houses };
}

const words = (refs: readonly TextRef[]) => refs.map((ref) => ref.text);
const unique = <T>(list: readonly T[]) => [...new Set(list)];

export function reportView(
  report: Pick<SavedReport, "language" | "mode" | "title" | "opening" | "labels" | "chapters"> & {
    readonly revision: number;
  },
  options: { readonly withOrigin?: boolean } = {},
): ReportView {
  const label = (key: string) => report.labels.words[key] ?? "";
  const titles = new Map(report.chapters.map((chapter) => [chapter.key, chapter.title.text]));
  const sourceOf = (sources: Statement["sources"]) =>
    sources.map(({ work, verses }) => `${label(`work.${work}`)} ${verses.join(", ")}`).join("; ");

  const places = new Map(statementsOf(report).map(({ id }, at) => [id, `s${at + 1}`]));
  const statementView = (statement: Statement): StatementView => {
    const { stance, text, note, sources, sourcesDiffer, evidence, rule } = statement;
    const facts = unique(evidence.flatMap(({ fact }) => (fact === null ? [] : [fact])));
    return {
      id: places.get(statement.id)!,
      tone: stance,
      tag: label(`tag.${stance}`),
      text: text.text,
      note: note?.text ?? null,
      inChart: facts.length > 0 ? facts.join("; ") : null,
      source: sourceOf(sources),
      sourcesDiffer: sourcesDiffer ? label("label.sources_differ") : null,
      origin: options.withOrigin
        ? {
            rule: rule.key,
            version: rule.version,
            isOnBorder: statement.certainty === "border",
            findings: unique(evidence.map(({ finding }) => finding)),
          }
        : null,
    };
  };

  const tablesOf = ({ chart, houses, periods }: Chapter): TableView[] => {
    const tables: TableView[] = [];
    const add = (title: string | null, head: string[], rows: string[][]) => {
      if (rows.length > 0) tables.push({ title, head: head.map(label), rows });
    };
    add(
      null,
      ["label.planet", "label.sign", "label.house"],
      chart.map((row) => [row.label, row.sign, row.house === null ? "" : String(row.house)]),
    );
    add(
      label("label.money_houses"),
      ["label.house", "label.stands_for", "label.sign", "label.lord", "label.lord_in"],
      houses.map((r) => [String(r.house), r.name, r.sign, r.lord, String(r.standsIn)]),
    );
    add(
      null,
      ["label.period", "label.from", "label.to"],
      periods.map((row) => [`${row.planet} (${row.period})`, row.from, row.to]),
    );
    return tables;
  };

  const blocksOf = (chapter: Chapter): BlockView[] => {
    const views = new Map(chapter.statements.map((s) => [s.id, statementView(s)]));
    const blocks = chapter.groups.map((group) => ({
      headings: group.periods.map(({ planet, period, range }) => ({
        name: `${planet} (${period})`,
        when: range.text,
      })),
      statements: group.statements.flatMap((id) => views.get(id) ?? []),
    }));
    // Whatever stands in no group is shown too. Nothing may get lost on the way to the page.
    const grouped = new Set(chapter.groups.flatMap((group) => group.statements));
    const rest = [...views].filter(([id]) => !grouped.has(id)).map(([, view]) => view);
    return rest.length > 0 ? [...blocks, { headings: [], statements: rest }] : blocks;
  };

  const summaryOf = ({ summary }: Chapter): SummaryView | null =>
    summary && {
      says: summary.says.text,
      areas: summary.areas.map((area) => ({
        name: area.name,
        says: area.says.text,
        common: area.common?.text ?? null,
        helps: area.helps.length,
        limits: area.limits.length,
        chapters: area.chapters.map((key) => ({ key, title: titles.get(key) ?? "" })),
      })),
      now: summary.now && { label: label("label.now"), says: words(summary.now.says) },
      combinations: summary.combinations && {
        label: label("label.combinations"),
        says: summary.combinations.says.text,
      },
      how: summary.how.text,
    };

  return {
    language: report.language,
    mode: report.mode,
    revision: report.revision,
    title: report.title.text,
    opening: report.opening.text,
    labels: {
      inChart: label("label.in_chart"),
      source: label("label.source"),
      readMore: label("label.read_more"),
      helps: label("tag.helps"),
      limits: label("tag.limits"),
    },
    // The report itself says at its end which chapters it left out.
    chapters: report.chapters
      .filter(({ state }) => state !== "left_out")
      .map((chapter) => ({
        key: chapter.key,
        title: chapter.title.text,
        summary: summaryOf(chapter),
        notes: words(chapter.notes),
        tables: tablesOf(chapter),
        blocks: blocksOf(chapter),
        after: words(chapter.after),
        practices: chapter.practices.map(({ text, sources }) => ({
          text: text.text,
          source: sourceOf(sources),
        })),
        terms:
          chapter.terms.length > 0
            ? { title: label("label.terms"), texts: words(chapter.terms) }
            : null,
      })),
  };
}
