/** Small helpers around a finished report. */

/** "0.3 MB", never "0.0 MB". */
export const fileSize = (bytes: number) => `${Math.max(bytes / 1_000_000, 0.1).toFixed(1)} MB`;

/** Why a download did not work, from the address of the page. */
export type PdfProblem = "later" | "busy";
export const pdfProblem = (value: unknown): PdfProblem | null =>
  value === "later" || value === "busy" ? value : null;
