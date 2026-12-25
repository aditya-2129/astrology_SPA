/** A customer's finished report: whose chart it is, the contents and the chapters. */
import type { CustomerReport } from "@arthaveda/checkout/contract";
import { OrderFrame } from "@/components/checkout/frame";
import { Notice } from "@/components/admin/ui";
import { REPORT_TEXT, birthDate } from "@/lib/report-text";
import { PrintButton } from "./print-button";
import { ReportBody, chapterLink } from "./report-body";

export function ReportPage({
  data: { subject, report },
  simulated,
  strip,
  back,
}: {
  data: CustomerReport;
  simulated: boolean;
  strip?: string;
  back: { readonly to: "order" | "account"; readonly href: string };
}) {
  const words = REPORT_TEXT[report.language];
  const time =
    subject.birthTime === null
      ? words.timeUnknown
      : subject.marginMinutes === null
        ? subject.birthTime
        : words.within(subject.birthTime, subject.marginMinutes);
  const facts = [
    [words.name, subject.name],
    [words.birthDate, birthDate(subject.birthDate, report.language)],
    [words.birthTime, time],
    ...(subject.place ? [[words.birthPlace, subject.place] as const] : []),
  ] as const;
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
            {facts.map(([name, value]) => (
              <div key={name} className="contents">
                <dt className="text-muted-foreground max-sm:mt-1">{name}</dt>
                <dd className="font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          {report.mode === "simulated" ? <Notice title={words.madeUp} /> : null}
          <p>{report.opening}</p>
        </div>
        <div className="print:hidden">
          <PrintButton>{words.print}</PrintButton>
        </div>
        <nav aria-label={words.contents} className="print:hidden">
          <h2 className="text-lg font-semibold">{words.contents}</h2>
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
