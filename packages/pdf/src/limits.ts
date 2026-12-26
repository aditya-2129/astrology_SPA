/** See docs/phase-12/implementation-plan.md section 12 for how each was measured. */
export const PDF_LIMITS = Object.freeze({
  bytes: 3 * 1024 * 1024,
  pages: 40,
  /** Of the data that goes into the renderer. */
  dataBytes: 1024 * 1024,
  renderMs: 60_000,
  readMs: 60_000,
  /** For each of the two programs, and where the system tells it. */
  memoryBytes: 256 * 1024 * 1024,
});
export type PdfLimits = { readonly [K in keyof typeof PDF_LIMITS]: number };
