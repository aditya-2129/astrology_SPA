/** Fills the approved texts of one language. Every sentence of a report comes through here. */
import {
  AppError,
  contentRef,
  type ContentLanguage,
  type ContentRelease,
  type ReleasedText,
  type TextRef,
} from "@arthaveda/core";

export const refOfText = (text: ReleasedText) => contentRef(text.key, text.language, text.version);

/** A day, with the earliest and the latest it can be. */
export interface When {
  readonly date: string;
  readonly earliest: string;
  readonly latest: string;
}

const monthNumber = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
/** Narrow enough to name one month, or two that follow each other. */
export const isNear = ({ earliest, latest }: When) =>
  monthNumber(latest) - monthNumber(earliest) <= 1;

export type Words = ReturnType<typeof createWords>;

export function createWords(
  content: ContentRelease,
  withdrawn: ReadonlySet<string>,
  language: ContentLanguage,
) {
  const texts = new Map(
    content.texts
      .filter((text) => text.language === language && !withdrawn.has(refOfText(text)))
      .map((text) => [text.key, text]),
  );
  const refTo = (key: string, fill: Readonly<Record<string, string | number>> = {}): TextRef => {
    const found = texts.get(key);
    if (!found) throw new AppError("invalid", "A text is missing");
    const { version, checksum, definition } = found;
    if (definition.kind === "glossary") throw new AppError("invalid", "Not a sentence");
    const text = definition.text.replace(/\{([a-z]+)\}/gu, (_, blank: string) => {
      const word = Object.hasOwn(fill, blank) ? fill[blank] : undefined;
      if (word === undefined) throw new AppError("invalid", "A blank was not filled");
      return String(word);
    });
    return { key, language, version, checksum, text };
  };
  const from = (list: string, key: string): string => {
    const glossary = texts.get(list)?.definition;
    const found = glossary?.kind === "glossary" ? glossary.words[key] : undefined;
    if (found === undefined) throw new AppError("invalid", "A word is missing in the glossary");
    return found;
  };
  const word = (key: string) => from("words.names", key);
  const month = (day: string) => `${word(`month.${Number(day.slice(5, 7))}`)} ${day.slice(0, 4)}`;
  /** A month, two neighbours, or only years when the birth time leaves more open. */
  const monthOf = (when: When): string => {
    const say = isNear(when) ? month : (day: string) => day.slice(0, 4);
    const [first, last] = [say(when.earliest), say(when.latest)];
    return first === last ? first : `${first} ${word("word.or")} ${last}`;
  };
  /** The first letter, for the start of a line. Hindi letters stay as they are. */
  const start = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  return {
    texts,
    refTo,
    word,
    houseNames: () => texts.get("words.houses")?.definition,
    label: (key: string) => from("words.report", key),
    has: (key: string) => texts.has(key),
    month,
    monthOf,
    start,
    day: (iso: string) => `${Number(iso.slice(8, 10))} ${month(iso)}`,
    joined: (list: readonly string[]) =>
      list.length < 2
        ? list.join("")
        : `${list.slice(0, -1).join(", ")} ${from("words.report", "word.and")} ${list.at(-1)}`,
  };
}
