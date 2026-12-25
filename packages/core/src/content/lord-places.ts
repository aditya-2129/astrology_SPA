/**
 * What the 144 verses of BPHS 24 say about five matters, for the lord of each house in each house.
 * It decides one thing only: when a planet rules two houses and its two verses say opposite things
 * about the same matter, both are void (24.146-147). No report shows this table.
 *
 * Read in Sanskrit on 25 December 2026. Where a verse sets a condition or can be read in two ways,
 * the difficult side is noted too, because saying less is the safer mistake. Not listed: a verse
 * that speaks of none of the five.
 */
import type { RuleDefinition } from "./rules.ts";

export const MATTERS = ["money", "property", "work", "fortune", "spending"] as const;
export type Matter = (typeof MATTERS)[number];
type Sign = "+" | "-";
type Row = Readonly<Record<number, string>>;

const ROWS: Readonly<Record<number, Row>> = {
  1: {
    2: "money+",
    3: "money+",
    9: "money+ fortune+",
    10: "money+ work+",
    11: "money+ work+",
    12: "spending-",
  },
  2: {
    1: "money+",
    2: "money+",
    4: "money+",
    5: "money+",
    6: "money-",
    8: "money+ property+",
    9: "money+",
    10: "money+",
    11: "money+ work+",
    12: "money-",
  },
  3: {
    1: "money+",
    2: "work-",
    3: "money+",
    4: "money+",
    6: "money+",
    8: "work-",
    9: "fortune+",
    10: "money+",
    11: "money+ work+",
    12: "spending- fortune+",
  },
  4: {
    1: "property+",
    2: "money+",
    3: "money+",
    4: "money+ work+",
    5: "money+",
    7: "money-",
    8: "property-",
    9: "fortune+",
    10: "work+",
    12: "property-",
  },
  5: { 2: "money+ work+", 4: "money+ work+", 10: "work+", 11: "money+" },
  6: {
    1: "money+ work+",
    2: "work+",
    4: "money+",
    5: "money-",
    7: "money+ work+",
    10: "work+",
    11: "money+",
    12: "spending-",
  },
  7: { 2: "money+", 5: "money+", 10: "money+", 11: "money+", 12: "money- spending-" },
  8: {
    2: "money-",
    4: "property-",
    5: "money+",
    7: "money- work-",
    10: "work-",
    11: "money-",
    12: "spending-",
  },
  9: {
    1: "fortune+ work+",
    2: "money+",
    3: "money+",
    4: "money+ property+",
    5: "fortune+",
    6: "fortune-",
    7: "work+",
    8: "fortune-",
    9: "fortune+",
    10: "work+",
    11: "money+",
    12: "fortune- money- spending+",
  },
  10: {
    1: "work+ money+",
    2: "money+ work+",
    4: "money+ property+",
    5: "money+",
    6: "money-",
    8: "work-",
    9: "work+ money+",
    10: "work+",
    11: "money+",
    12: "spending-",
  },
  11: {
    1: "money+",
    2: "money+",
    3: "money+ work+",
    4: "money+ property+",
    7: "money+",
    8: "work-",
    9: "money+ fortune+ work+",
    10: "work+",
    11: "money+ work+",
    12: "spending+",
  },
  12: {
    1: "spending- money-",
    2: "spending+",
    4: "property-",
    7: "spending-",
    8: "money+",
    10: "spending-",
    11: "money-",
    12: "spending-",
  },
};

/** What the verse says, by matter. Empty: it speaks of none of the five. */
export function mattersOf(lord: number, house: number): ReadonlyMap<Matter, Sign> {
  const found = ROWS[lord]?.[house]?.split(" ") ?? [];
  return new Map(found.map((word) => [word.slice(0, -1) as Matter, word.slice(-1) as Sign]));
}

export const verseOfPlace = (lord: number, house: number) => (lord - 1) * 12 + house;

/** The matters on which the verses of two lords in one house say opposite things. */
export function opposedMatters(lord: number, other: number, house: number): readonly Matter[] {
  const theirs = mattersOf(other, house);
  return [...mattersOf(lord, house)]
    .filter(([matter, sign]) => theirs.has(matter) && theirs.get(matter) !== sign)
    .map(([matter]) => matter);
}

/** The lords whose places a rule reads from BPHS 24, with the house of each verse. */
export function placesOf(
  rule: Pick<RuleDefinition, "sources">,
): readonly { readonly lord: number; readonly house: number }[] {
  return rule.sources
    .filter((source) => source.work === "bphs")
    .flatMap((source) => source.verses)
    .flatMap((verse) => {
      const at = Number(/^24\.(\d{1,3})$/.exec(verse)?.[1] ?? 0);
      if (at < 1 || at > 144) return [];
      return [{ lord: Math.floor((at - 1) / 12) + 1, house: ((at - 1) % 12) + 1 }];
    });
}
