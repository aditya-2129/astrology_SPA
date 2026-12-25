/**
 * Builds the only requests there are. A caller names general texts by their key and never hands in
 * a sentence, so nothing of an order can get in here. See docs/phase-10/implementation-plan.md 4.
 */
import {
  AppError,
  REPORT_CHAPTERS,
  isPlainObject,
  type ContentLanguage,
  type ReportChapter,
} from "@arthaveda/core";
import { MAX_REQUEST_CHARACTERS, isFreeModel, type AiRequest, type FreeModel } from "./contract.ts";

export const TASKS = ["hello", "chapter", "second_reading"] as const;
export type Task = (typeof TASKS)[number];

/** The general texts in both languages, as they are in the files. */
export interface Library {
  readonly texts: Readonly<Record<string, Readonly<Record<ContentLanguage, string>>>>;
  readonly words: Readonly<Record<ContentLanguage, Readonly<Record<string, string>>>>;
}
export interface PromptFile {
  readonly schema: 1;
  readonly task: Task;
  readonly version: number;
  readonly instructions: readonly string[];
}
export interface Given {
  readonly id: string;
  readonly text: string;
}
export interface GivenPair {
  readonly id: string;
  readonly key: string;
  readonly english: string;
  readonly hindi: string;
}
/** One planted mistake: a general text with one place changed on purpose. */
export interface Planted {
  readonly key: string;
  readonly language: ContentLanguage;
  readonly from: string;
  readonly to: string;
}

export const MADE_UP_BIRTHS: readonly string[] = Array.from({ length: 12 }, (_, i) => `R${i + 1}`);
export const WORD_LIST = "words.names";
export const MAX_STATEMENTS_ASKED = 6;
export const MAX_PAIRS_ASKED = 8;
const HELLO = "A house is one of twelve areas of life.";

const refuse = (why: string): never => {
  throw new AppError("invalid", `Prompt refused: ${why}`, "prompt_refused");
};

export function parsePromptFile(value: unknown): PromptFile {
  if (!isPlainObject(value)) return refuse("no prompt file");
  const { schema, task, version, instructions } = value;
  const isRight =
    Object.keys(value).length === 4 &&
    schema === 1 &&
    (TASKS as readonly unknown[]).includes(task) &&
    Number.isSafeInteger(version) &&
    Number(version) >= 1 &&
    Array.isArray(instructions) &&
    instructions.length > 0 &&
    instructions.every((line) => typeof line === "string" && line.trim() !== "");
  return isRight ? (value as unknown as PromptFile) : refuse("wrong form of a prompt file");
}

const DIGITS_HI = /[०-९]/gu;
const MONTHS =
  "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec|" +
  "जनवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|अक्तूबर|नवंबर|दिसंबर";
/** Nothing of this belongs in a general text, so a hit means that something went wrong. */
const PERSONAL: readonly (readonly [string, RegExp])[] = [
  ["email", /@/u],
  ["link", /:\/\/|\bwww\./iu],
  ["long_number", /\d{4,}|(?:\d{2,}[ -]){2,}\d{2,}|(?:\d[ -]){4,}\d/u],
  ["date", /\d{1,4}\s*[-/]\s*\d{1,2}|\d{1,2}\.\d{1,2}\.\d{2}/u],
  ["month", new RegExp(`\\d(?:st|nd|rd|th)?[\\s,.]+(?:${MONTHS})(?![\\p{L}\\p{M}])`, "iu")],
  ["month", new RegExp(`(?<![\\p{L}\\p{M}])(?:${MONTHS})[\\s,.]+\\d`, "iu")],
  ["time", /\d{1,2}\s*:\s*\d{2}|\b\d{1,2}\s*(?:[ap]\.?m\b|o['’]clock|बजे|बजकर)/iu],
  ["degree", /\d+\.\d+|°/u],
  // Row IDs of ours, such as an order or a customer.
  ["row_id", /\b[a-z]{2,4}_[a-z0-9]{8,}/iu],
];
export function personalIn(text: string): readonly string[] {
  const plain = text
    .normalize("NFC")
    .replace(DIGITS_HI, (digit) => String(digit.charCodeAt(0) - 0x0966));
  return [...new Set(PERSONAL.filter(([, sign]) => sign.test(plain)).map(([name]) => name))];
}

const text = { type: "string" } as const;
const strict = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const list = (items: unknown) => ({ type: "array", items });
export const FINDING_KINDS = [
  "meaning_differs",
  "lost_not",
  "lost_caution",
  "wrong_word",
  "grammar",
  "unclear",
  "promise_or_fear",
] as const;
const ANSWER_SCHEMAS: Readonly<Record<Task, Readonly<Record<string, unknown>>>> = {
  hello: strict({ schema: { type: "integer" }, task: text, understood: { type: "boolean" } }),
  chapter: strict({
    schema: { type: "integer" },
    task: text,
    language: text,
    sentences: list(strict({ text, uses: list(text) })),
  }),
  second_reading: strict({
    schema: { type: "integer" },
    task: text,
    findings: list(
      strict({
        text,
        kind: { type: "string", enum: FINDING_KINDS },
        english: text,
        hindi: text,
        why: text,
      }),
    ),
  }),
};

export interface Prompts {
  hello(model: string): AiRequest;
  chapter(input: {
    readonly model: string;
    readonly language: ContentLanguage;
    readonly birth: string;
    readonly chapter: ReportChapter;
    /** The texts that this made-up birth leads to. */
    readonly keys: readonly string[];
  }): { readonly request: AiRequest; readonly given: readonly Given[] };
  secondReading(input: {
    readonly model: string;
    readonly keys: readonly string[];
    /** With the mistakes of the fixed file. */
    readonly isPlanted?: boolean;
  }): { readonly request: AiRequest; readonly given: readonly GivenPair[] };
}

export function createPrompts(
  library: Library,
  files: Readonly<Record<Task, PromptFile>>,
  mistakes: readonly Planted[],
): Prompts {
  for (const task of TASKS) {
    if (parsePromptFile(files[task]).task !== task) refuse("a prompt file under another name");
  }
  const textOf = (key: string, language: ContentLanguage): string => {
    if (!Object.hasOwn(library.texts, key)) return refuse("not a general text");
    return library.texts[key]![language];
  };
  const wordsIn = (texts: readonly string[], language: ContentLanguage) =>
    Object.values(library.words[language]).filter((word) =>
      texts.some((t) => t.toLowerCase().includes(word.toLowerCase())),
    );

  function build(model: string, task: Task, input: Readonly<Record<string, unknown>>): AiRequest {
    if (!isFreeModel(model)) return refuse("not a free model");
    const request = {
      model: model as FreeModel,
      instructions: files[task].instructions.join("\n"),
      input: JSON.stringify({ task, ...input }),
      answerSchema: ANSWER_SCHEMAS[task],
    };
    const all = `${request.instructions}\n${request.input}`;
    if (all.length > MAX_REQUEST_CHARACTERS) return refuse("too long");
    const [found] = personalIn(all);
    return found ? refuse(`looks personal (${found})`) : Object.freeze(request);
  }
  const once = (keys: readonly string[], most: number) => {
    if (keys.length < 1 || keys.length > most) refuse("too few or too many texts");
    if (new Set(keys).size !== keys.length) refuse("a text twice");
  };

  return {
    hello: (model) => build(model, "hello", { sentence: HELLO }),
    chapter({ model, language, birth, chapter, keys }) {
      if (!MADE_UP_BIRTHS.includes(birth)) refuse("not a made-up birth");
      if (!(REPORT_CHAPTERS as readonly string[]).includes(chapter)) refuse("no such chapter");
      once(keys, MAX_STATEMENTS_ASKED);
      const given = keys.map((key, at): Given => {
        // Statements only, and none about a period: those carry months.
        if (!/^(?:dhan|care|keep|work|home)\./u.test(key)) refuse("not a statement for a chapter");
        return { id: `S${at + 1}`, text: textOf(key, language) };
      });
      const texts = given.map((g) => g.text);
      const request = build(model, "chapter", {
        language,
        chapter: textOf(`title.${chapter}`, language),
        statements: given,
        words: wordsIn(texts, language),
      });
      return { request, given };
    },
    secondReading({ model, keys, isPlanted = false }) {
      once(keys, MAX_PAIRS_ASKED);
      const planted = isPlanted ? mistakes : [];
      const given = keys.map((key, at): GivenPair => {
        const says = (language: ContentLanguage) => {
          const own =
            key === WORD_LIST
              ? Object.values(library.words[language]).join(", ")
              : textOf(key, language);
          return planted
            .filter((p) => p.key === key && p.language === language)
            .reduce((now, { from, to }) => {
              if (now.split(from).length !== 2) refuse("a planted mistake does not fit its text");
              return now.replace(from, () => to);
            }, own);
        };
        return { id: `T${at + 1}`, key, english: says("en"), hindi: says("hi") };
      });
      const request = build(model, "second_reading", {
        texts: given.map(({ id, english, hindi }) => ({ id, english, hindi })),
      });
      return { request, given };
    },
  };
}
