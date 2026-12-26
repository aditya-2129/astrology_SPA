/**
 * What goes into the PDF, and what has to be found in it again. Both come from the same view of the
 * saved report that the page uses, so there is one source and one order.
 */
import {
  PDF_WORDS,
  REPORT_HEAD_WORDS,
  chartDrawing,
  reportView,
  subjectLines,
  type PdfTemplateDefinition,
  type ReportSubject,
  type ReportView,
  type SavedReport,
} from "@arthaveda/core";

export interface PdfData {
  /** Year, month and day of the report in India. The same report gets the same PDF. */
  readonly madeOn: readonly [number, number, number];
  readonly isMadeUp: boolean;
  readonly foot: string;
  readonly view: ReportView;
  readonly chart: {
    readonly firstSign: number;
    readonly houses: readonly (readonly string[])[];
  } | null;
  readonly subject: readonly (readonly [string, string])[];
  readonly words: {
    readonly contents: string;
    readonly madeUp: string;
    readonly chartHelp: string;
    readonly chartAlt: string;
  };
  readonly colours: PdfTemplateDefinition["colours"];
  readonly sizes: PdfTemplateDefinition["sizes"];
}

const dayInIndia = (iso: string): PdfData["madeOn"] => {
  const day = new Date(Date.parse(iso) + 330 * 60_000);
  return [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()];
};

export function pdfData(
  report: SavedReport,
  subject: ReportSubject,
  template: PdfTemplateDefinition,
): PdfData {
  const { language } = report;
  const view = reportView(report);
  const words = PDF_WORDS[language];
  const head = REPORT_HEAD_WORDS[language];
  const drawing = template.chart === "none" ? null : chartDrawing(report);
  const isMadeUp = report.mode === "simulated";
  return {
    madeOn: dayInIndia(report.createdAt),
    isMadeUp,
    foot: isMadeUp ? `${view.title} · ${words.testNote}` : view.title,
    view,
    chart: drawing && {
      firstSign: drawing.firstSign,
      houses: drawing.houses.map((house) => house.map((planet) => words.planets[planet])),
    },
    subject: subjectLines(subject, language),
    words: {
      contents: head.contents,
      madeUp: head.madeUp,
      chartHelp: words.chartHelp,
      chartAlt: words.chartAlt,
    },
    colours: template.colours,
    sizes: template.sizes,
  };
}

/** Every piece of text in reading order. The contents page is looked at apart, with its numbers. */
export function piecesOf(data: PdfData): readonly string[] {
  const { view, words } = data;
  const { labels } = view;
  const out: (string | null | undefined)[] = [
    ...[view.title, view.opening, ...data.subject.flat()],
    ...(data.isMadeUp ? [words.madeUp] : []),
    words.contents,
  ];
  for (const chapter of view.chapters) {
    out.push(chapter.title, ...chapter.notes);
    const { summary } = chapter;
    if (summary) {
      out.push(summary.says);
      for (const area of summary.areas) {
        out.push(area.name, area.says, area.common);
        out.push(`${labels.helps} ${area.helps} · ${labels.limits} ${area.limits}`);
        if (area.chapters.length > 0) out.push(labels.readMore);
        out.push(...area.chapters.map(({ title }) => title));
      }
      if (summary.combinations) out.push(summary.combinations.label, summary.combinations.says);
      if (summary.now?.says.length) out.push(summary.now.label, ...summary.now.says);
      out.push(summary.how);
    }
    for (const [at, table] of chapter.tables.entries()) {
      out.push(table.title, ...table.head, ...table.rows.flat());
      if (at === 0 && chapter.key === "chart_overview" && data.chart) out.push(words.chartHelp);
    }
    for (const block of chapter.blocks) {
      const { headings } = block;
      out.push(...headings.map(({ name }) => name));
      out.push(...headings.map((h) => (headings.length > 1 ? `${h.name}: ${h.when}` : h.when)));
      for (const s of block.statements) {
        out.push(s.tag, s.text, s.note);
        if (s.inChart !== null) out.push(`${labels.inChart}: ${s.inChart}`);
        out.push(`${labels.source}: ${s.source}`, s.sourcesDiffer);
      }
    }
    out.push(...chapter.after);
    for (const { text, source } of chapter.practices) {
      out.push(text, `${labels.source}: ${source}`);
    }
    if (chapter.terms) out.push(chapter.terms.title, ...chapter.terms.texts);
  }
  return out.filter((piece): piece is string => Boolean(piece));
}
