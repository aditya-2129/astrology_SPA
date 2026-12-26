/** A customer's finished report: whose chart it is, the contents and the chapters. */
import { Download } from "lucide-react";
import { PDF_WORDS, REPORT_HEAD_WORDS, subjectLines } from "@arthaveda/core";
import type { CustomerReport } from "@arthaveda/checkout/contract";
import { Frame, type Strip } from "@/components/site/frame";
import { buttonClass } from "@/components/ui/button-class";
import { Facts } from "@/components/ui/content";
import { Notice } from "@/components/ui/notice";
import { fill } from "@/lib/fill";
import { fileSize, type PdfProblem } from "@/lib/report-text";
import { TEXTS } from "@/text";
import { PrintButton } from "./print-button";
import { ReportBody, chapterLink } from "./report-body";

export function ReportPage({
  data: { subject, report, pdf, chart },
  strip,
  back,
  pdfHref,
  problem,
}: {
  data: CustomerReport;
  strip: Strip;
  back: { readonly to: "order" | "account"; readonly href: string };
  /** Our own server decides again at every press who gets the file. */
  pdfHref: string;
  problem: PdfProblem | null;
}) {
  // Around the report too: its own language, whatever the rest of the page speaks.
  const words = TEXTS[report.language].report;
  const head = REPORT_HEAD_WORDS[report.language];

  const backLink = (
    <a
      href={back.href}
      className="inline-flex min-h-11 items-center self-start font-semibold text-primary underline underline-offset-4 print:hidden"
    >
      {back.to === "order" ? words.backToOrder : words.backToAccount}
    </a>
  );
  return (
    <Frame strip={strip}>
      <div lang={report.language} className="report flex min-w-0 flex-col gap-7">
        {backLink}
        <div className="flex flex-col gap-3 wrap-break-word">
          <h1 className="type-title">{report.title}</h1>
          <Facts rows={subjectLines(subject, report.language)} />
          {report.mode === "simulated" ? <Notice title={head.madeUp} /> : null}
          <p>{report.opening}</p>
        </div>
        <div className="flex flex-col gap-3 print:hidden">
          {problem ? (
            <Notice type="warning" role="alert" title={words[`${problem}Title`]}>
              {words[`${problem}Body`]}
            </Notice>
          ) : null}
          <div className="flex flex-wrap gap-3">
            {pdf ? (
              <a href={pdfHref} aria-describedby="about-pdf" className={buttonClass("main")}>
                <Download size={18} aria-hidden />
                {words.download}
              </a>
            ) : null}
            <PrintButton>{words.print}</PrintButton>
          </div>
          {pdf ? (
            <p id="about-pdf" className="text-muted-foreground">
              {fill(words.aboutPdf, { pages: pdf.pages, size: fileSize(pdf.sizeBytes) })}{" "}
              {words.keepSafe}
            </p>
          ) : null}
        </div>
        <nav aria-label={head.contents} className="print:hidden">
          <h2 className="type-section">{head.contents}</h2>
          <ol className="mt-1 border-t border-border">
            {report.chapters.map((chapter) => (
              <li key={chapter.key} className="border-b border-border">
                <a
                  href={chapterLink(chapter.key)}
                  className="flex min-h-11 items-center py-1 text-primary underline underline-offset-4"
                >
                  {chapter.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <ReportBody
          view={report}
          chart={chart ? { drawing: chart, words: PDF_WORDS[report.language] } : null}
        />
        {backLink}
      </div>
    </Frame>
  );
}
