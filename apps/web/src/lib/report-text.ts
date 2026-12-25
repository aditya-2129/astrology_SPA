/**
 * Words around a finished report. They follow the language of the report, not of the website.
 * The report's own words come from the server.
 */
import type { ReportView } from "@arthaveda/core";

export interface ReportWords {
  readonly name: string;
  readonly birthDate: string;
  readonly birthTime: string;
  readonly birthPlace: string;
  readonly timeUnknown: string;
  readonly within: (time: string, minutes: number) => string;
  readonly contents: string;
  readonly madeUp: string;
  readonly print: string;
  readonly backToOrder: string;
  readonly backToAccount: string;
}

export const REPORT_TEXT: Record<ReportView["language"], ReportWords> = {
  en: {
    name: "Name",
    birthDate: "Born on",
    birthTime: "Born at",
    birthPlace: "Born in",
    timeUnknown: "Not known",
    within: (time, minutes) => `${time}, within ${minutes} minutes`,
    contents: "In this report",
    madeUp: "The calculation is made up. This is a test report, not a real birth chart.",
    print: "Print",
    backToOrder: "Back to your order",
    backToAccount: "Back to your account",
  },
  hi: {
    name: "नाम",
    birthDate: "जन्म तारीख",
    birthTime: "जन्म का समय",
    birthPlace: "जन्म स्थान",
    timeUnknown: "पता नहीं",
    within: (time, minutes) => `${time}, ${minutes} मिनट आगे-पीछे हो सकता है`,
    contents: "इस रिपोर्ट में",
    madeUp: "यह गणना बनावटी है। यह जाँच के लिए बनी रिपोर्ट है, असली जन्म कुंडली नहीं।",
    print: "प्रिंट करें",
    backToOrder: "अपने ऑर्डर पर वापस जाएँ",
    backToAccount: "अपने अकाउंट पर वापस जाएँ",
  },
};

/** "23 November 1987", or "23 नवंबर 1987" with Latin digits. */
export const birthDate = (date: string, language: ReportView["language"]) =>
  new Intl.DateTimeFormat(language === "hi" ? "hi-IN-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
