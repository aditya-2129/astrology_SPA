import { AppError } from "@arthaveda/core";

/** Codes only. What was in the report never stands in an error. */
export const PDF_PROBLEMS = {
  /** The same report would fail again, so a person looks. */
  pdf_letter_missing: "invalid",
  pdf_text_differs: "invalid",
  pdf_too_large: "invalid",
  pdf_not_made: "invalid",
  pdf_font_changed: "invalid",
  pdf_template_missing: "invalid",
  /** Perhaps only a busy moment, so it is tried again. */
  pdf_too_slow: "unavailable",
  pdf_too_much_memory: "unavailable",
  pdf_stopped: "unavailable",
} as const;
export type PdfProblem = keyof typeof PDF_PROBLEMS;

export const isPdfProblem = (code: unknown): code is PdfProblem =>
  typeof code === "string" && Object.hasOwn(PDF_PROBLEMS, code);

export const pdfError = (problem: PdfProblem) =>
  new AppError(PDF_PROBLEMS[problem], "The PDF could not be made", problem);
