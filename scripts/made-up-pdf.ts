/**
 * Made-up reports as PDFs, on this computer only, for looking at the pages.
 *
 *   node scripts/made-up-pdf.ts [folder] [birth ...]
 *
 * It uses the made-up births of the tests and simulated answers. It cannot reach Appwrite.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  SAVED_REPORT_VERSION,
  parsePdfTemplate,
  type ContentLanguage,
  type Interpretation,
  type ReportSubject,
  type SavedReport,
} from "@arthaveda/core";
import { createPdfMaker } from "@arthaveda/pdf";
import { births, madeUpReport, type MadeUpBirth } from "./made-up-report.ts";

export const MADE_AT = "2026-12-26T06:00:00.000Z";
export const template = parsePdfTemplate(
  (
    JSON.parse(
      readFileSync(resolve(import.meta.dirname, "../content/dhan-yog/definitions.json"), "utf8"),
    ) as { pdf: { definition: unknown } }
  ).pdf.definition,
);

const madeUpPin = { id: "made-up", version: 1, checksum: "0".repeat(64) };
/** Everything the pages need. The versions and costs around it are made up. */
export function savedFrom(told: Interpretation): SavedReport {
  const { interpretationVersion, summaryVersion, language, mode } = told;
  const { title, opening, labels, chapters, leftOut } = told;
  return {
    schemaVersion: SAVED_REPORT_VERSION,
    orderId: "ord_made_up",
    revision: 1,
    language,
    createdAt: MADE_AT,
    mode,
    versions: {
      interpretation: interpretationVersion,
      summary: summaryVersion,
      form: madeUpPin,
      plan: madeUpPin,
      report: madeUpPin,
      pdf: madeUpPin,
      content: { set: "made_up", release: 1, checksum: madeUpPin.checksum },
    },
    time: { precision: "exact", marginMinutes: 0, offsetConfirmed: true },
    title,
    opening,
    labels,
    chapters,
    leftOut,
    costs: { calls: [], totalMicros: 0 },
  };
}

export async function savedReports(birth: MadeUpBirth): Promise<SavedReport[]> {
  const made = await madeUpReport(birth, { now: Date.parse(MADE_AT) });
  if (made.status !== "done") return [];
  return (["en", "hi"] as const).flatMap((language) => {
    const told = made.tell(language);
    return told.status === "done" ? [savedFrom(told.interpretation)] : [];
  });
}

const NAMES: Readonly<Record<ContentLanguage, readonly [string, string]>> = {
  en: ["Asha Sample", "Made-up town, India"],
  hi: ["आशा नमूना", "काल्पनिक नगर, भारत"],
};
export const subjectOf = (birth: MadeUpBirth, language: ContentLanguage): ReportSubject => ({
  name: NAMES[language][0],
  birthDate: birth.date,
  birthTime: birth.time,
  marginMinutes: null,
  place: NAMES[language][1],
});

if (process.argv[1] === import.meta.filename) {
  const [folder = "dist/phase-12-pages", ...wanted] = process.argv.slice(2);
  mkdirSync(folder, { recursive: true });
  const maker = createPdfMaker();
  for (const birth of births) {
    if (wanted.length > 0 && !wanted.includes(birth.id)) continue;
    for (const report of await savedReports(birth)) {
      const name = `${birth.id}.${report.language}`;
      const pdf = await maker.make(report, subjectOf(birth, report.language), template);
      writeFileSync(join(folder, `${name}.pdf`), pdf.bytes);
      const { pages, renderMs, readMs, bytes } = pdf;
      console.log(`${name}: ${pages} pages, ${bytes.length} bytes, ${renderMs}+${readMs} ms`);
    }
  }
}
