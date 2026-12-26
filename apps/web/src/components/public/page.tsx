/** One public page: the start page, a page about a report, a sample, a category or a text. */
import { Download } from "lucide-react";
import {
  PDF_WORDS,
  REPORT_HEAD_WORDS,
  addressOf,
  samplePath,
  subjectLines,
  type PublicView,
} from "@arthaveda/core";
import { ReportBody } from "@/components/report/report-body";
import { buttonClass } from "@/components/ui/button-class";
import { Facts, PriceLine } from "@/components/ui/content";
import { HouseChart } from "@/components/ui/house-chart";
import { Notice } from "@/components/ui/notice";
import { fill } from "@/lib/fill";
import { fileSize } from "@/lib/report-text";
import { sampleReport } from "@/samples";
import type { Texts } from "@/text/en";
import { Cards, Links, Picture, Sections, Title, type PageView } from "./sections";
import { wide } from "./frame";

type Offer = NonNullable<PageView["offer"]>;

/** Price, order and sample. Without a price or with closed orders there is no order button. */
function OfferPart({ offer, texts: t }: { offer: Offer; texts: Texts }) {
  const { priceMinor, orderHref, sampleHref } = offer;
  return (
    <div className="flex flex-col gap-3">
      <PriceLine paise={priceMinor} words={t.product} />
      {orderHref ? null : <p>{t.site.notOpen}</p>}
      <div className="flex flex-wrap gap-3">
        {orderHref ? (
          <a href={orderHref} rel="nofollow" className={buttonClass("main")}>
            {t.site.order}
          </a>
        ) : null}
        <a href={sampleHref} className={buttonClass(orderHref ? "secondary" : "main")}>
          {t.site.readSample}
        </a>
      </div>
      {orderHref ? <p className="text-muted-foreground">{t.order.noAccount}</p> : null}
    </div>
  );
}

function StartPage({ view, texts, start }: { view: PageView; texts: Texts; start: string }) {
  const { heading, lead, links, sections } = view.page;
  return (
    <>
      <div
        className={
          start === "white" ? "border-b border-border" : "on-main bg-background text-foreground"
        }
      >
        <div className={`${wide} grid gap-8 py-9 lg:grid-cols-[1.1fr_1fr] lg:gap-16 lg:py-14`}>
          <div className="flex min-w-0 flex-col justify-center gap-5">
            <h1 className="type-title wrap-anywhere">{heading}</h1>
            {lead ? <p className="type-lead">{lead}</p> : null}
            <div className="flex flex-wrap gap-3">
              {links.map(({ label, to }, at) => (
                <a
                  key={to}
                  href={addressOf(to, view.language)}
                  className={buttonClass(at === 0 ? "main" : "secondary")}
                >
                  {label}
                </a>
              ))}
            </div>
          </div>
          <div className="lg:w-full lg:max-w-md lg:justify-self-end">
            <HouseChart texts={texts.houses} />
          </div>
        </div>
      </div>
      <Sections sections={sections} view={view} texts={texts} />
    </>
  );
}

function ReportPage({ view, texts, offer }: { view: PageView; texts: Texts; offer: Offer }) {
  const { heading, lead, report, sections } = view.page;
  const { cover, coverText, coverNote, facts } = report!;
  const disclaimer = sections.find((section) => section.type === "disclaimer")!;
  return (
    <>
      <div className={`${wide} grid gap-8 py-8 lg:grid-cols-[1.15fr_1fr] lg:gap-16 lg:py-12`}>
        <div className="flex min-w-0 flex-col gap-5">
          <h1 className="type-title wrap-anywhere">{heading}</h1>
          {lead ? <p className="type-lead">{lead}</p> : null}
          <ul className="text-muted-foreground">
            {facts.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
          <OfferPart offer={offer} texts={texts} />
          {/* Beside the offer and as large as the other text. Its place is not a choice. */}
          <section
            aria-label={disclaimer.heading}
            className="flex flex-col gap-2 border-l-4 border-primary bg-surface p-4"
          >
            {disclaimer.paragraphs.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </section>
        </div>
        <figure className="flex w-full max-w-sm min-w-0 flex-col gap-3 lg:max-w-none">
          <Picture picture={cover} text={coverText} language={view.language} first />
          <figcaption className="type-small text-muted-foreground">{coverNote}</figcaption>
        </figure>
      </div>
      <Sections
        sections={sections.filter((section) => section !== disclaimer)}
        view={view}
        texts={texts}
      />
      <div className="border-t border-border">
        <section className={`${wide} flex flex-col gap-4 py-10`}>
          <Title>{offer.name}</Title>
          <OfferPart offer={offer} texts={texts} />
        </section>
      </div>
    </>
  );
}

function SamplePage({
  view,
  texts: t,
}: {
  view: Extract<PublicView, { kind: "sample" }>;
  texts: Texts;
}) {
  const { language, sample, name, href, offer } = view;
  const { subject, report, chart, pdf } = sampleReport(sample, language);
  return (
    <div className={`${wide} py-8`}>
      <div className="report flex max-w-2xl min-w-0 flex-col gap-7">
        <div className="flex flex-col gap-3 wrap-break-word">
          <h1 className="type-title">{fill(t.site.sampleTitle, { name })}</h1>
          <Notice title={REPORT_HEAD_WORDS[language].madeUp} />
          <Facts rows={subjectLines(subject, language)} />
          <p>{report.opening}</p>
        </div>
        <div className="flex flex-col gap-2">
          <a
            href={`${samplePath(sample, "report", language)}.pdf`}
            className={`${buttonClass("main")} self-start`}
          >
            <Download size={18} aria-hidden />
            {t.site.samplePdf}
          </a>
          <p className="text-muted-foreground">
            {fill(t.report.aboutPdf, { pages: pdf.pages, size: fileSize(pdf.sizeBytes) })}
          </p>
        </div>
        <ReportBody
          view={report}
          chart={chart ? { drawing: chart, words: PDF_WORDS[language] } : null}
        />
        <section className="flex flex-col gap-4 border-t border-border pt-8 print:hidden">
          <Title>{name}</Title>
          <PriceLine paise={offer.priceMinor} words={t.product} />
          <a href={href} className={`${buttonClass("main")} self-start`}>
            {t.site.aboutReport}
          </a>
        </section>
      </div>
    </div>
  );
}

export function PublicPage({
  view,
  texts,
  start,
}: {
  view: PublicView;
  texts: Texts;
  /** The look of the top of the start page. */
  start: string;
}) {
  if (view.kind === "sample") return <SamplePage view={view} texts={texts} />;
  if (view.kind === "topic") {
    return (
      <div className={`${wide} flex flex-col gap-6 py-8`}>
        <h1 className="type-title wrap-anywhere">{view.name}</h1>
        <div className="grid gap-6 md:grid-cols-2">
          <Cards cards={view.cards} texts={texts} level="h2" />
        </div>
      </div>
    );
  }
  if (view.target === "page:home") return <StartPage view={view} texts={texts} start={start} />;
  if (view.offer) return <ReportPage view={view} texts={texts} offer={view.offer} />;
  const { heading, lead, links, sections } = view.page;
  return (
    <div className="pb-6">
      <div className={`${wide} pt-8`}>
        <div className="flex max-w-2xl flex-col gap-3">
          <h1 className="type-title wrap-anywhere">{heading}</h1>
          {lead ? <p className="type-lead">{lead}</p> : null}
          <Links links={links} view={view} />
        </div>
      </div>
      <Sections sections={sections} view={view} texts={texts} />
    </div>
  );
}
