/**
 * What makes a product: which birth details its form asks for, which calls it may buy and which
 * chapters its report has. Closed lists only, no formulas and nothing that runs. A published
 * version never changes. See docs/phase-11/implementation-plan.md section 5.
 */
import { digestCanonical } from "../canonical.ts";
import { AppError } from "../errors.ts";
import { configId, sha256Hex } from "../config/release.ts";
import {
  integer,
  invalid,
  isPlainObject,
  list,
  matching,
  object,
  oneOf,
  type Parser,
} from "../config/validate.ts";
import { TIME_PRECISIONS } from "../customers/birth.ts";
import { TIME_MARGINS, type TimeMargin } from "../customers/birth-record.ts";
import { CONTENT_LANGUAGES, type ContentLanguage } from "../content/blocked.ts";
import {
  REPORT_CHAPTERS,
  TOPICS,
  type ReportChapter,
  type RuleDefinition,
  type Topic,
} from "../content/rules.ts";
import { FRAME_KEYS, REPORT_FRAME_KEYS } from "../content/texts.ts";

export const DEFINITION_KINDS = ["form", "plan", "report", "pdf"] as const;
export type DefinitionKind = (typeof DEFINITION_KINDS)[number];

/** The inputs that the code of the order form knows. */
export const FORM_INPUTS = ["birth_date", "birth_time", "birth_place"] as const;
export interface FormDefinition {
  readonly schema: 1;
  readonly inputs: readonly (typeof FORM_INPUTS)[number][];
  /** `unknown` stays out: the form explains why there is no order without a time. */
  readonly precisions: readonly (typeof TIME_PRECISIONS)[number][];
  readonly margins: readonly TimeMargin[];
}

export interface PlanDefinition {
  readonly schema: 1;
  /** Names a call plan in the code. A definition can never add a call. */
  readonly plan: string;
  readonly planVersion: number;
}

export const SUMMARY_AREAS = ["earning", "keeping", "home", "base"] as const;
export type SummaryArea = (typeof SUMMARY_AREAS)[number];
export const REVIEW_MODES = ["problems", "all"] as const;
export type ReviewMode = (typeof REVIEW_MODES)[number];

export interface ChapterDefinition {
  readonly key: ReportChapter;
  /** What its rules may speak of. Empty for a chapter without rules. */
  readonly topics: readonly Topic[];
  /** The paid answers it rests on, by the names of the call plan. */
  readonly evidence: readonly string[];
}
export interface AreaDefinition {
  readonly key: SummaryArea;
  readonly chapters: readonly ReportChapter[];
  /** Statements about these things belong here, whatever their chapter. */
  readonly about: readonly string[];
  /** Out of a hundred made-up charts, how many lean to the helpful side. Measured, not assumed. */
  readonly helpfulShare: { readonly exact: number; readonly rough: number };
}
export interface SummaryDefinition {
  readonly areas: readonly AreaDefinition[];
  /** Fewer points than this say too little. */
  readonly few: number;
  /** Clearly more means: ahead by this many, and this many times as many. */
  readonly clearBy: number;
  readonly clearTimes: number;
}
export interface ReportDefinition {
  readonly schema: 1;
  /** The set of rules and texts. */
  readonly contentSet: string;
  readonly languages: readonly ContentLanguage[];
  /** In the order of the report. */
  readonly chapters: readonly ChapterDefinition[];
  readonly summary: SummaryDefinition | null;
  /** Below this a person looks at the report. */
  readonly fewestStatements: { readonly exact: number; readonly rough: number };
  readonly mostOnBorder: number;
  readonly review: ReviewMode;
}

/** Renderers in the code. A definition can only name one, and can never hold a template. */
export const PDF_RENDERERS = ["typst-report-1"] as const;
export type PdfRenderer = (typeof PDF_RENDERERS)[number];
export const PDF_COLOURS = ["accent", "ink", "soft", "line", "surface"] as const;
/** In points. */
export const PDF_SIZES = ["body", "summary", "table", "small", "foot"] as const;
export interface PdfTemplateDefinition {
  readonly schema: 1;
  readonly renderer: PdfRenderer;
  readonly languages: readonly ContentLanguage[];
  readonly colours: Readonly<Record<(typeof PDF_COLOURS)[number], string>>;
  readonly sizes: Readonly<Record<(typeof PDF_SIZES)[number], number>>;
  readonly chart: "north_indian" | "none";
  /** The exact fonts it was looked at with. Another file under the same name is refused. */
  readonly fonts: readonly { readonly file: string; readonly sha256: string }[];
}

const slug = matching(/^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/, "a short name");
const shortSlug: Parser<string> = (value, path) =>
  typeof value === "string" && value.length <= 64 ? slug(value, path) : invalid(path, "too long");
const about = matching(/^[a-z][a-z0-9_]{0,39}(?::[0-9]{1,2})?$/, "what a rule speaks of");
const share = object({ exact: integer(0, 100), rough: integer(0, 100) });
const nullable =
  <T>(parse: Parser<T>): Parser<T | null> =>
  (value, path) =>
    value === null ? null : parse(value, path);

const margin: Parser<TimeMargin> = (value, path) =>
  (TIME_MARGINS as readonly unknown[]).includes(value)
    ? (value as TimeMargin)
    : invalid(path, "value is not registered");

const formShape = object({
  schema: integer(1, 1) as Parser<1>,
  inputs: list(oneOf(FORM_INPUTS), {
    min: FORM_INPUTS.length,
    max: FORM_INPUTS.length,
    unique: true,
  }),
  precisions: list(oneOf(["exact", "approximate"] as const), { min: 1, max: 2, unique: true }),
  margins: list(margin, { max: TIME_MARGINS.length, unique: true }),
});
const planShape = object({
  schema: integer(1, 1) as Parser<1>,
  plan: shortSlug,
  planVersion: integer(1, 999),
});
const chapterShape = object({
  key: oneOf(REPORT_CHAPTERS),
  topics: list(oneOf(TOPICS), { max: TOPICS.length, unique: true }),
  evidence: list(shortSlug, { max: 20, unique: true }),
});
const areaShape = object({
  key: oneOf(SUMMARY_AREAS),
  chapters: list(oneOf(REPORT_CHAPTERS), { max: REPORT_CHAPTERS.length, unique: true }),
  about: list(about, { max: 20, unique: true }),
  helpfulShare: share,
});
const reportShape = object({
  schema: integer(1, 1) as Parser<1>,
  contentSet: shortSlug,
  languages: list(oneOf(CONTENT_LANGUAGES), { min: 1, max: 10, unique: true }),
  chapters: list(chapterShape, { min: 1, max: REPORT_CHAPTERS.length }),
  summary: nullable(
    object({
      areas: list(areaShape, { min: 2, max: SUMMARY_AREAS.length }),
      few: integer(1, 10),
      clearBy: integer(1, 20),
      clearTimes: integer(1, 20),
    }),
  ),
  fewestStatements: object({ exact: integer(1, 100), rough: integer(1, 100) }),
  mostOnBorder: integer(0, 100),
  review: oneOf(REVIEW_MODES),
});

const colour = matching(/^#[0-9a-f]{6}$/, "a colour such as #5b2a4e");
const size = (least: number, most: number) => (value: unknown, path: string) =>
  typeof value === "number" && value >= least && value <= most && Number.isInteger(value * 2)
    ? value
    : invalid(path, `needs ${least} to ${most} points in steps of a half`);
const pdfShape = object({
  schema: integer(1, 1) as Parser<1>,
  renderer: oneOf(PDF_RENDERERS),
  languages: list(oneOf(CONTENT_LANGUAGES), { min: 1, max: 10, unique: true }),
  colours: object({ accent: colour, ink: colour, soft: colour, line: colour, surface: colour }),
  // Nothing smaller than what can be read in print.
  sizes: object({
    body: size(12, 18),
    summary: size(12, 18),
    table: size(10, 16),
    small: size(10, 16),
    foot: size(9, 14),
  }),
  chart: oneOf(["north_indian", "none"] as const),
  fonts: list(
    object({ file: matching(/^[A-Za-z0-9]+-[A-Za-z]+\.ttf$/, "a font file"), sha256: sha256Hex }),
    { min: 1, max: 20 },
  ),
});

export function parseFormDefinition(value: unknown, path = "form"): FormDefinition {
  const form = formShape(value, path);
  if (form.precisions.includes("approximate") !== form.margins.length > 0) {
    return invalid(`${path}.margins`, "margins belong to an approximate time");
  }
  return form;
}
export const parsePlanDefinition = (value: unknown, path = "plan"): PlanDefinition =>
  planShape(value, path);

export function parsePdfTemplate(value: unknown, path = "pdf"): PdfTemplateDefinition {
  const template = pdfShape(value, path);
  const files = template.fonts.map(({ file }) => file);
  if (new Set(files).size !== files.length) return invalid(`${path}.fonts`, "duplicate font");
  return template;
}

/** What the reader is always told, whatever the chart says. */
export const REQUIRED_CHAPTERS = [
  "introduction",
  "not_told",
  "how_made",
] as const satisfies readonly ReportChapter[];

export function parseReportDefinition(value: unknown, path = "report"): ReportDefinition {
  const report = reportShape(value, path);
  const keys = report.chapters.map((chapter) => chapter.key);
  if (new Set(keys).size !== keys.length) return invalid(`${path}.chapters`, "duplicate chapter");
  const gap = REQUIRED_CHAPTERS.find((key) => !keys.includes(key));
  if (gap) return invalid(`${path}.chapters`, `"${gap}" is missing`);
  if (keys.includes("summary") !== (report.summary !== null)) {
    return invalid(`${path}.summary`, "the chapter and its rules belong together");
  }
  for (const [at, area] of (report.summary?.areas ?? []).entries()) {
    const where = `${path}.summary.areas[${at}]`;
    if (area.chapters.some((key) => !keys.includes(key))) return invalid(where, "unknown chapter");
    if (area.chapters.length + area.about.length === 0) return invalid(where, "an empty area");
  }
  if (report.summary) {
    const areas = report.summary.areas.map((area) => area.key);
    if (new Set(areas).size !== areas.length) return invalid(`${path}.summary`, "duplicate area");
    // The headline compares these two.
    if (!areas.includes("earning") || !areas.includes("keeping")) {
      return invalid(`${path}.summary`, "earning and keeping are needed");
    }
  }
  return report;
}

export interface DefinitionOf {
  readonly form: FormDefinition;
  readonly plan: PlanDefinition;
  readonly report: ReportDefinition;
  readonly pdf: PdfTemplateDefinition;
}
export const DEFINITION_PARSERS: {
  readonly [K in DefinitionKind]: (value: unknown, path?: string) => DefinitionOf[K];
} = {
  form: parseFormDefinition,
  plan: parsePlanDefinition,
  report: parseReportDefinition,
  pdf: parsePdfTemplate,
};

/** What an order is bound to. */
export const definitionChecksum = (
  kind: DefinitionKind,
  key: string,
  version: number,
  definition: DefinitionOf[DefinitionKind],
): string => digestCanonical({ kind, key, version, definition });

export interface DefinitionPin {
  readonly id: string;
  readonly version: number;
  readonly checksum: string;
}
/** Orders from before the PDF have no template. Nothing is guessed for them. */
export type DefinitionPins = { readonly [K in Exclude<DefinitionKind, "pdf">]: DefinitionPin } & {
  readonly pdf?: DefinitionPin;
};

const pinShape = object({ id: configId, version: integer(1, 999_999), checksum: sha256Hex });
const pinsShape = object({ form: pinShape, plan: pinShape, report: pinShape, pdf: pinShape }, [
  "pdf",
]);
/** Pins come from a stored snapshot, so their shape is not assumed. */
export function parseDefinitionPins(value: unknown): DefinitionPins {
  if (!isPlainObject(value)) throw new AppError("invalid", "Not pins", "definition_corrupt");
  try {
    return pinsShape(value, "definitions");
  } catch {
    throw new AppError("invalid", "Definition pins are malformed", "definition_corrupt");
  }
}

/** Texts a report of this definition cannot be without. */
export function textsNeededBy(definition: ReportDefinition): readonly string[] {
  const has = (key: ReportChapter) => definition.chapters.some((chapter) => chapter.key === key);
  const isNeeded = (key: string) => {
    if (key.startsWith("title.") && key !== "title.report") return has(key.slice(6) as never);
    if (/^frame\.(short|lean|now|yogas_(some|none|open))|^frame\.(common|how_we)/.test(key)) {
      return has("summary");
    }
    if (/^frame\.(yogas_checked|told_elsewhere)$/.test(key)) return has("wealth_combinations");
    if (key.startsWith("frame.not_") && key !== "frame.not_all_checked") return has("not_told");
    return true;
  };
  return [...FRAME_KEYS, "words.names", ...REPORT_FRAME_KEYS, "words.report"].filter(isNeeded);
}

/** The rules of a release that this report may use. */
export const isRuleOf = (definition: ReportDefinition, rule: RuleDefinition): boolean =>
  definition.chapters.some(
    (chapter) => chapter.key === rule.chapter && chapter.topics.includes(rule.topic),
  );
