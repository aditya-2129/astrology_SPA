/** A customer's finished report: whose chart it is, the contents and the chapters. */
import { Download } from "lucide-react";
import { REPORT_HEAD_WORDS, subjectLines } from "@arthaveda/core";
import type { CustomerReport } from "@arthaveda/checkout/contract";
import { OrderFrame } from "@/components/checkout/frame";
import { buttonClass } from "@/components/admin/button-class";
import { Notice } from "@/components/admin/ui";
import { REPORT_TEXT, fileSize, type PdfProblem } from "@/lib/report-text";
import { PrintButton } from "./print-button";
import { ReportBody, chapterLink } from "./report-body";

export function ReportPage({
  data: { subject, report, pdf },
  simulated,
  strip,
  back,
  pdfHref,
  problem,
}: {
  data: CustomerReport;
  simulated: boolean;
  strip?: string;
  back: { readonly to: "order" | "account"; readonly href: string };
  /** Our own server decides again at every press who gets the file. */
  pdfHref: string;
  problem: PdfProblem | null;
}) {
  const words = REPORT_TEXT[report.language];
  const head = REPORT_HEAD_WORDS[report.language];
  const trouble = problem && words.pdfProblems[problem];
  const backLink = (
    <a
      href={back.href}
      className="inline-flex min-h-11 items-center self-start font-semibold text-primary underline underline-offset-4 print:hidden"
    >
      {back.to === "order" ? words.backToOrder : words.backToAccount}
    </a>
  );
  return (
    <OrderFrame simulated={simulated} {...(strip ? { strip } : {})}>
      <div lang={report.language} className="report flex min-w-0 flex-col gap-6">
        {backLink}
        <div className="flex flex-col gap-3 wrap-break-word">
          <h1 className="text-2xl font-semibold md:text-[28px]">{report.title}</h1>
          <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[10rem_1fr]">
            {subjectLines(subject, report.language).map(([name, value]) => (
              <div key={name} className="contents">
                <dt className="text-muted-foreground max-sm:mt-1">{name}</dt>
                <dd className="font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          {report.mode === "simulated" ? <Notice title={head.madeUp} /> : null}
          <p>{report.opening}</p>
        </div>
        <div className="flex flex-col gap-3 print:hidden">
          {trouble ? (
            <Notice type="warning" role="alert" title={trouble.title}>
              {trouble.body}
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
              {words.aboutPdf(pdf.pages, fileSize(pdf.sizeBytes))} {words.keepSafe}
            </p>
          ) : null}
        </div>
        <nav aria-label={head.contents} className="print:hidden">
          <h2 className="text-lg font-semibold">{head.contents}</h2>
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
        <ReportBody view={report} />
        {backLink}
      </div>
    </OrderFrame>
  );
}
