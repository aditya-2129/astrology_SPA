/** Words and small decisions of the content screens. See docs/phase-09/implementation-plan.md 15. */
import type { ContentCard, ContentOverview, ContentVersion } from "@arthaveda/admin/contract";

export const CHAPTER_NAMES: Record<string, string> = {
  wealth_combinations: "Wealth combinations",
  strengths_weaknesses: "Strengths and points for care",
  keeping_money: "Keeping money",
  income_career: "Work and income",
  property_vehicles: "Home and vehicles",
  dasha_periods: "Planetary periods",
  outlook: "The next five years",
  practices: "Traditional practices",
  around: "Titles and texts around the statements",
};
export const chapterName = (key: string) => CHAPTER_NAMES[key] ?? "Other texts";

const WORKS: Record<string, string> = {
  bphs: "Brihat Parashara Hora Shastra",
  brihat_jataka: "Brihat Jataka",
  phaladeepika: "Phaladeepika",
  yajnavalkya: "Yajnavalkya Smriti",
};
export const sourceText = (sources: ContentVersion["sources"]) =>
  sources.map((s) => `${WORKS[s.work] ?? s.work} ${s.verses.join(", ")}`).join("; ");

const USES: Record<string, string> = {
  "frame.about": "Always, at the very beginning",
  "frame.made_by": "Always, right after the introduction",
  "frame.both_signs": "When helpful and difficult signs stand in one report",
  "frame.none_found": "When no wealth combination was found",
  "frame.border": "Under a statement that a tiny difference could change",
  "frame.rough_time": "When the birth time is not exact",
  "frame.no_period": "When no period rule applies",
  "frame.practices": "Before the practices",
  "frame.not_all_checked": "When some rules could not be checked for this chart",
  "frame.cancelled": "When two old verses about one planet cancel each other",
  "words.houses": "Names of the houses in the table of money houses",
  "words.names": "Names of planets, signs and months inside other texts",
};
/** When a text without a rule is shown. */
export const whenShown = (key: string): string | null =>
  USES[key] ??
  (key.startsWith("title.")
    ? "Title of a chapter in the report"
    : key.startsWith("frame.open_")
      ? "At the start of a chapter, the same for everyone"
      : null);

export const WITHDRAW_NAMES = [
  ["wrong", "It is wrong"],
  ["unclear", "It is unclear"],
  ["unsafe", "It could harm someone"],
  ["no_longer_wanted", "I no longer want it"],
] as const;

const BLANKS: Record<string, string> = {
  planet: "planet",
  period: "main period",
  main: "planet of the main period",
  from: "start month",
  to: "end month",
};
/** Blanks as a person reads them. */
export const readable = (text: string) =>
  text.replace(/\{([a-z]+)\}/g, (_, name: string) => `[${BLANKS[name] ?? name}]`);

export function shareText(share: number | null): string {
  if (share === null) return "Not measured";
  if (share === 0) return "Fewer than 1 of 100 made-up births";
  return `About ${share} of 100 made-up births`;
}

export type CardState = "draft" | "sent_back" | "ai_checked" | "approved" | "live" | "withdrawn";

/** The newest version of the rule, the English and the Hindi text. */
export const newest = (card: ContentCard): ContentVersion[] =>
  [card.rule[0], card.en[0], card.hi[0]].filter((v) => v !== undefined);

/** What a card needs next. The part that is furthest behind decides. */
export function cardState(card: ContentCard): CardState {
  const parts = newest(card);
  if (parts.some((v) => v.status === "withdrawn")) return "withdrawn";
  if (parts.some((v) => v.status === "draft" || !v.isUsable) || !card.en[0] || !card.hi[0])
    return "draft";
  if (parts.some((v) => v.status === "ai_checked" && v.ownerNote)) return "sent_back";
  if (parts.some((v) => v.status === "ai_checked")) return "ai_checked";
  return parts.every((v) => v.isLive) ? "live" : "approved";
}

export const waitingCards = (cards: readonly ContentCard[]) =>
  cards.filter((card) => cardState(card) === "ai_checked");

/**
 * As many whole cards as fit into one approval, so that a rule is always approved together with
 * its two texts.
 */
export function approvalOf(cards: readonly ContentCard[], limit: number) {
  const taken: ContentCard[] = [];
  const items: { id: string; expectedRev: number; checksum: string }[] = [];
  for (const card of cards) {
    const open = newest(card).filter((v) => v.status === "ai_checked");
    if (items.length + open.length > limit) break;
    taken.push(card);
    items.push(...open.map(({ id, rev, checksum }) => ({ id, expectedRev: rev, checksum })));
  }
  return { cards: taken.length, items };
}

/** The next chapter with something to read, starting after this one. */
export function nextChapter(data: ContentOverview, after: string | null): string | null {
  const at = data.chapters.findIndex((chapter) => chapter.key === after);
  const order = [...data.chapters.slice(at + 1), ...data.chapters.slice(0, at + 1)];
  return order.find((c) => c.key !== after && waitingCards(c.cards).length > 0)?.key ?? null;
}

/** `dhan.vasumat/hi` as the start of its sentence. */
export function entryName(data: ContentOverview, name: string): string {
  const [key, language] = name.split("/") as [string, string | undefined];
  const card = data.chapters.flatMap((c) => c.cards).find((c) => c.key === key);
  const start = readable(card?.en[0]?.lines[0]?.text ?? key);
  const short = start.length > 70 ? `${start.slice(0, 67)}...` : start;
  return `${language === "hi" ? "Hindi" : language ? "English" : "Rule"}: ${short}`;
}
