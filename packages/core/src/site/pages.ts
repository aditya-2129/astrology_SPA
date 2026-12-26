/**
 * The words of a public page. A page is a list of sections of known kinds, and each kind has a
 * few text fields. There is no field for HTML, scripts, styles or free addresses, and no kind for
 * ratings or customer voices. See docs/phase-14/implementation-plan.md section 4.
 */
import { digestCanonical } from "../canonical.ts";
import { boolean, fixed, invalid, list, object, oneOf, type Parser } from "../config/validate.ts";
import { rowIdFrom } from "../ids.ts";
import type { PageLanguage } from "../page-language.ts";
import { isNoticeKey, linkTarget, pageTypeOf, type LinkTarget } from "./addresses.ts";
import { PICTURE_KEYS, type PictureKey } from "./pictures.ts";
import { pageText } from "./text.ts";

export const PAGE_LIMITS = Object.freeze({
  sections: 20,
  questions: 40,
  /** Of one page in one language, as it is saved. */
  characters: 24_000,
  /** Rows of all pages of one release, two for each page. */
  rows: 400,
});

/** What the editor shows and what the check accepts come from the same description. */
export type Field =
  | { readonly kind: "text"; readonly max: number; readonly optional?: true }
  | { readonly kind: "lines"; readonly max: number; readonly most: number; readonly least: number }
  | { readonly kind: "choice"; readonly options: readonly string[]; readonly optional?: true }
  | { readonly kind: "link" }
  | { readonly kind: "yes" }
  | {
      readonly kind: "items";
      readonly most: number;
      readonly least: number;
      readonly fields: Readonly<Record<string, Field>>;
    };

const text = (max: number) => ({ kind: "text", max }) as const;
const items = <F extends Readonly<Record<string, Field>>>(most: number, fields: F, least = 1) =>
  ({ kind: "items", most, least, fields }) as const;
const lines = (max: number, most: number, least = 1) =>
  ({ kind: "lines", max, most, least }) as const;
const HEADING = text(120);
const LINK = { label: text(60), to: { kind: "link" } } as const;
/** The parts that a page about a report must have. */
export const SECTION_ROLES = ["inside", "limits", "needs", "delivery"] as const;
const role = { kind: "choice", options: SECTION_ROLES, optional: true } as const;

export const SECTIONS = {
  steps: { heading: HEADING, items: items(6, { title: text(120), text: text(400) }) },
  entries: { role, heading: HEADING, items: items(20, { title: text(120), text: text(400) }) },
  facts: { role, heading: HEADING, items: items(12, { title: text(120), text: text(400) }) },
  points: { role, heading: HEADING, items: lines(300, 20) },
  text: { role, heading: HEADING, paragraphs: lines(1_200, 12), links: items(6, LINK, 0) },
  disclaimer: { heading: HEADING, paragraphs: lines(600, 4) },
  example: {
    heading: HEADING,
    text: text(600),
    label: text(120),
    tag: text(40),
    point: text(600),
    rows: items(4, { title: text(80), text: text(200) }),
  },
  reports: { heading: HEADING, text: text(400) },
  questions: {
    heading: HEADING,
    items: items(PAGE_LIMITS.questions, { question: text(200), answer: text(1_200) }),
    links: items(2, LINK, 0),
  },
  pictures: {
    heading: HEADING,
    items: items(8, { picture: { kind: "choice", options: PICTURE_KEYS }, text: text(200) }),
  },
  contact: { heading: HEADING, complaints: text(120), promise: text(400) },
  notices: { heading: HEADING, text: text(400) },
} as const satisfies Record<string, Readonly<Record<string, Field>>>;
/** The parts around the sections. */
export const PAGE_FIELDS = {
  title: text(110),
  description: text(300),
  heading: HEADING,
  lead: { ...text(400), optional: true },
  links: items(2, LINK, 0),
} as const satisfies Record<string, Field>;
export const REPORT_FIELDS = {
  card: text(300),
  facts: lines(120, 6),
  cover: { kind: "choice", options: PICTURE_KEYS },
  coverText: text(200),
  coverNote: text(200),
  needsBirthTime: { kind: "yes" },
} as const satisfies Record<string, Field>;
export const NOTICE_FIELDS = {
  draft: { ...text(400), optional: true },
  title: text(120),
  sections: items(20, { heading: HEADING, text: text(1_200) }),
  agreement: text(400),
} as const satisfies Record<string, Field>;
export type SectionType = keyof typeof SECTIONS;
export const SECTION_TYPES = Object.keys(SECTIONS) as readonly SectionType[];

export interface PageLink {
  readonly label: string;
  readonly to: LinkTarget;
}
type ValueOf<F> = F extends { kind: "text" }
  ? string
  : F extends { kind: "lines" }
    ? readonly string[]
    : F extends { kind: "link" }
      ? LinkTarget
      : F extends { kind: "choice"; options: readonly (infer O)[] }
        ? O
        : F extends { kind: "items"; fields: infer S }
          ? readonly { readonly [K in keyof S]: ValueOf<S[K]> }[]
          : never;
type OptionalOf<S> = { [K in keyof S]: S[K] extends { optional: true } ? K : never }[keyof S];
type SectionOf<T extends SectionType> = {
  readonly type: T;
} & {
  readonly [K in Exclude<keyof (typeof SECTIONS)[T], OptionalOf<(typeof SECTIONS)[T]>>]: ValueOf<
    (typeof SECTIONS)[T][K]
  >;
} & {
  readonly [K in OptionalOf<(typeof SECTIONS)[T]>]?: ValueOf<(typeof SECTIONS)[T][K]>;
};
export type PageSection = { [T in SectionType]: SectionOf<T> }[SectionType];

export interface PageDefinition {
  readonly schema: 1;
  readonly kind: "page";
  /** For search engines and the tab of the browser. */
  readonly title: string;
  readonly description: string;
  /** On a page about a report this is also its name everywhere else. */
  readonly heading: string;
  /** Always there on the start page and on a page about a report. */
  readonly lead?: string;
  /** Beside the lead of the start page. */
  readonly links: readonly PageLink[];
  /** Only for a page about a report. */
  readonly report?: {
    readonly card: string;
    readonly facts: readonly string[];
    readonly cover: PictureKey;
    readonly coverText: string;
    readonly coverNote: string;
    /** Has to match the published form. */
    readonly needsBirthTime: boolean;
  };
  readonly sections: readonly PageSection[];
}
export interface NoticeDefinition {
  readonly schema: 1;
  readonly kind: "notice";
  /** Says that the text is not final. A release for customers cannot hold it. */
  readonly draft?: string;
  readonly title: string;
  readonly sections: readonly { readonly heading: string; readonly text: string }[];
  readonly agreement: string;
}
export type SitePage = PageDefinition | NoticeDefinition;

function parserOf(field: Field): Parser<unknown> {
  switch (field.kind) {
    case "text":
      return pageText(field.max);
    case "lines":
      return list(pageText(field.max), { min: field.least, max: field.most });
    case "choice":
      return oneOf(field.options);
    case "link":
      return linkTarget;
    case "yes":
      return boolean;
    case "items":
      return list(shapeOf(field.fields), { min: field.least, max: field.most });
  }
}
const parsersOf = <K extends string>(fields: Readonly<Record<K, Field>>) =>
  Object.fromEntries(
    Object.entries<Field>(fields).map(([name, field]) => [name, parserOf(field)]),
  ) as Record<K, Parser<unknown>>;
const shapeOf = (
  fields: Readonly<Record<string, Field>>,
  more: Record<string, Parser<unknown>> = {},
) =>
  object(
    { ...more, ...parsersOf(fields) },
    Object.keys(fields).filter((k) => (fields[k] as { optional?: true }).optional === true),
  );
const SECTION_PARSERS = Object.fromEntries(
  SECTION_TYPES.map((type) => [type, shapeOf(SECTIONS[type], { type: oneOf([type]) })]),
) as Record<SectionType, Parser<unknown>>;

const section: Parser<PageSection> = (value, path) => {
  const type = oneOf(SECTION_TYPES)((value as { type?: unknown } | null)?.type, `${path}.type`);
  return SECTION_PARSERS[type](value, path) as PageSection;
};

const pageShape = object(
  {
    schema: fixed(1),
    kind: oneOf(["page"] as const),
    ...parsersOf(PAGE_FIELDS),
    report: shapeOf(REPORT_FIELDS),
    sections: list(section, { min: 1, max: PAGE_LIMITS.sections }),
  },
  ["lead", "report"],
);
const noticeShape = shapeOf(NOTICE_FIELDS, {
  schema: fixed(1),
  kind: oneOf(["notice"] as const),
});

/** Exactly what may be saved under this key. A mistake is named by its place below `root`. */
export function parseSitePage(key: string, value: unknown, root = key): SitePage {
  const type = pageTypeOf(key);
  if (type === null) return invalid(key, "there is no such page");
  if (JSON.stringify(value)?.length > PAGE_LIMITS.characters) invalid(root, "page is too large");
  if (isNoticeKey(key)) return noticeShape(value, root) as unknown as NoticeDefinition;
  const page = pageShape(value, root) as unknown as PageDefinition;
  if (!page.lead && (type === "landing" || type === "home"))
    invalid(`${root}.lead`, "missing field");
  if (type !== "landing") {
    if (page.report) invalid(`${root}.report`, "only for a page about a report");
    return page;
  }
  if (!page.report) invalid(`${root}.report`, "missing field");
  for (const wanted of SECTION_ROLES) {
    const count = page.sections.filter((s) => "role" in s && s.role === wanted).length;
    if (count !== 1) invalid(`${root}.sections`, `needs exactly one section "${wanted}"`);
  }
  if (page.sections.filter((s) => s.type === "disclaimer").length !== 1) {
    invalid(`${root}.sections`, "needs exactly one disclaimer");
  }
  return page;
}

export const pageRowId = (key: string, language: PageLanguage, version: number) =>
  rowIdFrom("pag_", `page:${key}:${language}:${version}`);

export const pageChecksum = (
  key: string,
  language: PageLanguage,
  version: number,
  definition: SitePage,
) => digestCanonical({ key, language, version, definition });

/** Every text of a page with its place, for the checks that read words. */
export function wordsOf(value: unknown, path = ""): { path: string; text: string }[] {
  if (typeof value === "string") return [{ path, text: value }];
  if (Array.isArray(value)) return value.flatMap((v, at) => wordsOf(v, `${path}[${at}]`));
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, entry]) =>
    NOT_WORDS.has(key) ? [] : wordsOf(entry, path ? `${path}.${key}` : key),
  );
}
/** Choices of the page. They are the same in every language. */
const NOT_WORDS: ReadonlySet<string> = new Set([
  "schema",
  "kind",
  "type",
  "role",
  "to",
  "picture",
  "cover",
  "needsBirthTime",
]);

/** Where two languages of a page differ in more than their words. Null: nowhere. */
export function structureDifference(a: unknown, b: unknown, path = ""): string | null {
  if (typeof a === "string" && typeof b === "string") {
    const name = path.slice(path.lastIndexOf(".") + 1);
    return NOT_WORDS.has(name) && a !== b ? path : null;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return path;
    for (const [at, entry] of a.entries()) {
      const found = structureDifference(entry, b[at], `${path}[${at}]`);
      if (found) return found;
    }
    return null;
  }
  if (typeof a === "object" && typeof b === "object" && a !== null && b !== null) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const place = path ? `${path}.${key}` : key;
      const [left, right] = [a, b] as Record<string, unknown>[];
      if (!Object.hasOwn(a, key) || !Object.hasOwn(b, key)) return place;
      const found = structureDifference(left![key], right![key], place);
      if (found) return found;
    }
    return null;
  }
  return a === b ? null : path;
}

/** Every link of a page with its place. */
export function linksOf(page: SitePage): { path: string; to: LinkTarget }[] {
  if (page.kind === "notice") return [];
  return [
    ...page.links.map(({ to }, at) => ({ path: `links[${at}]`, to })),
    ...page.sections.flatMap((s, at) =>
      "links" in s ? s.links.map(({ to }, i) => ({ path: `sections[${at}].links[${i}]`, to })) : [],
    ),
  ];
}
