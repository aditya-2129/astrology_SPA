/**
 * What the page editor does with the words of a page: both languages always have the same parts,
 * so one press adds, moves or removes a part in both. The server describes the fields and has the
 * last word on every text. Nothing here is HTML.
 */
import type { SiteField, SitePage } from "@arthaveda/admin/contract";

export type Fields = Readonly<Record<string, SiteField>>;
/** The description of every form, as the server gives it. */
export interface SiteForms {
  readonly page: Fields;
  readonly report: Fields;
  readonly notice: Fields;
  readonly sections: Readonly<Record<string, Fields>>;
}
export type Obj = Readonly<Record<string, unknown>>;
export type Lang = "en" | "hi";
export type Words = Readonly<Record<Lang, Obj>>;
export type Path = readonly (string | number)[];

export const LANGS = ["en", "hi"] as const;
export const LANG_NAMES: Record<Lang, string> = { en: "English", hi: "Hindi" };

export const pathText = (path: Path) =>
  path.reduce<string>(
    (all, part) => (typeof part === "number" ? `${all}[${part}]` : all ? `${all}.${part}` : part),
    "",
  );
/** The ID of a field on the screen. The server names a mistake by the same place. */
export const fieldId = (language: Lang, path: Path) => `f-${language}.${pathText(path)}`;

function setIn(value: unknown, path: Path, next: (now: unknown) => unknown): unknown {
  const [first, ...rest] = path;
  if (first === undefined) return next(value);
  if (Array.isArray(value)) return value.map((v, at) => (at === first ? setIn(v, rest, next) : v));
  const now = value as Obj;
  return { ...now, [first]: setIn(now[first], rest, next) };
}
export const setText = (words: Words, language: Lang, path: Path, text: string): Words => ({
  ...words,
  [language]: setIn(words[language], path, () => text) as Obj,
});
/** Choices, links and the order of parts are the same in both languages. */
export const setBoth = (words: Words, path: Path, next: (now: unknown) => unknown): Words => ({
  en: setIn(words.en, path, next) as Obj,
  hi: setIn(words.hi, path, next) as Obj,
});
const list = (now: unknown) => (now ?? []) as readonly unknown[];
export const addEntry = (words: Words, path: Path, entry: unknown) =>
  setBoth(words, path, (now) => [...list(now), entry]);
export const removeEntry = (words: Words, path: Path, at: number) =>
  setBoth(words, path, (now) => list(now).filter((_, i) => i !== at));
export const moveEntry = (words: Words, path: Path, from: number, to: number) =>
  setBoth(words, path, (now) => {
    const next = [...list(now)];
    const [entry] = next.splice(from, 1);
    next.splice(to, 0, entry);
    return next;
  });

export function emptyValue(field: SiteField): unknown {
  switch (field.kind) {
    case "text":
      return "";
    case "lines":
      return Array.from({ length: Math.max(1, field.least) }, () => "");
    case "choice":
      return field.optional ? "" : field.options[0];
    case "link":
      return "page:questions";
    case "yes":
      return false;
    case "items":
      return Array.from({ length: field.least }, () => emptyEntry(field.fields));
  }
}
export const emptyEntry = (fields: Fields): Obj =>
  Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, emptyValue(field)]));
export const emptySection = (forms: SiteForms, type: string, role = ""): Obj => ({
  type,
  ...emptyEntry(forms.sections[type]!),
  ...(role ? { role } : {}),
});

/** A page about a report needs these five parts, so a new one starts with them. */
const LANDING_PARTS = [
  ["entries", "inside"],
  ["points", "limits"],
  ["facts", "needs"],
  ["text", "delivery"],
  ["disclaimer", ""],
] as const;

export function emptyPage(forms: SiteForms, type: string, isNotice: boolean): Words {
  const page: Obj = isNotice
    ? { schema: 1, kind: "notice", ...emptyEntry(forms.notice) }
    : {
        schema: 1,
        kind: "page",
        ...emptyEntry(forms.page),
        ...(type === "landing" ? { report: emptyEntry(forms.report) } : {}),
        sections:
          type === "landing"
            ? LANDING_PARTS.map(([part, role]) => emptySection(forms, part, role))
            : [emptySection(forms, "text")],
      };
  return { en: page, hi: page };
}
export const wordsOfPage = (words: { readonly en: SitePage; readonly hi: SitePage }): Words =>
  words as unknown as Words;

/** Every group of fields of a page with its place. */
export function groupsOf(forms: SiteForms, page: Obj): { path: Path; fields: Fields }[] {
  if (page.kind === "notice") return [{ path: [], fields: forms.notice }];
  return [
    { path: [], fields: forms.page },
    ...(page.report ? [{ path: ["report"], fields: forms.report }] : []),
    ...list(page.sections).map((section, at) => ({
      path: ["sections", at],
      fields: forms.sections[(section as { type: string }).type]!,
    })),
  ];
}
export const valueAt = (value: unknown, path: Path): unknown =>
  path.reduce<unknown>((now, part) => (now as Obj | undefined)?.[part as string], value);

export interface Leaf {
  readonly path: Path;
  readonly max: number;
  readonly isOptional: boolean;
  readonly en: string;
  readonly hi: string;
}
function leavesOf(fields: Fields, words: Words, path: Path): Leaf[] {
  const at = (language: Lang, place: Path) => valueAt(words[language], place);
  const text = (place: Path, max: number, isOptional = false): Leaf => ({
    path: place,
    max,
    isOptional,
    en: String(at("en", place) ?? ""),
    hi: String(at("hi", place) ?? ""),
  });
  return Object.entries(fields).flatMap(([name, field]): Leaf[] => {
    const place = [...path, name];
    if (field.kind === "text") return [text(place, field.max, field.optional)];
    if (field.kind === "lines") {
      return list(at("en", place)).map((_, i) => text([...place, i], field.max));
    }
    if (field.kind === "items") {
      return list(at("en", place)).flatMap((_, i) => leavesOf(field.fields, words, [...place, i]));
    }
    return [];
  });
}
/** Every text of the page in both languages, in the order of the page. */
export const textsOf = (forms: SiteForms, words: Words): Leaf[] =>
  groupsOf(forms, words.en).flatMap(({ path, fields }) => leavesOf(fields, words, path));

/** Everything of a page that is chosen and not written. It is the same in both languages. */
export function choicesOf(forms: SiteForms, { en }: Words): { name: string; value: string }[] {
  const read = (fields: Fields, path: Path): { name: string; value: string }[] =>
    Object.entries(fields).flatMap(([name, field]) => {
      const place = [...path, name];
      const now = valueAt(en, place);
      if (field.kind === "items") {
        return list(now).flatMap((_, i) => read(field.fields, [...place, i]));
      }
      if (field.kind === "text" || field.kind === "lines" || now === undefined) return [];
      const value = typeof now === "boolean" ? (now ? "Yes" : "No") : choiceName(String(now));
      return [{ name: placeName(fieldId("en", place).slice(5)), value }];
    });
  const kinds = list(en.sections).map((section, at) => ({
    name: `part ${at + 1}`,
    value: SECTION_NAMES[(section as { type: string }).type]!,
  }));
  return [...groupsOf(forms, en).flatMap(({ path, fields }) => read(fields, path)), ...kinds];
}

/** What is wrong with each field, before the server looks at it. */
export function mistakesIn(forms: SiteForms, words: Words): Record<string, string> {
  const out: Record<string, string> = {};
  for (const leaf of textsOf(forms, words)) {
    for (const language of LANGS) {
      const text = leaf[language].trim();
      const other = leaf[language === "en" ? "hi" : "en"].trim();
      const id = fieldId(language, leaf.path);
      if (text.length > leaf.max) {
        out[id] = `Use ${leaf.max} characters or fewer. You have ${text.length}.`;
      } else if (!text && !leaf.isOptional) out[id] = "Write this text.";
      else if (!text && other) out[id] = "Write it in both languages, or in neither.";
    }
  }
  return out;
}

function cleanObject(fields: Fields, value: Obj): Obj {
  const out: Record<string, unknown> = { ...value };
  for (const [name, field] of Object.entries(fields)) {
    const now = value[name];
    if (field.kind === "text") {
      const text = String(now ?? "").trim();
      if (text || !field.optional) out[name] = text;
      else delete out[name];
    } else if (field.kind === "lines") out[name] = list(now).map((line) => String(line).trim());
    else if (field.kind === "items") {
      out[name] = list(now).map((entry) => cleanObject(field.fields, entry as Obj));
    } else if (field.kind === "choice" && field.optional && !now) delete out[name];
  }
  return out;
}
/** Exactly what is sent: no spaces at the ends, and nothing for an optional field without text. */
export function wordsToSend(forms: SiteForms, words: Words): Words {
  const clean = (page: Obj) =>
    groupsOf(forms, page).reduce<Obj>(
      (now, { path, fields }) =>
        setIn(now, path, (part) => cleanObject(fields, part as Obj)) as Obj,
      page,
    );
  return { en: clean(words.en), hi: clean(words.hi) };
}

/** Texts that only one of two versions has, for one language. */
export function changedTexts(forms: SiteForms, before: Words, after: Words, language: Lang) {
  const read = (words: Words) => textsOf(forms, words).map((leaf) => leaf[language].trim());
  const [old, now] = [read(before), read(after)];
  const only = (texts: string[], others: string[]) => [
    ...new Set(texts.filter((text) => text && !others.includes(text))),
  ];
  return { added: only(now, old), gone: only(old, now) };
}

export const SECTION_NAMES: Record<string, string> = {
  steps: "Steps, one after the other",
  entries: "List with headings",
  facts: "Facts, name and answer",
  points: "List of points",
  text: "Text",
  disclaimer: "Disclaimer",
  example: "Example from a report",
  reports: "All reports for sale",
  questions: "Questions and answers",
  pictures: "Pictures from the sample",
  contact: "Contact details",
  notices: "The notices in full",
};
const CHOICE_NAMES: Record<string, string> = {
  "": "No fixed job",
  inside: "What is in the report",
  limits: "What the report can't do",
  needs: "What we need from the customer",
  delivery: "How the report arrives",
  "dhan_yog.cover": "Dhan Yog sample, first page",
  "dhan_yog.short": "Dhan Yog sample, short answer",
  "dhan_yog.chart": "Dhan Yog sample, birth chart",
};
export const choiceName = (value: string) => CHOICE_NAMES[value] ?? value;

const NAMES: Record<string, string> = {
  description: "Short description for search results",
  lead: "First sentences",
  links: "Links",
  card: "Short text in the list of reports",
  facts: "Short facts under the name",
  cover: "Picture",
  coverText: "What the picture shows, for people who can't see it",
  coverNote: "Text under the picture",
  needsBirthTime: "The order form needs the exact birth time",
  role: "Job of this part",
  heading: "Heading",
  items: "Entries",
  title: "Title",
  text: "Text",
  paragraphs: "Paragraphs",
  label: "Words of the link",
  to: "Leads to",
  tag: "Small sign",
  point: "Point",
  rows: "Rows",
  question: "Question",
  answer: "Answer",
  picture: "Picture",
  complaints: "Heading for complaints",
  promise: "What we promise about complaints",
  draft: "Note that this text is not final",
  sections: "Parts",
  agreement: "Sentence the customer agrees to",
};
/** The name of a field. At the top of a page the same word can mean something else. */
export function fieldName(path: Path): string {
  const texts = path.filter((part) => typeof part === "string");
  const name = texts.at(-1)!;
  if (texts.length === 1) {
    if (name === "title") return "Title in the browser tab and in search results";
    if (name === "heading") return "Name at the top of the page";
  }
  if (name === "label" && texts.length === 2 && texts[0] === "sections") return "Label";
  return NAMES[name] ?? name;
}
/** "Part 3, entry 2", from a place that the server names. */
export function placeName(path: string): string {
  const parts = [...path.matchAll(/([a-zA-Z]+)(?:\[(\d+)\])?/g)].map(([, name, at]) =>
    at === undefined
      ? (NAMES[name!] ?? name!).toLowerCase()
      : `${name === "sections" ? "part" : "entry"} ${Number(at) + 1}`,
  );
  return parts.join(", ");
}

export interface LinkOption {
  readonly value: string;
  readonly name: string;
}
/** Everything a link can lead to. A free address is not possible. */
export function linkOptions(
  pages: readonly { readonly key: string; readonly type: string; readonly isNotice: boolean }[],
  topics: readonly { readonly slug: string; readonly name: string }[],
  nameOf: (key: string) => string,
): LinkOption[] {
  const reports = pages.filter((p) => p.type === "landing").map((p) => p.key.slice(7));
  return [
    ...pages
      .filter((p) => p.type !== "landing" && !p.isNotice)
      .map((p) => ({ value: `page:${p.key}`, name: nameOf(p.key) })),
    ...reports.flatMap((slug) => [
      { value: `report:${slug}`, name: `Report ${slug}` },
      { value: `sample:${slug}`, name: `Sample of ${slug}` },
      { value: `order:${slug}`, name: `Order ${slug}` },
    ]),
    ...topics.map(({ slug, name }) => ({ value: `topic:${slug}`, name: `Category ${name}` })),
    { value: "account", name: "Customer account" },
    { value: "sign-in", name: "Customer sign-in" },
  ];
}
