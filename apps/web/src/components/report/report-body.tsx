/**
 * One saved report as words, in reading order. No hooks, so a server page and a client screen can
 * both show it. Plain text only. See docs/phase-11/implementation-plan.md section 12.
 */
import type { ChartDrawing, PdfWords, ReportView } from "@arthaveda/core";
import { BirthChart } from "@/components/ui/chart";
import type { ReactNode } from "react";
import { clsx } from "clsx";

type Chapter = ReportView["chapters"][number];
type Labels = ReportView["labels"];
type Statement = Chapter["blocks"][number]["statements"][number];

/** The tag has words, so the colour is only an extra. */
const TONES: Record<Statement["tone"], string> = {
  helps: "bg-success-soft text-success",
  limits: "bg-warning-soft text-warning",
  neutral: "bg-neutral-soft text-neutral",
};

const chapterId = (key: string) => `chapter-${key}`;
export const chapterLink = (key: string) => `#${chapterId(key)}`;

const linkClass =
  "inline-flex min-h-11 items-center text-primary underline underline-offset-4 print:min-h-0";

type ChartWords = Pick<PdfWords, "planets" | "chartAlt" | "chartHelp">;

export function ReportBody({
  view,
  chart,
}: {
  view: ReportView;
  /** Drawn above the table that says the same in words. The words come along, because the admin
   * area uses this file in the browser, where the core package must not go. */
  chart?: { readonly drawing: ChartDrawing; readonly words: ChartWords } | null;
}) {
  return (
    <div lang={view.language} className="report flex min-w-0 flex-col gap-10">
      {view.chapters.map((chapter) => (
        <ChapterPart key={chapter.key} chapter={chapter} labels={view.labels}>
          {chart && chapter.key === "chart_overview" ? <ChartPart {...chart} /> : null}
        </ChapterPart>
      ))}
    </div>
  );
}

function ChartPart({ drawing, words }: { drawing: ChartDrawing; words: ChartWords }) {
  const { planets, chartAlt, chartHelp } = words;
  return (
    <figure className="flex flex-col gap-3 break-inside-avoid">
      <BirthChart chart={drawing} planets={planets} label={chartAlt} />
      <figcaption className="type-small text-muted-foreground">{chartHelp}</figcaption>
    </figure>
  );
}

function ChapterPart({
  chapter,
  labels,
  children,
}: {
  chapter: Chapter;
  labels: Labels;
  children?: ReactNode;
}) {
  const id = chapterId(chapter.key);
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="flex min-w-0 scroll-mt-4 flex-col gap-3 wrap-break-word"
    >
      <h2 id={`${id}-title`} className="type-chapter font-semibold text-primary break-after-avoid">
        {chapter.title}
      </h2>
      {chapter.notes.map((note, at) => (
        <p key={at} className="text-muted-foreground">
          {note}
        </p>
      ))}
      {chapter.summary ? <Summary summary={chapter.summary} labels={labels} /> : null}
      {children}
      {chapter.tables.map((table, at) => (
        <Table key={at} table={table} fallback={chapter.title} />
      ))}
      {chapter.blocks.map((block, at) => (
        <div key={at} className="flex min-w-0 flex-col">
          {block.headings.length > 0 ? (
            <h3 className="mb-1 flex flex-col gap-1 font-semibold break-after-avoid">
              {block.headings.map((heading, i) => (
                <span key={i}>
                  {heading.name}
                  <span className="block type-small font-normal text-muted-foreground">
                    {heading.when}
                  </span>
                </span>
              ))}
            </h3>
          ) : null}
          {block.statements.map((statement) => (
            <StatementPart key={statement.id} statement={statement} labels={labels} />
          ))}
        </div>
      ))}
      {chapter.after.map((text, at) => (
        <p key={at}>{text}</p>
      ))}
      {chapter.practices.length > 0 ? (
        <ul className="flex list-disc flex-col gap-3 pl-5">
          {chapter.practices.map((practice, at) => (
            <li key={at}>
              <p>{practice.text}</p>
              <p className="type-small text-muted-foreground">
                {labels.source}: {practice.source}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
      {chapter.terms ? (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3">
          <h3 className="font-semibold">{chapter.terms.title}</h3>
          {chapter.terms.texts.map((text, at) => (
            <p key={at}>{text}</p>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function Summary({
  summary,
  labels,
}: {
  summary: NonNullable<Chapter["summary"]>;
  labels: Labels;
}) {
  return (
    <>
      <p className="text-lg font-semibold">{summary.says}</p>
      {summary.areas.length > 0 ? (
        <dl className="border-t border-border">
          {summary.areas.map((area) => (
            <div
              key={area.name}
              className="grid gap-x-4 gap-y-1 border-b border-border py-3 sm:grid-cols-[10rem_1fr]"
            >
              <dt className="font-semibold">{area.name}</dt>
              <dd className="min-w-0">
                <p className="font-semibold">{area.says}</p>
                {area.common ? <p>{area.common}</p> : null}
                <p className="type-small text-muted-foreground">
                  {labels.helps} {area.helps} · {labels.limits} {area.limits}
                </p>
                {area.chapters.length > 0 ? (
                  <p className="flex flex-wrap items-center gap-x-3 type-small">
                    <span className="text-muted-foreground">{labels.readMore}:</span>
                    {area.chapters.map((chapter) => (
                      <a key={chapter.key} href={chapterLink(chapter.key)} className={linkClass}>
                        {chapter.title}
                      </a>
                    ))}
                  </p>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {summary.combinations ? (
        <p>
          <strong>{summary.combinations.label}:</strong> {summary.combinations.says}
        </p>
      ) : null}
      {summary.now && summary.now.says.length > 0 ? (
        <div>
          <p className="font-semibold">{summary.now.label}</p>
          {summary.now.says.map((text, at) => (
            <p key={at}>{text}</p>
          ))}
        </div>
      ) : null}
      {summary.how ? <p className="type-small text-muted-foreground">{summary.how}</p> : null}
    </>
  );
}

function Table({ table, fallback }: { table: Chapter["tables"][number]; fallback: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {table.title ? <h3 className="font-semibold break-after-avoid">{table.title}</h3> : null}
      {/* Scrolls inside its own box, so it can be reached by keyboard. */}
      <div
        role="region"
        aria-label={table.title ?? `${fallback}: ${table.head.join(", ")}`}
        tabIndex={0}
        className="max-w-full overflow-x-auto print:overflow-visible"
      >
        <table className="w-full border-collapse text-left type-body max-sm:type-small">
          <thead>
            <tr>
              {table.head.map((head, at) => (
                <th
                  key={at}
                  scope="col"
                  className="border-b border-border py-2 pr-1.5 align-top last:pr-0 sm:pr-3 font-semibold text-muted-foreground"
                >
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, at) => (
              <tr key={at} className="break-inside-avoid">
                {row.map((cell, i) => (
                  <td
                    key={i}
                    className="border-b border-border py-2 pr-1.5 align-top last:pr-0 sm:pr-3"
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StatementPart({ statement, labels }: { statement: Statement; labels: Labels }) {
  const { origin } = statement;
  return (
    <div className="flex flex-col items-start gap-1 border-t border-border py-3 break-inside-avoid">
      <p>
        <span
          className={clsx(
            "inline-block rounded px-2 type-small font-semibold",
            TONES[statement.tone],
          )}
        >
          {statement.tag}
        </span>
      </p>
      <p>{statement.text}</p>
      {statement.note ? <p className="text-muted-foreground">{statement.note}</p> : null}
      <p className="type-small text-muted-foreground">
        {statement.inChart ? `${labels.inChart}: ${statement.inChart} · ` : null}
        {labels.source}: {statement.source}
        {statement.sourcesDiffer ? ` · ${statement.sourcesDiffer}` : null}
      </p>
      {origin ? (
        // Only the owner gets this, and those words are English.
        <details lang="en" className="w-full type-small">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
            Behind this statement
          </summary>
          <dl className="flex flex-col gap-2 wrap-anywhere">
            <div>
              <dt className="text-muted-foreground">Rule</dt>
              <dd>
                {origin.rule}, version {origin.version}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Near a border</dt>
              <dd>
                {origin.isOnBorder ? "Yes. A small difference in time could change it." : "No"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Found in the chart</dt>
              <dd>
                <ul>
                  {origin.findings.map((finding) => (
                    <li key={finding}>{finding}</li>
                  ))}
                </ul>
              </dd>
            </div>
          </dl>
        </details>
      ) : null}
    </div>
  );
}
