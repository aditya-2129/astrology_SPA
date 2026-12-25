/**
 * Texts in English and Hindi: plain sentences with at most five known blanks. No markup, no name,
 * no address. See docs/phase-09/implementation-plan.md sections 9 to 12.
 */
import {
  fixed,
  invalid,
  isPlainObject,
  list,
  object,
  oneOf,
  safeText,
} from "../config/validate.ts";
import { blockedIn, type ContentLanguage } from "./blocked.ts";
import {
  CONTENT_PLANETS,
  REPORT_CHAPTERS,
  RULE_LIMITS,
  classicalSource,
  contentKey,
  type ClassicalSource,
  type ReportChapter,
} from "./rules.ts";

export const TEXT_KINDS = ["interpretation", "frame", "remedy", "glossary"] as const;
export type TextKind = (typeof TEXT_KINDS)[number];

/** Filled from the glossary and from dates, never with anything a person typed. */
export const TEXT_BLANKS = ["planet", "period", "main", "from", "to"] as const;
export type TextBlank = (typeof TEXT_BLANKS)[number];

/** Every release needs these around the statements. */
export const FRAME_KEYS = [
  "frame.about",
  "frame.made_by",
  "frame.both_signs",
  "frame.none_found",
  "frame.border",
  "frame.rough_time",
  "frame.no_period",
  "frame.practices",
  "frame.not_all_checked",
  ...REPORT_CHAPTERS.map((chapter) => `title.${chapter}` as const),
] as const;
export type FrameKey = (typeof FRAME_KEYS)[number];
/** The chapters that begin with a sentence about what they look at. */
export const OPENED_CHAPTERS = [
  "wealth_combinations",
  "strengths_weaknesses",
  "keeping_money",
  "income_career",
  "property_vehicles",
  "dasha_periods",
  "outlook",
] as const satisfies readonly ReportChapter[];
/** Since the second set. A release without them still works and says less. */
export const LATER_FRAME_KEYS = [
  "frame.cancelled",
  ...OPENED_CHAPTERS.map((chapter) => `frame.open_${chapter}` as const),
] as const;
export type LaterFrameKey = (typeof LATER_FRAME_KEYS)[number];
/** Without these an order waits. */
export const NEEDED_FRAMES = ["frame.about", "frame.made_by"] as const satisfies FrameKey[];

const SIGN_NAMES = [
  "aries",
  "taurus",
  "gemini",
  "cancer",
  "leo",
  "virgo",
  "libra",
  "scorpio",
  "sagittarius",
  "capricorn",
  "aquarius",
  "pisces",
] as const;
export const GLOSSARY_KEYS: readonly string[] = [
  ...CONTENT_PLANETS.map((planet) => `planet.${planet}`),
  ...SIGN_NAMES.map((sign) => `sign.${sign}`),
  ...Array.from({ length: 12 }, (_, at) => `month.${at + 1}`),
  "period.main",
  "period.sub",
  "word.or",
  "word.ascendant",
];

/** The houses of the table "your money houses", and their names. Also later, so in a text of its own. */
export const MONEY_HOUSES = [2, 4, 5, 9, 10, 11, 12] as const;
export const HOUSE_WORD_KEYS: readonly string[] = MONEY_HOUSES.map((house) => `house.${house}`);

/** Words with one agreed spelling. The refused forms are often right elsewhere. */
export const REFUSED_HINDI: readonly (readonly [refused: string, use: string])[] = [
  ["कुण्डली", "कुंडली"],
  ["लगन", "लग्न"],
  ["भावेश", "भाव का स्वामी"],
  ["राशी", "राशि"],
  ["ऊच्च", "उच्च"],
  ["निच", "नीच"],
  ["स्वगृही", "स्वराशि"],
  ["युती", "युति"],
  ["द्रष्टि", "दृष्टि"],
  ["वक्रि", "वक्री"],
  ["केन्द्र", "केंद्र"],
  ["त्रीकोण", "त्रिकोण"],
  ["दुस्थान", "दुःस्थान"],
  ["महा दशा", "महादशा"],
  ["अन्तर्दशा", "अंतर्दशा"],
  ["नवमांश", "नवांश"],
  ["अष्टक वर्ग", "अष्टकवर्ग"],
  ["षडबल", "षड्बल"],
  ["उपाए", "उपाय"],
  ["चन्द्र", "चंद्र"],
  ["मङ्गल", "मंगल"],
  ["फ़रवरी", "फरवरी"],
  ["ग्रन्थ", "ग्रंथ"],
  ["सम्पत्ति", "संपत्ति"],
  ["हिन्दी", "हिंदी"],
];

interface TextBase {
  readonly schema: 1;
  readonly language: ContentLanguage;
}
export interface PlainText extends TextBase {
  readonly kind: "interpretation" | "frame";
  readonly text: string;
}
/** Free or low-cost, for everyone, never bought and never tied to a chart. No other value exists. */
export interface RemedyText extends TextBase {
  readonly kind: "remedy";
  readonly text: string;
  readonly isOptional: true;
  readonly cost: "free" | "low";
  readonly purchase: "none";
  /** What could go wrong, and how the text prevents it. For the owner. */
  readonly safety: string;
  readonly sources: readonly ClassicalSource[];
  /** What we changed or left out on purpose. For the owner. */
  readonly changed: string;
}
export interface GlossaryText extends TextBase {
  readonly kind: "glossary";
  readonly words: Readonly<Record<string, string>>;
}
export type TextDefinition = PlainText | RemedyText | GlossaryText;

const ENGLISH = /^[A-Za-z0-9 .,:;!?'"()\-{}]+$/;
const HINDI = /^[\u0900-\u0964\u0970-\u097f0-9 .,:;!?'"()\-{}]+$/u;

/** Letters, blanks, spelling and blocked words. `path` names the field, never the text. */
export function checkWording(
  language: ContentLanguage,
  text: string,
  path: string,
  allowedBlanks: readonly TextBlank[] = [],
): string {
  if (text !== text.normalize("NFC") || text !== text.trim() || /\s{2}/u.test(text)) {
    return invalid(path, "spaces or letters are not in the normal form");
  }
  const blanks = [...text.matchAll(/\{([^{}]*)\}/gu)].map(([, name]) => name!);
  const rest = text.replace(/\{[a-z]+\}/gu, "");
  if (/[{}]/u.test(rest) || blanks.some((b) => !(allowedBlanks as readonly string[]).includes(b))) {
    return invalid(path, "unknown blank");
  }
  // The danda is part of the first range. "AI" is the only word in Latin letters in a Hindi text.
  const letters = language === "hi" ? rest.replace(/(?<![A-Za-z])AI(?![A-Za-z])/gu, "") : rest;
  if (!(language === "hi" ? HINDI : ENGLISH).test(letters)) {
    return invalid(path, "a letter or sign that does not belong to this language");
  }
  if (language === "hi") {
    if (!/[\u0900-\u097f]/u.test(letters)) return invalid(path, "no Hindi letters");
    // One spelling everywhere: the dot stays only where it is a letter of its own, as in बड़ा.
    if (/[कखगजफ]\u093c/u.test(text.normalize("NFD"))) {
      return invalid(path, "write क, ख, ग, ज and फ without a dot");
    }
    for (const [refused, use] of REFUSED_HINDI) {
      const found = new RegExp(`(?<![\\u0900-\\u097f])${refused.normalize("NFC")}`, "u");
      if (found.test(text)) return invalid(path, `use the agreed spelling "${use}"`);
    }
  }
  const [blocked] = blockedIn(text);
  return blocked ? invalid(path, `blocked statement: ${blocked}`) : text;
}

const text = safeText(RULE_LIMITS.textCharacters, 2);
const note = safeText(500, 2);
const base = { schema: fixed(1 as const), language: oneOf(["en", "hi"] as const) };
const shapes = {
  interpretation: object({ ...base, kind: oneOf(["interpretation"] as const), text }),
  frame: object({ ...base, kind: oneOf(["frame"] as const), text }),
  remedy: object({
    ...base,
    kind: oneOf(["remedy"] as const),
    text,
    isOptional: fixed(true),
    cost: oneOf(["free", "low"] as const),
    purchase: oneOf(["none"] as const),
    safety: note,
    sources: list(classicalSource, { min: 1, max: 4 }),
    changed: note,
  }),
  glossary: object({
    ...base,
    kind: oneOf(["glossary"] as const),
    words: object(Object.fromEntries(GLOSSARY_KEYS.map((key) => [key, safeText(40, 1)]))),
  }),
};

const houseWords = object({
  ...base,
  kind: oneOf(["glossary"] as const),
  words: object(Object.fromEntries(HOUSE_WORD_KEYS.map((key) => [key, safeText(40, 1)]))),
});

/** A key belongs to one kind of text, so that a remedy can never pass as a statement. */
export function kindOfKey(key: string): TextKind {
  if (key.startsWith("frame.") || key.startsWith("title.")) return "frame";
  if (key.startsWith("practice.")) return "remedy";
  return key === "words.names" || key === "words.houses" ? "glossary" : "interpretation";
}

export function parseText(key: string, value: unknown, path = "text"): TextDefinition {
  contentKey(key, `${path}.key`);
  const kind = kindOfKey(key);
  if (!isPlainObject(value)) return invalid(path, "expected a plain object");
  if (value.kind !== kind) return invalid(`${path}.kind`, "does not fit the key");
  const frames: readonly string[] = [...FRAME_KEYS, ...LATER_FRAME_KEYS];
  if (kind === "frame" && !frames.includes(key)) {
    return invalid(`${path}.key`, "unknown frame text");
  }
  const shape = key === "words.houses" ? houseWords : shapes[kind];
  const parsed = shape(value, path) as TextDefinition;
  if (parsed.kind === "glossary") {
    for (const [word, given] of Object.entries(parsed.words)) {
      checkWording(parsed.language, given, `${path}.words.${word}`);
    }
  } else {
    // Only a statement has blanks. The release checks that its rule can fill them.
    const blanks = parsed.kind === "interpretation" ? TEXT_BLANKS : [];
    checkWording(parsed.language, parsed.text, `${path}.text`, blanks);
    if (parsed.kind === "frame" && key.startsWith("title.") && parsed.text.length > 60) {
      return invalid(`${path}.text`, "too long for a title");
    }
  }
  return parsed;
}

export const blanksOf = (value: string): readonly string[] =>
  [...new Set([...value.matchAll(/\{([a-z]+)\}/gu)].map(([, name]) => name!))].sort();
