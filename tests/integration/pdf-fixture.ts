/** A quick stand-in for the PDF program, and one file store for each store of rows. */
import { MemoryFileStore, type RowStore } from "@arthaveda/database";
import type { PdfMaker } from "@arthaveda/pdf";

/**
 * Different for every report and person. What the real pages say is tested in `pdf-pages.test.ts`,
 * and the way from a real order to them in `pdf-order.test.ts`.
 */
export const quickPdf = (): PdfMaker & { calls: number } => ({
  calls: 0,
  async make(report, subject) {
    this.calls += 1;
    const bytes = Buffer.from(`%PDF-quick ${JSON.stringify([subject, report])}`);
    return { bytes, pages: 11, renderMs: 1, readMs: 1 };
  },
});

const stores = new WeakMap<RowStore, MemoryFileStore>();
export function filesOf(store: RowStore, now?: () => string): MemoryFileStore {
  const files = stores.get(store) ?? new MemoryFileStore(now ? { now } : {});
  stores.set(store, files);
  return files;
}
