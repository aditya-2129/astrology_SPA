/**
 * The sample that every visitor may read: the page, the PDF and the pictures of its pages.
 *
 *   node scripts/make-samples.ts
 *
 * It is made from an invented birth and simulated answers, never from an order, and cannot reach
 * Appwrite. The files belong into the repository. tests/integration/samples.test.ts makes them
 * again and compares, and says so when the texts of the report have changed since.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  CONTENT_LANGUAGES,
  PICTURES,
  PICTURE_KEYS,
  chartDrawing,
  reportView,
  sampleTextsOf,
  samplePath,
  type ContentLanguage,
} from "@arthaveda/core";
import { createPdfMaker } from "@arthaveda/pdf";
import { savedReports, subjectOf, template } from "./made-up-pdf.ts";
import { births, content } from "./made-up-report.ts";

/** 21 December 1995, 22:45. Nobody's. */
const BIRTH = births.find(({ id }) => id === "R12")!;
export const SAMPLE = "dhan_yog";
export const PAGES_FOLDER = resolve(import.meta.dirname, "../apps/web/src/samples");
export const PUBLIC_FOLDER = resolve(import.meta.dirname, "../apps/web/public");

export const textsOfSample = () => sampleTextsOf(content);

export async function makeSample(language: ContentLanguage) {
  const report = (await savedReports(BIRTH)).find((r) => r.language === language)!;
  const subject = subjectOf(BIRTH, language);
  const pdf = await createPdfMaker().make(report, subject, template);
  return {
    pdf,
    page: {
      subject,
      report: reportView(report),
      chart: chartDrawing(report),
      pdf: { pages: pdf.pages, sizeBytes: pdf.bytes.length },
    },
  };
}

if (process.argv[1] === import.meta.filename) {
  // Tools of the PDF check and of the website. Only this command needs them here.
  const { PDFiumLibrary } = await import("@hyzyla/pdfium");
  const { default: sharp } = await import("sharp");
  const library = await PDFiumLibrary.init();
  mkdirSync(PAGES_FOLDER, { recursive: true });
  for (const language of CONTENT_LANGUAGES) {
    const { page, pdf } = await makeSample(language);
    const file = join(PUBLIC_FOLDER, `${samplePath(SAMPLE, "report", language)}.pdf`);
    mkdirSync(resolve(file, ".."), { recursive: true });
    writeFileSync(file, pdf.bytes);
    writeFileSync(
      join(PAGES_FOLDER, `dhan-yog.${language}.json`),
      `${JSON.stringify(page, null, 1)}\n`,
    );
    const document = await library.loadDocument(pdf.bytes);
    for (const key of PICTURE_KEYS) {
      const { file: name, page: number } = PICTURES[key];
      const { data, width, height } = await document
        .getPage(number - 1)
        .render({ scale: 1.5, render: "bitmap" });
      const picture = await sharp(Buffer.from(data), { raw: { width, height, channels: 4 } })
        .webp({ quality: 78 })
        .toBuffer();
      writeFileSync(join(PUBLIC_FOLDER, `${samplePath(SAMPLE, name, language)}.webp`), picture);
      console.log(`${name}.${language}: ${width}x${height}, ${picture.length} bytes`);
    }
    document.destroy();
    console.log(`${language}: ${pdf.pages} pages, ${pdf.bytes.length} bytes`);
  }
  library.destroy();
  console.log(`SAMPLE_TEXTS.${SAMPLE} = "${textsOfSample()}"`);
}
