/**
 * Whether the PDF says what the report says. Spaces and line ends do not count, because a PDF does
 * not keep them. Everything else does: each piece has to follow the one before it, and between two
 * pieces only what the design itself adds may stand.
 */
import { piecesOf, type PdfData } from "./data.ts";

/** Without spaces and joiners. A reader marks a hyphen at the end of a line with U+FFFE. */
export const squeeze = (text: string) =>
  text
    .normalize("NFC")
    .replace(/\uFFFE/gu, "-")
    .replace(/[\s\u00ad\u200b-\u200d\u2060\ufeff]+/gu, "");

/** Drawn between the words by the template: dots, dashes, bullets, and the marks of a list. */
const ADDED = /^[·•:,]*$/u;
/** The name on the cover. */
const BRAND = "ArthaVeda";

/**
 * The drawing, house by house: the number of its sign and who stands there. A reader goes from
 * left to right, so in the left corner fields the planets come before the number.
 */
const drawnChart = ({ firstSign, houses }: NonNullable<PdfData["chart"]>) =>
  new RegExp(
    `^${houses
      .map((house, at) => {
        const sign = ((firstSign - 1 + at) % 12) + 1;
        const names = escape(house.map(squeeze).join(""));
        return names && at >= 2 && at <= 4 ? `(?:${sign}${names}|${names}${sign})` : sign + names;
      })
      .join("")}$`,
    "u",
  );

/** How far back a repeated group of letters may lie. */
const NEARBY = 12;
/** One group: a letter, its marks, and further letters only where they are joined to it. */
const LETTER_GROUP = /^\p{L}(?:\p{M}|(?<=\u094d)\p{L})+$/u;
/**
 * Where a name can end in the text. A PDF keeps the letters of a joined group such as "ड्डू" once
 * for each part it draws, so a reader says the group twice, although the page shows it once. Only
 * that is accepted: one group of joined letters with its marks, again, shortly after it was read.
 * So "सी" may come twice in a name with it, but nothing may be missing, foreign or in another order.
 */
export function endsOf(all: string, from: number, wanted: string): number[] {
  const ends = new Set<number>();
  const seen = new Set<string>();
  const open: (readonly [number, number])[] = [[from, 0]];
  for (let next = open.pop(); next; next = open.pop()) {
    const [at, read] = next;
    if (seen.has(`${at} ${read}`) || at - from > wanted.length * 4) continue;
    seen.add(`${at} ${read}`);
    if (read === wanted.length) ends.add(at);
    else if (all[at] === wanted[read]) open.push([at + 1, read + 1]);
    for (let start = Math.max(0, read - NEARBY); start < read - 1; start += 1) {
      for (let end = start + 2; end <= read; end += 1) {
        const group = wanted.slice(start, end);
        if (!all.startsWith(group, at)) break;
        if (LETTER_GROUP.test(group)) open.push([at + group.length, read]);
      }
    }
  }
  return [...ends].sort((a, b) => a - b);
}

export interface Difference {
  /** Which piece, counted from 0. Never its words. */
  readonly at: number;
  readonly kind: "missing" | "added" | "page_number" | "contents";
}

export function findDifference(data: PdfData, pages: readonly string[]): Difference | null {
  const foot = squeeze(data.foot);
  const bodies: string[] = [];
  for (const [at, page] of pages.entries()) {
    const text = squeeze(page);
    if (at === 0) {
      bodies.push(text);
      continue;
    }
    const end = `${foot}${at + 1}/${pages.length}`;
    if (!text.endsWith(end)) return { at, kind: "page_number" };
    bodies.push(text.slice(0, -end.length));
  }

  // The contents: every title with the page on which its chapter really begins.
  const { chapters } = data.view;
  const contents = squeeze(data.words.contents);
  const listed = new RegExp(
    `^${escape(contents)}${chapters.map(({ title }) => `${escape(squeeze(title))}(\\d+)`).join("")}`,
    "u",
  ).exec(bodies[1] ?? "");
  if (!listed) return { at: 1, kind: "contents" };
  const starts = listed.slice(1).map(Number);
  // A number may only follow the one before it, and the page has to hold the title.
  for (const [at, start] of starts.entries()) {
    const isAfter = at === 0 || start >= starts[at - 1]!;
    const body = start === 2 ? bodies[1]!.slice(listed[0].length) : bodies[start - 1];
    if (!isAfter || !body?.includes(squeeze(chapters[at]!.title))) return { at, kind: "contents" };
  }
  bodies[1] = contents + bodies[1]!.slice(listed[0].length);

  const all = bodies.join("");
  const chart = data.chart && drawnChart(data.chart);
  // A table that goes on over the page shows its head again at the top.
  const heads = new Set(
    chapters.flatMap(({ tables }) => tables.map(({ head }) => squeeze(head.join("")))),
  );
  const tops = new Set<number>();
  bodies.reduce((length, body) => (tops.add(length), length + body.length), 0);
  let from = 0;
  let isChartOpen = chart !== null;
  const pieces = piecesOf(data).map(squeeze);
  const typed = new Set(data.subject.map(([, value]) => squeeze(value)));
  const lastTyped = pieces.indexOf(squeeze(data.words.contents));
  for (const [at, wanted] of pieces.entries()) {
    if (at < lastTyped && typed.has(wanted)) {
      // What the customer typed. The words after it are ours and show where it ends.
      const start = from + /^[·•:,]*/u.exec(all.slice(from))![0].length;
      const end = endsOf(all, start, wanted).find((place) =>
        all
          .slice(place)
          .replace(/^[·•:,]*/u, "")
          .startsWith(pieces[at + 1]!),
      );
      if (end !== undefined) {
        from = end;
        continue;
      }
    }
    const found = all.indexOf(wanted, from);
    if (found < 0) return { at, kind: "missing" };
    const gap = all.slice(from, found);
    if (isChartOpen && chart?.test(gap)) isChartOpen = false;
    else if (!ADDED.test(gap) && gap !== BRAND && !(tops.has(from) && heads.has(gap))) {
      return { at, kind: "added" };
    }
    from = found + wanted.length;
  }
  if (isChartOpen) return { at: -1, kind: "missing" };
  return ADDED.test(all.slice(from)) ? null : { at: -1, kind: "added" };
}

const escape = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
