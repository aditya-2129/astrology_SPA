/**
 * One complete report as it is saved, and the checks it has to pass: when it is made, when a
 * person approves it and once more before delivery. A page reads the saved report and never
 * composes one. See docs/phase-11/implementation-plan.md sections 6 and 12.
 */
import { canonicalJson } from "../canonical.ts";
import { AppError } from "../errors.ts";
import { blockedIn } from "../content/blocked.ts";
import { contentRef, undeclaredOpposites, type ContentRelease } from "../content/release.ts";
import {
  REQUIRED_CHAPTERS,
  type DefinitionPins,
  type ReportDefinition,
  type SummaryDefinition,
} from "./definitions.ts";
import {
  textsOf,
  type Chapter,
  type Counted,
  type Interpretation,
  type ReleasePin,
  type ReportMode,
  type Statement,
  type TextRef,
} from "./shape.ts";
import { commonShare, countAreas, countPeriod, headlineOf, leanOf } from "./summary.ts";

export const SAVED_REPORT_VERSION = 1;
/** Far above the largest report there is. More would be a mistake. */
export const MAX_REPORT_CHARACTERS = 1_000_000;

export interface ReportCost {
  /** Its place in the call plan, never a value about the person. */
  readonly slot: string;
  readonly calls: number;
  readonly micros: number;
}
export interface ReportVersions extends DefinitionPins {
  readonly interpretation: number;
  readonly summary: number;
  readonly content: ReleasePin & { readonly set: string };
}
export interface SavedReport {
  readonly schemaVersion: typeof SAVED_REPORT_VERSION;
  readonly orderId: string;
  readonly revision: number;
  readonly language: Interpretation["language"];
  readonly createdAt: string;
  readonly mode: ReportMode;
  readonly versions: ReportVersions;
  readonly time: {
    readonly precision: "exact" | "approximate";
    readonly marginMinutes: number;
    readonly offsetConfirmed: boolean;
  };
  readonly title: TextRef;
  readonly opening: TextRef;
  readonly labels: Interpretation["labels"];
  readonly chapters: readonly Chapter[];
  readonly leftOut: Interpretation["leftOut"];
  readonly costs: { readonly calls: readonly ReportCost[]; readonly totalMicros: number };
}

/** Nobody can approve a report with one of these. */
export const REPORT_PROBLEMS = [
  "chapter_missing",
  "chapter_empty",
  "text_changed",
  "rule_changed",
  "text_withdrawn",
  "evidence_missing",
  "evidence_wrong",
  "summary_wrong",
  "words_blocked",
  "private_detail",
  "statements_opposite",
  "said_twice",
  "costs_wrong",
  "source_wrong",
  "birth_replaced",
  "versions_changed",
] as const;
export type ReportProblem = (typeof REPORT_PROBLEMS)[number];

/** With one of these a person looks first, and may approve. */
export const REVIEW_REASONS = [
  "few_statements",
  "many_on_border",
  "many_left_out",
  "offset_confirmed",
  "new_version",
  "all_reports",
] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

export const statementsOf = (report: Pick<SavedReport, "chapters">): readonly Statement[] =>
  report.chapters.flatMap((chapter) => chapter.statements);

const isSame = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);
const sameIds = (a: Counted, b: Counted) =>
  (["helps", "limits", "neutral"] as const).every((key) => isSame(a[key], b[key]));

/** The saved words are the approved ones, with something in every blank. */
function fits(template: string, text: string): boolean {
  const escaped = template
    .split(/\{[a-z]+\}/u)
    .map((part) => part.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"));
  return new RegExp(`^${escaped.join("[^{}]+?")}$`, "u").test(text);
}

function hasChangedText(report: SavedReport, content: ContentRelease): boolean {
  const { language, labels } = report;
  const find = (key: string) => content.texts.find((t) => t.key === key && t.language === language);
  const isSaved = (ref: { key: string; version: number; checksum: string }) => {
    const text = find(ref.key);
    return text?.version === ref.version && text.checksum === ref.checksum ? text : undefined;
  };
  const words = isSaved(labels)?.definition;
  if (words?.kind !== "glossary" || !isSame(words.words, labels.words)) return true;
  if (report.chapters.some(({ key, title }) => title.key !== `title.${key}`)) return true;
  return textsOf(report).some((ref) => {
    const definition = isSaved(ref)?.definition;
    if (!definition || definition.kind === "glossary" || ref.language !== language) return true;
    return !fits(definition.text, ref.text);
  });
}

function hasChangedRule(report: SavedReport, content: ContentRelease): boolean {
  const { release, checksum } = report.versions.content;
  return report.chapters.some((chapter) =>
    chapter.statements.some((statement) => {
      const { rule, sources, stance, about, topic, sourcesDiffer, text } = statement;
      const saved = content.rules.find((entry) => entry.key === rule.key);
      if (!saved || saved.version !== rule.version || saved.checksum !== rule.checksum) return true;
      const { definition } = saved;
      return !(
        definition.chapter === chapter.key &&
        statement.chapter === chapter.key &&
        definition.text === text.key &&
        isSame(
          [definition.sources, definition.stance, definition.about, definition.topic],
          [sources, stance, about, topic],
        ) &&
        definition.sourcesDiffer === sourcesDiffer &&
        isSame(statement.release, { release, checksum })
      );
    }),
  );
}

const isWithdrawn = (report: SavedReport, withdrawn: ReadonlySet<string>) =>
  [...textsOf(report), report.labels].some(({ key, version }) =>
    withdrawn.has(contentRef(key, report.language, version)),
  ) ||
  statementsOf(report).some(({ rule }) => withdrawn.has(contentRef(rule.key, "-", rule.version)));

/** Numbers that a sentence names, without the years. */
const numbersIn = ({ text }: TextRef) =>
  (text.match(/\d+/g) ?? [])
    .filter((number) => number.length < 4)
    .map(Number)
    .sort((a, b) => a - b);
const says = (ref: TextRef, ...numbers: number[]) =>
  isSame(
    numbersIn(ref),
    numbers.sort((a, b) => a - b),
  );

function hasWrongSummary(report: SavedReport, definition: ReportDefinition): boolean {
  const rules: SummaryDefinition | null = definition.summary;
  const summary = report.chapters.find((chapter) => chapter.key === "summary")?.summary;
  if (!rules || !summary) return (rules === null) !== !summary;
  const all = statementsOf(report);
  const counts = countAreas(rules, all);
  if (summary.areas.length !== rules.areas.length) return true;
  for (const [at, area] of summary.areas.entries()) {
    const counted = counts.get(area.area);
    if (rules.areas[at]!.key !== area.area || !counted || !sameIds(area, counted)) return true;
    const lean = leanOf(rules, counted);
    const isExact = report.time.precision === "exact";
    const share = commonShare(definition, area.area, lean, isExact);
    if (area.lean !== lean || area.says.key !== `frame.lean_${lean}`) return true;
    if (area.name !== report.labels.words[`area.${area.area}`]) return true;
    if (share === null ? area.common !== null : !area.common || !says(area.common, share, 10)) {
      return true;
    }
    const counts10 = new Set([...counted.helps, ...counted.limits]);
    const chapters = report.chapters
      .filter((chapter) => chapter.statements.some((s) => counts10.has(s.id)))
      .map((chapter) => chapter.key);
    if (!isSame(area.chapters, chapters)) return true;
  }
  const leanIn = (key: string) => summary.areas.find((area) => area.area === key)!.lean;
  const headline = headlineOf(leanIn("earning"), leanIn("keeping"));
  if (summary.headline !== headline || summary.says.key !== `frame.short_${headline}`) return true;

  const { now, combinations } = summary;
  if (now) {
    const none: Counted = { helps: [], limits: [], neutral: [] };
    const counted = now.period === null ? none : countPeriod(all, now.period);
    if (!sameIds(now, counted) || now.says.length === 0) return true;
    const [first] = now.says as readonly [TextRef];
    const sizes = [counted.helps, counted.limits, counted.neutral].map((ids) => ids.length);
    const isTold = first.key === "frame.now_period" ? says(first, ...sizes) : !sizes.some(Boolean);
    if (!isTold) return true;
  }
  if (combinations) {
    const { found, total, says: sentence } = combinations;
    const told = all
      .filter((s) => s.chapter === "wealth_combinations" && s.certainty === "certain")
      .map((s) => s.rule.key);
    const elsewhere = report.leftOut
      .filter(({ reason }) => reason === "replaced" || reason === "limit")
      .map(({ rule }) => rule);
    if (told.some((key) => !found.includes(key)) || new Set(found).size !== found.length) {
      return true;
    }
    if (found.some((key) => !told.includes(key) && !elsewhere.includes(key))) return true;
    const numbers = sentence.key === "frame.yogas_none" ? [total] : [found.length, total];
    if (found.length > total || !says(sentence, ...numbers)) return true;
  }
  return false;
}

/** Everything that stands on the page, also names and facts of the chart. */
const wordsOf = (report: SavedReport): readonly string[] => [
  ...textsOf(report).map(({ text }) => text),
  ...Object.values(report.labels.words),
  ...report.chapters.flatMap((chapter) => [
    ...chapter.chart.flatMap((row) => [row.label, row.sign]),
    ...chapter.houses.flatMap((row) => [row.name, row.sign, row.lord]),
    ...chapter.periods.flatMap((row) => [row.planet, row.period, row.from, row.to]),
    ...chapter.statements.flatMap((s) => s.evidence.map((entry) => entry.fact ?? "")),
  ]),
];

/** Names of fields that would hold something about the person. */
const PRIVATE_FIELDS =
  /"(?:birthDate|birthTime|birthPlace|subject|place|latitude|longitude|townId|phone|email|customerId)":/;

/** Without what the findings say: a period may begin on any day. */
function hasPrivateDetail(report: SavedReport, details: readonly string[]): boolean {
  const text = JSON.stringify(report, (key, value: unknown) => (key === "value" ? null : value));
  return PRIVATE_FIELDS.test(text) || details.some((detail) => text.includes(detail));
}

function saysTwice(chapter: Chapter): boolean {
  const ids = chapter.statements.map((statement) => statement.id);
  const isTwice = (list: readonly string[]) => new Set(list).size !== list.length;
  if (isTwice(ids)) return true;
  const textOf = (id: string) => chapter.statements.find((s) => s.id === id)?.text.text ?? id;
  if (chapter.groups.length === 0) return isTwice(ids.map(textOf));
  const inGroups = chapter.groups.flatMap((group) => group.statements);
  const headings = chapter.groups
    .map((group) => group.periods.map((period) => period.finding).join())
    .filter(Boolean);
  return (
    !isSame([...inGroups].sort(), [...ids].sort()) ||
    isTwice(headings) ||
    chapter.groups.some((group) => isTwice(group.statements.map(textOf)))
  );
}

const isEmpty = (chapter: Chapter) =>
  chapter.state !== "left_out" &&
  !chapter.summary &&
  [chapter.statements, chapter.practices, chapter.chart, chapter.periods].every(
    (list) => list.length === 0,
  ) &&
  chapter.notes.every((note) => note.key.startsWith("frame.open_"));

/** Found by whoever knows the order and its versions. */
type Elsewhere = "birth_replaced" | "versions_changed";

export interface ReportChecks {
  readonly blocked: readonly ReportProblem[];
  readonly review: readonly ReviewReason[];
}

export function checkReport(
  report: SavedReport,
  against: {
    readonly definition: ReportDefinition;
    readonly content: ContentRelease;
    readonly withdrawn: ReadonlySet<string>;
    /** The only source this order may have. */
    readonly mode: ReportMode;
    /** Values of the birth details, when the caller has them. */
    readonly details?: readonly string[];
  },
): ReportChecks {
  const { definition, content, withdrawn } = against;
  const { chapters } = report;
  const all = statementsOf(report);
  const planned = new Map(definition.chapters.map((chapter) => [chapter.key, chapter]));
  const words = wordsOf(report);
  const certainRules = content.rules.filter((rule) =>
    all.some((s) => s.rule.key === rule.key && s.certainty === "certain"),
  );
  const paid = new Set(
    report.costs.calls.filter((c) => c.calls > 0).map((c) => c.slot.replace(/\.\d$/, "")),
  );
  const evidence = all.flatMap((s) => s.evidence);
  const { costs } = report;
  const left = chapters.filter((chapter) => chapter.state === "left_out").length;
  const isExact = report.time.precision === "exact";

  const problems: Readonly<Record<Exclude<ReportProblem, Elsewhere>, boolean>> = {
    chapter_missing:
      !isSame(
        chapters.map((chapter) => chapter.key),
        [...planned.keys()],
      ) ||
      REQUIRED_CHAPTERS.some(
        (key) => chapters.find((chapter) => chapter.key === key)?.state === "left_out",
      ),
    chapter_empty: chapters.some(isEmpty),
    text_changed: hasChangedText(report, content),
    rule_changed: hasChangedRule(report, content),
    text_withdrawn: isWithdrawn(report, withdrawn),
    evidence_missing: all.some(
      (s) =>
        s.evidence.length === 0 ||
        s.sources.length === 0 ||
        s.evidence.some((e) => !planned.get(s.chapter)?.evidence.includes(e.source.operation)),
    ),
    // Only when it is made, see `differsFromResult`.
    evidence_wrong: false,
    summary_wrong: hasWrongSummary(report, definition),
    words_blocked: words.some((text) => blockedIn(text).length > 0 || /\{[a-z]+\}/u.test(text)),
    private_detail: hasPrivateDetail(report, against.details ?? []),
    statements_opposite: undeclaredOpposites(certainRules).length > 0,
    said_twice: chapters.some(saysTwice),
    costs_wrong:
      costs.calls.reduce((sum, call) => sum + call.micros, 0) !== costs.totalMicros ||
      evidence.some((entry) => !paid.has(entry.source.operation)),
    source_wrong:
      report.mode !== against.mode || evidence.some((entry) => entry.source.mode !== against.mode),
  };
  const reasons: Readonly<Record<ReviewReason, boolean>> = {
    few_statements: all.length < definition.fewestStatements[isExact ? "exact" : "rough"],
    many_on_border: all.filter((s) => s.certainty === "border").length > definition.mostOnBorder,
    many_left_out: left * 2 > chapters.length,
    offset_confirmed: report.time.offsetConfirmed,
    // Somebody was not content with the one before, so somebody looks at this one.
    new_version: report.revision > 1,
    all_reports: definition.review === "all",
  };
  return {
    blocked: REPORT_PROBLEMS.filter((code) => code in problems && problems[code as "costs_wrong"]),
    review: REVIEW_REASONS.filter((code) => reasons[code]),
  };
}

/** Every piece of evidence and every row of the chart is exactly what the calculation says. */
export function differsFromResult(
  report: Pick<SavedReport, "chapters">,
  findings: Readonly<Record<string, { value: unknown; certainty: string; source: unknown }>>,
): boolean {
  const isFound = (finding: string) => Object.hasOwn(findings, finding);
  return report.chapters.some(
    (chapter) =>
      chapter.statements.some((s) =>
        s.evidence.some(({ finding, value, certainty, source }) => {
          return !isFound(finding) || !isSame({ value, certainty, source }, findings[finding]);
        }),
      ) ||
      [...chapter.chart, ...chapter.periods, ...chapter.groups.flatMap((g) => g.periods)].some(
        (row) => !isFound(row.finding),
      ),
  );
}

/** From the decrypted text. Its integrity is already proven by its key and digest. */
export function readSavedReport(text: string): SavedReport {
  const damaged = () => new AppError("invalid", "The saved report is damaged", "report_damaged");
  let report: Partial<SavedReport> | null;
  try {
    report = JSON.parse(text) as Partial<SavedReport> | null;
  } catch {
    throw damaged();
  }
  if (report?.schemaVersion !== SAVED_REPORT_VERSION || !Array.isArray(report.chapters)) {
    throw damaged();
  }
  return report as SavedReport;
}
