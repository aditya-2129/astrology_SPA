/** A content release: a complete, frozen copy of approved rules and texts. */
import { digestCanonical, canonicalJson } from "../canonical.ts";
import { sha256Hex } from "../config/release.ts";
import {
  integer,
  invalid,
  isPlainObject,
  list,
  matching,
  object,
  oneOf,
  safeText,
} from "../config/validate.ts";
import { CONTENT_LANGUAGES, type ContentLanguage } from "./blocked.ts";
import {
  RULE_LIMITS,
  areNeverTogether,
  blanksFit,
  contentKey,
  mostSteps,
  parseRule,
  type RuleDefinition,
  subPeriodOf,
} from "./rules.ts";
import {
  FRAME_KEYS,
  LATER_FRAME_KEYS,
  REPORT_TEXT_KEYS,
  blanksOf,
  kindOfKey,
  parseText,
  type TextDefinition,
} from "./texts.ts";

export const CONTENT_RELEASE_SCHEMA = 1;
/**
 * The lock for real customers. "test" is the only mark this code accepts. Another one needs the
 * owner's separate yes and a change here.
 */
export const CONTENT_RELEASE_MARKS = ["test"] as const;

export const CONTENT_STATUSES = ["draft", "ai_checked", "approved", "withdrawn"] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];
export const WITHDRAW_REASONS = ["wrong", "unclear", "unsafe", "no_longer_wanted"] as const;
export type WithdrawReason = (typeof WITHDRAW_REASONS)[number];

export interface ReleasedRule {
  readonly key: string;
  readonly version: number;
  readonly checksum: string;
  readonly definition: RuleDefinition;
}
export interface ReleasedText {
  readonly key: string;
  readonly language: ContentLanguage;
  readonly version: number;
  readonly checksum: string;
  readonly definition: TextDefinition;
}
export interface ContentRelease {
  readonly schema: 1;
  readonly mark: (typeof CONTENT_RELEASE_MARKS)[number];
  readonly rules: readonly ReleasedRule[];
  readonly texts: readonly ReleasedText[];
}

/** What an approval is bound to. Another word gives another checksum. */
export const ruleChecksum = (key: string, version: number, definition: RuleDefinition): string =>
  digestCanonical({ kind: "rule", key, version, definition });
export const textChecksum = (
  key: string,
  language: ContentLanguage,
  version: number,
  definition: TextDefinition,
): string => digestCanonical({ kind: "text", key, language, version, definition });

/** Names a version without its words, for lists of withdrawn content. */
export const contentRef = (key: string, language: ContentLanguage | "-", version: number) =>
  `${key}/${language}/${version}`;

const version = integer(1, 999_999);
const asIs = (value: unknown) => value;
const ruleRow = object({ key: contentKey, version, checksum: sha256Hex, definition: asIs });
const textRow = object({
  key: contentKey,
  language: oneOf(CONTENT_LANGUAGES),
  version,
  checksum: sha256Hex,
  definition: asIs,
});

function noCircles(rules: readonly ReleasedRule[]): void {
  const byKey = new Map(rules.map((rule) => [rule.key, rule.definition.replaces]));
  const done = new Set<string>();
  const visit = (key: string, on: ReadonlySet<string>): void => {
    if (on.has(key)) invalid(key, "rules replace each other in a circle");
    if (done.has(key)) return;
    for (const next of byKey.get(key) ?? []) visit(next, new Set([...on, key]));
    done.add(key);
  };
  for (const key of byKey.keys()) visit(key, new Set());
}

/** Rules about the same thing that say the opposite must say how they go together. */
export function undeclaredOpposites(
  rules: readonly Pick<ReleasedRule, "key" | "definition">[],
): readonly (readonly [string, string])[] {
  const found: (readonly [string, string])[] = [];
  rules.forEach((a, at) => {
    for (const b of rules.slice(at + 1)) {
      const stances = [a.definition.stance, b.definition.stance].sort().join();
      if (stances !== "helps,limits") continue;
      const [first, second] = [subPeriodOf(a.definition.when), subPeriodOf(b.definition.when)];
      // Two rules on the same shorter period, whatever they are about.
      const isSamePeriod = first?.houses.some((house) => second?.houses.includes(house)) ?? false;
      if (a.definition.about !== b.definition.about && !isSamePeriod) continue;
      if (areNeverTogether(a.definition.when, b.definition.when)) continue;
      const knows = (x: typeof a, y: typeof b) =>
        x.definition.replaces.includes(y.key) || x.definition.together.includes(y.key);
      if (!knows(a, b) && !knows(b, a)) found.push([a.key, b.key]);
    }
  });
  return found;
}

/** Checks everything again, also after reading a saved release. Throws at the first problem. */
export function parseContentRelease(value: unknown): ContentRelease {
  if (!isPlainObject(value)) return invalid("content", "expected a plain object");
  // Measured first, so that a huge one costs little.
  if (canonicalJson(value).length > RULE_LIMITS.releaseCharacters) {
    return invalid("content", "the release is too large");
  }
  const outer = object({
    schema: integer(CONTENT_RELEASE_SCHEMA, CONTENT_RELEASE_SCHEMA),
    mark: oneOf(CONTENT_RELEASE_MARKS),
    rules: list(ruleRow, { max: RULE_LIMITS.rules }),
    texts: list(textRow, { min: 1, max: RULE_LIMITS.rules * 3 }),
  })(value, "content");
  const rules = outer.rules.map((row): ReleasedRule => {
    const definition = parseRule(row.definition, row.key);
    if (ruleChecksum(row.key, row.version, definition) !== row.checksum) {
      return invalid(row.key, "checksum mismatch");
    }
    return { ...row, definition };
  });
  // Both readings of a chart together. Known here, so that no paid report can run into it.
  const steps = 2 * rules.reduce((sum, rule) => sum + mostSteps(rule.definition.when), 0);
  if (steps > RULE_LIMITS.steps) invalid("rules", "too many tests for one report");
  const texts = outer.texts.map((row): ReleasedText => {
    const path = `${row.key}.${row.language}`;
    const definition = parseText(row.key, row.definition, path);
    if (definition.language !== row.language) return invalid(path, "another language");
    if (textChecksum(row.key, row.language, row.version, definition) !== row.checksum) {
      return invalid(path, "checksum mismatch");
    }
    return { ...row, definition };
  });
  if (new Set(rules.map((r) => r.key)).size !== rules.length) invalid("rules", "duplicate entry");
  const byText = new Map(texts.map((t) => [`${t.key}/${t.language}`, t.definition]));
  if (byText.size !== texts.length) invalid("texts", "duplicate entry");
  // Both languages for everything. One is never replaced by the other.
  for (const key of new Set([...texts.map((t) => t.key), ...FRAME_KEYS, "words.names"])) {
    for (const language of CONTENT_LANGUAGES) {
      if (!byText.has(`${key}/${language}`)) invalid(`${key}.${language}`, "missing text");
    }
  }
  // The sentences of the second set belong together: a cancelled result may not vanish silently.
  const hasLater = (key: string) => byText.has(`${key}/${CONTENT_LANGUAGES[0]}`);
  const needsLater =
    LATER_FRAME_KEYS.some(hasLater) ||
    rules.some((r) => r.definition.chapter === "outlook" || r.key.startsWith("place."));
  const gap = needsLater && LATER_FRAME_KEYS.find((key) => !hasLater(key));
  if (gap) invalid(gap, "missing text");
  // The same for the texts of the saved report: the summary, its method and the last chapters.
  const reportGap =
    REPORT_TEXT_KEYS.some(hasLater) && REPORT_TEXT_KEYS.find((key) => !hasLater(key));
  if (reportGap) invalid(reportGap, "missing text");
  const used = new Set<string>();
  for (const { key, definition } of rules) {
    if (used.has(definition.text)) invalid(key, "two rules share a text");
    used.add(definition.text);
    for (const language of CONTENT_LANGUAGES) {
      const text = byText.get(`${definition.text}/${language}`);
      if (text?.kind !== "interpretation") return invalid(key, `missing text in "${language}"`);
      if (!blanksFit(definition.when, blanksOf(text.text))) {
        invalid(key, "blanks do not fit the rule");
      }
      // A heading cannot carry the dates for one language and leave them to the text in the other.
      const other = byText.get(`${definition.text}/${CONTENT_LANGUAGES[0]}`);
      const isDated = (value: typeof other) =>
        value?.kind === "interpretation" && blanksOf(value.text).includes("from");
      if (isDated(text) !== isDated(other)) invalid(key, "dates differ between the languages");
    }
  }
  for (const { key } of texts) {
    if (kindOfKey(key) === "interpretation" && !used.has(key)) invalid(key, "no rule uses it");
  }
  noCircles(rules);
  const [pair] = undeclaredOpposites(rules);
  if (pair) invalid(pair[0], `says the opposite of "${pair[1]}" without saying how they fit`);
  return { schema: 1, mark: outer.mark, rules, texts };
}

/** Texts that every release holds, whatever its chart says. */
export const NEEDED_TEXTS: readonly string[] = [...FRAME_KEYS, "words.names"];

/** What can be known before an order or a payment: is there everything a report needs? */
export function contentProblem(
  content: ContentRelease,
  withdrawn: ReadonlySet<string>,
  language: string,
  needed: readonly string[] = NEEDED_TEXTS,
): "language_missing" | "content_missing" | "content_withdrawn" | null {
  for (const key of needed) {
    const text = content.texts.find((t) => t.key === key && t.language === language);
    if (!text) {
      const isKnown = content.texts.some((t) => t.language === language);
      return isKnown ? "content_missing" : "language_missing";
    }
    if (withdrawn.has(contentRef(key, text.language, text.version))) return "content_withdrawn";
  }
  // Older releases do without it. Once it was there, nothing may be cancelled without a word.
  const said = content.texts.find((t) => t.key === "frame.cancelled" && t.language === language);
  if (said && withdrawn.has(contentRef(said.key, said.language, said.version))) {
    return "content_withdrawn";
  }
  return null;
}

export const CHECK_POINTS = ["source", "claims", "wording", "hindi", "tone"] as const;
/** The record of the separate check. It can only say that AI did it. */
export interface CheckRecord {
  readonly schema: 1;
  readonly by: "ai";
  readonly checkedOn: string;
  readonly passed: readonly (typeof CHECK_POINTS)[number][];
  readonly note: string;
  /** Out of a hundred made-up births, how many have it. Null: not measured. */
  readonly share: number | null;
}

const HUMAN =
  /astrolog(?:er|ist)|expert|translator|lawyer|pandit|professional|human|ज्योतिषी|विशेषज्ञ|अनुवादक|वकील/iu;
const checkShape = object({
  schema: integer(1, 1),
  by: oneOf(["ai"] as const),
  checkedOn: matching(/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "a day"),
  passed: list(oneOf(CHECK_POINTS), {
    min: CHECK_POINTS.length,
    max: CHECK_POINTS.length,
    unique: true,
  }),
  note: safeText(500),
  share: (value: unknown, path: string) => (value === null ? null : integer(0, 100)(value, path)),
});
export function parseCheckRecord(value: unknown): CheckRecord {
  const record = checkShape(value, "check") as CheckRecord;
  return HUMAN.test(record.note) ? invalid("check.note", "only AI checked this") : record;
}

// "May" stands apart: with a small letter it is an ordinary word ("house 2 may sound odd").
const MONTHS =
  "jan|feb|mar|apr|june?|july?|aug|sept?|oct|nov|dec|january|february|march|april|august|september|october|november|december|" +
  "जनवरी|फरवरी|फ़रवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|सितम्बर|अक्टूबर|अक्तूबर|नवंबर|नवम्बर|दिसंबर|दिसम्बर";
const monthsNextToNumbers = (months: string, flags: string) => [
  new RegExp(
    `\\d(?:st|nd|rd|th)?[\\s\\-/.,]*(?:(?:day )?of )?(?:${months})(?![\\p{L}\\p{M}])`,
    flags,
  ),
  new RegExp(`(?<![\\p{L}\\p{M}])(?:${months})[\\s\\-/.,]*(?:the )?\\d`, flags),
];
const PRIVATE_IN_NOTE = [
  /\d{1,4}\s*[-/.:]\s*\d{1,2}/u,
  /\d{5,}|\d\s+\d/u,
  /(?<!\d)(?:19|20)\d\d(?!\d)/u,
  ...monthsNextToNumbers(MONTHS, "iu"),
  ...monthsNextToNumbers("May|MAY", "u"),
  /\bwww\./iu,
  // Small letters only: "Too long.In Hindi" is a missing space, not an address.
  /\b[A-Za-z0-9-]+\.(?:com|in|org|net|io|co|info|app|me|shop|online|site|xyz)\b/u,
];
/**
 * The owner's own words when sending a text back. No contacts, no links and nothing like a birth
 * date. It is a net: it cannot know every way to write a date.
 */
export function parseOwnerNote(value: unknown): string {
  const note = safeText(500, 3)(value, "note");
  const digits = note
    .normalize("NFC")
    .replace(/[०-९]/gu, (digit) => String(digit.charCodeAt(0) - 0x0966));
  return PRIVATE_IN_NOTE.some((pattern) => pattern.test(digits))
    ? invalid("note", "dates, times, long numbers and links are not allowed")
    : note;
}
