/** Reads what a model wrote. It is data from a stranger: exact fields, fixed sizes, nothing run. */
import { isPlainObject, type ContentLanguage } from "@arthaveda/core";
import { MAX_ANSWER_CHARACTERS } from "./contract.ts";
import { FINDING_KINDS, type GivenPair } from "./prompt.ts";

export const MAX_SENTENCES = 12;
export const MAX_SENTENCE_CHARACTERS = 400;
export const MAX_FINDINGS = 20;
const MAX_WHY = 300;

export interface WrittenSentence {
  readonly text: string;
  readonly uses: readonly string[];
}
export interface ReadingFinding {
  readonly key: string;
  readonly kind: (typeof FINDING_KINDS)[number];
  readonly english: string;
  readonly hindi: string;
  readonly why: string;
}

/** No reason in words: whatever was wrong with the form, the whole answer is refused. */
function fields(value: unknown, names: readonly string[]): Record<string, unknown> | null {
  if (!isPlainObject(value)) return null;
  const own = Object.keys(value);
  return own.length === names.length && names.every((name) => Object.hasOwn(value, name))
    ? value
    : null;
}
function parsed(raw: string): unknown {
  if (raw.length > MAX_ANSWER_CHARACTERS) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/u;
const isLine = (value: unknown, most: number, least = 1): value is string =>
  typeof value === "string" && value.length >= least && value.length <= most && !UNSEEN.test(value);

export function readHello(raw: string): boolean {
  const answer = fields(parsed(raw), ["schema", "task", "understood"]);
  return answer?.schema === 1 && answer.task === "hello" && answer.understood === true;
}

export function readChapter(
  raw: string,
  language: ContentLanguage,
): readonly WrittenSentence[] | null {
  const answer = fields(parsed(raw), ["schema", "task", "language", "sentences"]);
  if (!answer || answer.schema !== 1 || answer.task !== "chapter") return null;
  if (answer.language !== language || !Array.isArray(answer.sentences)) return null;
  if (answer.sentences.length < 1 || answer.sentences.length > MAX_SENTENCES) return null;
  const sentences: WrittenSentence[] = [];
  for (const entry of answer.sentences) {
    const sentence = fields(entry, ["text", "uses"]);
    if (!sentence || !isLine(sentence.text, MAX_SENTENCE_CHARACTERS)) return null;
    if (!Array.isArray(sentence.uses) || !sentence.uses.every((id) => isLine(id, 3))) return null;
    sentences.push({ text: sentence.text, uses: sentence.uses });
  }
  return sentences;
}

/** `dropped` counts findings that quote what was never sent. They are not shown to anybody. */
export function readFindings(
  raw: string,
  given: readonly GivenPair[],
): { readonly findings: readonly ReadingFinding[]; readonly dropped: number } | null {
  const answer = fields(parsed(raw), ["schema", "task", "findings"]);
  if (!answer || answer.schema !== 1 || answer.task !== "second_reading") return null;
  if (!Array.isArray(answer.findings) || answer.findings.length > MAX_FINDINGS) return null;
  const findings: ReadingFinding[] = [];
  let dropped = 0;
  for (const entry of answer.findings) {
    const found = fields(entry, ["text", "kind", "english", "hindi", "why"]);
    if (!found || !(FINDING_KINDS as readonly unknown[]).includes(found.kind)) return null;
    const { english, hindi, why } = found;
    if (!isLine(english, 700, 0) || !isLine(hindi, 700, 0) || typeof why !== "string") return null;
    const pair = given.find((g) => g.id === found.text);
    const isQuoted =
      pair !== undefined &&
      `${english}${hindi}`.trim() !== "" &&
      pair.english.includes(english) &&
      pair.hindi.includes(hindi);
    if (!isQuoted || !isLine(why, MAX_WHY)) dropped += 1;
    else
      findings.push({
        key: pair.key,
        kind: found.kind as ReadingFinding["kind"],
        english,
        hindi,
        why,
      });
  }
  return { findings, dropped };
}
