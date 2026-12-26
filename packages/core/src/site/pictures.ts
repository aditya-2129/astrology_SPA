/**
 * The pictures and samples a page can choose from. They are made from an invented birth by
 * `scripts/make-samples.ts` and come with the program. Nobody can add another one by hand.
 */
import { canonicalJson, digestCanonical } from "../canonical.ts";
import type { ContentRelease } from "../content/release.ts";
import type { PageLanguage } from "../page-language.ts";

/** A sample belongs to a report, so every product with this report can show it. */
export const REPORT_SAMPLES = ["dhan_yog"] as const;
export type ReportSample = (typeof REPORT_SAMPLES)[number];
export const isReportSample = (key: unknown): key is ReportSample =>
  (REPORT_SAMPLES as readonly unknown[]).includes(key);

export const PICTURES = {
  "dhan_yog.cover": { sample: "dhan_yog", file: "cover", page: 1 },
  "dhan_yog.short": { sample: "dhan_yog", file: "short", page: 3 },
  "dhan_yog.chart": { sample: "dhan_yog", file: "chart", page: 4 },
} as const satisfies Record<string, { sample: ReportSample; file: string; page: number }>;
export type PictureKey = keyof typeof PICTURES;
export const PICTURE_KEYS = Object.keys(PICTURES) as readonly PictureKey[];
export const PICTURE_SIZE = Object.freeze({ width: 892, height: 1261 });

/**
 * The rules and texts that each sample was made from. If the published ones say something else,
 * the sample is old. A test makes the samples again and holds this value.
 */
export const SAMPLE_TEXTS: Readonly<Record<ReportSample, string>> = {
  dhan_yog: "3ac86387010bf0f4247865bc06b30801f5a9ef79287ca5be8c799aa231216223",
};
/** Without version numbers, because the same words can be brought in twice. */
export const sampleTextsOf = (content: Pick<ContentRelease, "rules" | "texts">): string =>
  digestCanonical(
    [
      ...content.rules.map(({ key, definition }) => ({ key, language: "-", definition })),
      ...content.texts.map(({ key, language, definition }) => ({ key, language, definition })),
    ]
      .map((item) => canonicalJson(item))
      .sort(),
  );

/** In the folder of public files. Every file there tells search engines not to list it. */
export const samplePath = (sample: ReportSample, file: string, language: PageLanguage) =>
  `/samples/${sample.replace("_", "-")}/${file}.${language}`;
export const picturePath = (key: PictureKey, language: PageLanguage) =>
  `${samplePath(PICTURES[key].sample, PICTURES[key].file, language)}.webp`;
