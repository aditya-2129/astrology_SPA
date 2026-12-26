/**
 * Words around a report, for its page and its PDF. They follow the language of the report, not of
 * the website. The report's own words are saved with it.
 */
import type { ContentLanguage } from "../content/blocked.ts";

export const CHART_PLANETS = [
  "sun",
  "moon",
  "mars",
  "mercury",
  "jupiter",
  "venus",
  "saturn",
  "rahu",
  "ketu",
] as const;
export type ChartPlanet = (typeof CHART_PLANETS)[number];

export interface ReportHeadWords {
  readonly name: string;
  readonly birthDate: string;
  readonly birthTime: string;
  readonly birthPlace: string;
  readonly timeUnknown: string;
  readonly within: (time: string, minutes: number) => string;
  readonly contents: string;
  readonly madeUp: string;
}
export interface PdfWords {
  /** Behind the title at the foot of every page of a made-up report. */
  readonly testNote: string;
  readonly chartHelp: string;
  /** For screen readers. */
  readonly chartAlt: string;
  readonly planets: Readonly<Record<ChartPlanet, string>>;
}

export const REPORT_HEAD_WORDS: Readonly<Record<ContentLanguage, ReportHeadWords>> = {
  en: {
    name: "Name",
    birthDate: "Born on",
    birthTime: "Born at",
    birthPlace: "Born in",
    timeUnknown: "Not known",
    within: (time, minutes) => `${time}, within ${minutes} minutes`,
    contents: "In this report",
    madeUp: "The calculation is made up. This is a test report, not a real birth chart.",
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
  },
};

export const PDF_WORDS: Readonly<Record<ContentLanguage, PdfWords>> = {
  en: {
    testNote: "TEST, not a real birth chart",
    chartHelp:
      "House 1 is the upper middle field. The houses go on from there to the left (anticlockwise). The small number is the sign: 1 is Aries, 12 is Pisces. The letters are short for the planets in the table.",
    chartAlt: "Birth chart in the North Indian style. The table beside it says the same in words.",
    planets: {
      sun: "Su",
      moon: "Mo",
      mars: "Ma",
      mercury: "Me",
      jupiter: "Ju",
      venus: "Ve",
      saturn: "Sa",
      rahu: "Ra",
      ketu: "Ke",
    },
  },
  hi: {
    testNote: "जाँच के लिए, असली जन्म कुंडली नहीं",
    chartHelp:
      "पहला भाव ऊपर बीच का खाना है। वहाँ से भाव बाईं ओर, घड़ी की सुई की उलटी दिशा में चलते हैं। छोटी संख्या राशि की है: 1 यानी मेष, 12 यानी मीन। खानों में लिखे अक्षर तालिका के ग्रहों के छोटे नाम हैं।",
    chartAlt: "उत्तर भारतीय शैली में जन्म कुंडली। साथ की तालिका यही बात शब्दों में बताती है।",
    planets: {
      sun: "सू",
      moon: "चं",
      mars: "मं",
      mercury: "बु",
      jupiter: "गु",
      venus: "शु",
      saturn: "श",
      rahu: "रा",
      ketu: "के",
    },
  },
};

/** "23 November 1987", or "23 नवंबर 1987" with Latin digits. */
export const reportDate = (date: string, language: ContentLanguage) =>
  new Intl.DateTimeFormat(language === "hi" ? "hi-IN-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

/** Whose chart a report is. It is never saved with the report. */
export interface ReportSubject {
  readonly name: string;
  readonly birthDate: string;
  readonly birthTime: string | null;
  readonly marginMinutes: number | null;
  readonly place: string | null;
}
/** The lines above a report, the same on its page and in its PDF. */
export function subjectLines(
  subject: ReportSubject,
  language: ContentLanguage,
): readonly (readonly [string, string])[] {
  const words = REPORT_HEAD_WORDS[language];
  const { name, birthDate, birthTime, marginMinutes, place } = subject;
  const time =
    birthTime === null
      ? words.timeUnknown
      : marginMinutes === null
        ? birthTime
        : words.within(birthTime, marginMinutes);
  return [
    [words.name, name],
    [words.birthDate, reportDate(birthDate, language)],
    [words.birthTime, time],
    ...(place ? [[words.birthPlace, place] as const] : []),
  ];
}
