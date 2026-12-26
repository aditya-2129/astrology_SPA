/**
 * One saved report as a PDF: made, read again and compared. Nothing is returned that says anything
 * else than the report. See docs/phase-12/implementation-plan.md section 7.
 */
import { join } from "node:path";
import type {
  PdfRenderer,
  PdfTemplateDefinition,
  ReportSubject,
  SavedReport,
} from "@arthaveda/core";
import { findDifference } from "./compare.ts";
import { pdfData, type PdfData } from "./data.ts";
import { pdfError } from "./errors.ts";
import { PDF_LIMITS, type PdfLimits } from "./limits.ts";
import { runProgram } from "./run-program.ts";

/** A renderer is a template file and the code around it. A new one needs a new name. */
export const RENDERERS: Readonly<Record<PdfRenderer, { file: string; sha256: string }>> = {
  "typst-report-1": {
    file: "typst-report-1.typ",
    sha256: "77eff3a8352d193004d8fe89a295edf6915a538fd734b2991dfd78fdb1c45b08",
  },
};

export interface PdfPlace {
  /** The folder with the template and its fonts. */
  readonly assets: string;
  /** The program that makes and reads a PDF. */
  readonly program: string;
}
export const SOURCE_PLACE: PdfPlace = {
  assets: join(import.meta.dirname, "../assets"),
  program: join(import.meta.dirname, "program.ts"),
};

export interface MadePdf {
  readonly bytes: Buffer;
  readonly pages: number;
  readonly renderMs: number;
  readonly readMs: number;
}
export interface PdfMaker {
  make(
    report: SavedReport,
    subject: ReportSubject,
    template: PdfTemplateDefinition,
  ): Promise<MadePdf>;
}

export async function renderPdf(
  data: PdfData,
  template: PdfTemplateDefinition,
  place: PdfPlace = SOURCE_PLACE,
  limits: PdfLimits = PDF_LIMITS,
): Promise<Buffer> {
  const text = JSON.stringify(data);
  if (Buffer.byteLength(text) > limits.dataBytes) throw pdfError("pdf_too_large");
  const renderer = RENDERERS[template.renderer];
  const { content } = await runProgram(
    place.program,
    {
      kind: "render",
      template: join(place.assets, renderer.file),
      templateSha256: renderer.sha256,
      fonts: template.fonts.map(({ file, sha256 }) => ({
        file,
        sha256,
        path: join(place.assets, "fonts", file),
      })),
      data: text,
    },
    { timeMs: limits.renderMs, memoryBytes: limits.memoryBytes, answerBytes: limits.bytes },
  );
  if (content.subarray(0, 5).toString("latin1") !== "%PDF-") throw pdfError("pdf_not_made");
  return content;
}

/** The words of each page, as Chrome's reader finds them. */
export async function readPdf(
  bytes: Buffer,
  place: PdfPlace = SOURCE_PLACE,
  limits: PdfLimits = PDF_LIMITS,
): Promise<readonly string[]> {
  const { content } = await runProgram(
    place.program,
    { kind: "read", pdf: bytes.toString("base64") },
    { timeMs: limits.readMs, memoryBytes: limits.memoryBytes, answerBytes: 4 * limits.dataBytes },
  );
  return JSON.parse(content.toString("utf8")) as string[];
}

export function createPdfMaker(
  place: PdfPlace = SOURCE_PLACE,
  limits: PdfLimits = PDF_LIMITS,
): PdfMaker {
  return {
    async make(report, subject, template) {
      if (!template.languages.includes(report.language)) throw pdfError("pdf_template_missing");
      const data = pdfData(report, subject, template);
      const start = performance.now();
      const bytes = await renderPdf(data, template, place, limits);
      const made = performance.now();
      const pages = await readPdf(bytes, place, limits);
      if (pages.length > limits.pages) throw pdfError("pdf_too_large");
      if (findDifference(data, pages)) throw pdfError("pdf_text_differs");
      return {
        bytes,
        pages: pages.length,
        renderMs: Math.round(made - start),
        readMs: Math.round(performance.now() - made),
      };
    },
  };
}
