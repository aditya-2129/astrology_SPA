/**
 * Seven checks that do not trust the writer. Plain code, no AI. One hit refuses the chapter, and
 * nothing is repaired. See docs/phase-10/implementation-plan.md section 7.
 *
 * What it cannot see: the same words of one statement in another order. So an AI text never goes
 * to a customer on the strength of this file alone.
 */
import { checkWording, type ContentLanguage } from "@arthaveda/core";
import { readChapter, type WrittenSentence } from "./answer.ts";
import type { Given, Library } from "./prompt.ts";

export const CHECKS = [
  "form",
  "wording",
  "one_statement",
  "facts",
  "words",
  "small_words",
  "caution",
] as const;
export type Check = (typeof CHECKS)[number];

/** Only at the start of a sentence. They say in which order we tell, never what is stronger. */
export const OPENERS: Readonly<Record<ContentLanguage, readonly string[]>> = {
  en: ["First,", "Second,", "Third,", "Next,", "Also,", "In addition,", "Finally,"],
  hi: [
    "पहली बात यह है कि",
    "दूसरी बात यह है कि",
    "तीसरी बात यह है कि",
    "इसके अलावा,",
    "इसके साथ ही,",
    "साथ ही,",
    "अंत में,",
  ],
};
/** Anywhere in a sentence. */
const JOINING: Readonly<Record<ContentLanguage, readonly string[]>> = { en: ["also"], hi: ["भी"] };

/** Every form counts as the word in front, so that one form may stand for another. */
const SMALL: Readonly<Record<ContentLanguage, Readonly<Record<string, readonly string[]>>>> = {
  en: {
    not: ["not", "no", "never", "none", "neither", "nor", "cannot", "without"],
    only: ["only", "just"],
    and: ["and"],
    or: ["or"],
    about: ["about", "around", "nearly", "almost"],
    half: ["half"],
    more: ["more", "most", "many", "much", "often"],
    less: ["less", "least", "few", "fewer", "rare", "some"],
    may: ["may", "might", "could", "can", "should", "tends"],
    all: ["all", "every", "each", "both", "any"],
    order: ["before", "after", "than", "same", "differently"],
  },
  hi: {
    not: ["नहीं", "न", "ना", "मत", "बिना"],
    only: ["केवल", "सिर्फ", "ही"],
    and: ["और", "तथा", "एवं", "व"],
    or: ["या", "अथवा"],
    about: ["लगभग", "करीब"],
    half: ["आधा", "आधी", "आधे"],
    more: ["अधिक", "ज्यादा", "बहुत", "कई", "अक्सर", "काफी"],
    less: ["कम", "दुर्लभ", "थोड़ा", "थोड़ी", "कुछ"],
    may: ["सकता", "सकती", "सकते", "शायद"],
    all: ["सभी", "सब", "हर", "प्रत्येक", "दोनों", "तीनों", "कोई", "किसी"],
    order: ["पहले", "बाद", "अलग", "विशेष"],
  },
};

const ORDINALS: Readonly<Record<ContentLanguage, readonly string[]>> = {
  en: "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth".split(
    " ",
  ),
  hi: "पहल दूसर तीसर चौथ पाँचव छठ सातव आठव नौव दसव ग्यारहव बारहव".split(" "),
};
const NUMBERS: Readonly<Record<ContentLanguage, readonly string[]>> = {
  en: "one two three four five six seven eight nine ten eleven twelve".split(" "),
  hi: "एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह".split(" "),
};
/** Names that stand in no glossary entry. */
const NAMES: Readonly<Record<ContentLanguage, readonly string[]>> = {
  en: "khadga lakshmi vasumat sunapha durudhura ashtakavarga d9 ascendant classical".split(" "),
  hi: "खड्ग लक्ष्मी वसुमत् सुनफा दुरुधरा अष्टकवर्ग नवांश लग्न शास्त्रीय केंद्र उच्च स्वराशि".split(" "),
};
/** Sentences that hold back. They stay word for word. */
const CAUTIONS: Readonly<Record<ContentLanguage, RegExp>> = {
  en: /\b(?:not|no|never|none|only|caution|differently|disagree|unfavourable|half of all|few charts|rare|leave out|hint|reminder)\b/iu,
  hi: /(?<![\p{L}\p{M}])(?:नहीं|न|केवल|सावधानी|अलग|प्रतिकूल|आधी|आधे|दुर्लभ|कम|छोड़|संकेत है|याद दिल)/u,
};

const wordsOf = (text: string): string[] =>
  text
    .normalize("NFC")
    .toLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
const sentencesOf = (text: string): string[] =>
  text.split(/(?<=[.!?।])\s+/u).filter((s) => s !== "");
const same = (text: string) => text.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();
/** Without its opener. What is left has to come from the statement. */
function bare(sentence: string, language: ContentLanguage): string {
  const text = sentence.trim();
  const opener = OPENERS[language].find((o) => same(text).startsWith(`${same(o)} `));
  return opener ? text.slice(opener.length).trim() : text;
}

function factsIn(text: string, language: ContentLanguage, glossary: readonly string[]) {
  const facts = new Set<string>();
  const known = new Set([...glossary, ...NAMES[language]]);
  for (const word of wordsOf(text)) {
    if (known.has(word)) facts.add(word);
    if (/\p{N}/u.test(word)) facts.add(word);
    const number = NUMBERS[language].indexOf(word);
    if (number >= 0) facts.add(`number ${number + 1}`);
    const place = ORDINALS[language].findIndex((stem) =>
      language === "en" ? word === stem : word.startsWith(stem),
    );
    if (place >= 0) facts.add(`place ${place + 1}`);
  }
  return facts;
}
function smallIn(text: string, language: ContentLanguage) {
  const counts: Record<string, number> = {};
  for (const word of wordsOf(text)) {
    for (const [name, forms] of Object.entries(SMALL[language])) {
      if (forms.includes(word)) counts[name] = (counts[name] ?? 0) + 1;
    }
  }
  return JSON.stringify(Object.entries(counts).sort());
}
/** Every word and how often. A repeated word can deny what the rest says, so counting matters. */
const tally = (text: string, language: ContentLanguage) =>
  wordsOf(text)
    .filter((word) => !JOINING[language].includes(word))
    .sort()
    .join(" ");
const joiningIn = (text: string, language: ContentLanguage) =>
  wordsOf(text).filter((word) => JOINING[language].includes(word)).length;
/** Question marks, quotation marks and the like can turn a sentence round. Commas may change. */
const signsIn = (text: string) => (text.match(/[^\p{L}\p{M}\p{N}\s,.।]/gu) ?? []).sort().join("");
const equal = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((entry) => b.has(entry));

export interface Problem {
  readonly check: Check;
  /** The statement, when it is about one. */
  readonly statement: string | null;
}
export type Verdict =
  | { readonly passed: true; readonly text: string }
  | { readonly passed: false; readonly problems: readonly Problem[] };

export function checkSentences(
  written: readonly WrittenSentence[],
  given: readonly Given[],
  language: ContentLanguage,
  words: Library["words"],
): Verdict {
  const problems: Problem[] = [];
  const add = (check: Check, statement: string | null = null) => {
    if (!problems.some((p) => p.check === check && p.statement === statement)) {
      problems.push({ check, statement });
    }
  };
  for (const { text } of written) {
    try {
      checkWording(language, text, "sentence");
    } catch {
      add("wording");
    }
    if (!/[.।]$/u.test(text)) add("wording");
  }

  // One statement for each sentence, all of them used, and what belongs together stays together.
  const order = written.map(({ uses }) => (uses.length === 1 ? uses[0]! : ""));
  const blocks = order.filter((id, at) => id !== order[at - 1]);
  if (order.some((id) => !given.some((g) => g.id === id))) add("one_statement");
  if (new Set(blocks).size !== blocks.length || blocks.length !== given.length) {
    add("one_statement");
  }

  const glossary = Object.values(words[language]).flatMap(wordsOf);
  for (const { id, text } of given) {
    const own = written.filter(({ uses }) => uses.length === 1 && uses[0] === id);
    if (own.length === 0) continue;
    const bareSentences = own.flatMap((s) => sentencesOf(s.text)).map((s) => bare(s, language));
    const all = bareSentences.join(" ");
    if (!equal(factsIn(all, language, glossary), factsIn(text, language, glossary)))
      add("facts", id);
    if (tally(all, language) !== tally(text, language) || signsIn(all) !== signsIn(text)) {
      add("words", id);
    }
    const more = joiningIn(all, language) - joiningIn(text, language);
    if (more < 0 || more > bareSentences.length) add("small_words", id);
    if (smallIn(all, language) !== smallIn(text, language)) add("small_words", id);
    const said = bareSentences.map(same);
    const cautions = sentencesOf(text).filter((s) => CAUTIONS[language].test(s));
    if (cautions.some((s) => !said.includes(same(s)))) add("caution", id);
  }
  return problems.length > 0
    ? { passed: false, problems }
    : { passed: true, text: written.map((s) => s.text).join(" ") };
}

/** From the raw answer to a chapter that may be looked at, or to the reasons why not. */
export function checkChapter(
  raw: string,
  given: readonly Given[],
  language: ContentLanguage,
  words: Library["words"],
): Verdict {
  const written = readChapter(raw, language);
  return written
    ? checkSentences(written, given, language, words)
    : { passed: false, problems: [{ check: "form", statement: null }] };
}
