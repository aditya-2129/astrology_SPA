/** The sample of each report. Made by scripts/make-samples.ts, never changed by hand. */
import type { PageLanguage, ReportSample } from "@arthaveda/core";
import type { CustomerReport } from "@arthaveda/checkout/contract";
import dhanYogEn from "./dhan-yog.en.json";
import dhanYogHi from "./dhan-yog.hi.json";

export type SampleReport = Pick<CustomerReport, "subject" | "report" | "chart"> & {
  readonly pdf: NonNullable<CustomerReport["pdf"]>;
};
const SAMPLES: Readonly<Record<ReportSample, Readonly<Record<PageLanguage, unknown>>>> = {
  dhan_yog: { en: dhanYogEn, hi: dhanYogHi },
};
/** A test compares the files with what the program makes now, so their shape is known. */
export const sampleReport = (sample: ReportSample, language: PageLanguage) =>
  SAMPLES[sample][language] as SampleReport;
