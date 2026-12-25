/** A rule's condition in plain English, for the person who approves it. */
import type { Condition, Dignity, RuleTest } from "./rules.ts";

const name = (word: string) => word[0]!.toUpperCase() + word.slice(1);
const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;
const GROUPS: Readonly<Record<string, string>> = {
  benefic: "a helpful planet (Jupiter, Venus, or Mercury when no harsh planet is with it)",
  malefic: "a harsh planet (Sun, Mars, Saturn, Rahu or Ketu)",
  star_planet: "one of Mars, Mercury, Jupiter, Venus and Saturn",
};
const planet = (who: string) =>
  who.startsWith("lord:")
    ? `the lord of the ${ordinal(Number(who.slice(5)))} house`
    : (GROUPS[who] ?? name(who));
const DIGNITY: Readonly<Record<Dignity, string>> = {
  own: "its own sign",
  exalted: "its highest sign",
  debilitated: "its lowest sign",
  enemy: "the sign of a natural enemy",
  own_d9: "its own sign in the D9 chart",
};
const either = (words: readonly string[]) =>
  words.length < 2 ? words.join() : `${words.slice(0, -1).join(", ")} or ${words.at(-1)}`;

function describeTest(test: RuleTest): string {
  switch (test.test) {
    case "is_planet":
      return `${planet(test.who)} is ${either(test.is.map(name))}`;
    case "in_house":
      return `${planet(test.who)} is in house ${either(test.houses.map(String))}`;
    case "in_house_from":
      return `${planet(test.who)} is in sign ${either(test.houses.map(String))} counted from ${planet(test.from)}`;
    case "dignity":
      return `${planet(test.who)} is in ${either(test.in.map((d) => DIGNITY[d]))}`;
    case "with":
      return `${planet(test.who)} is in one sign with ${planet(test.other)}`;
    case "aspected_by":
      return `${planet(test.who)} is looked at by ${planet(test.by)}`;
    case "strong":
      return `${planet(test.who)} is strong by its measured strength`;
    case "points_compare":
      return `the ${ordinal(test.more)} house has more points than the ${ordinal(test.than)}`;
    case "is_combust":
      return `${planet(test.who)} is too close to the Sun`;
    case "period_of":
      return `a main period of ${planet(test.who)} falls in the five years`;
    case "d9_lord_is":
      return `in the D9 chart, ${planet(test.who)} is in a sign ruled by ${either(test.is.map(name))}`;
    case "same_sign_d9":
      return `${planet(test.who)} is in the same sign in the birth chart and the D9 chart`;
    case "points_total":
      return `the ${ordinal(test.house)} house has ${test.is === "many" ? "more than 30" : "fewer than 25"} points`;
    case "sub_period":
      return (
        `the planet of a shorter period is in sign ${either(test.houses.map(String))} counted from the planet of its main period` +
        (test.friendly
          ? ", and is no natural enemy of that planet or of the lord of the 1st house (our source names no enemies for Rahu and Ketu, so they count as none)"
          : "")
      );
  }
}

/** Lines with a level, so that a screen can indent them. */
export interface ConditionLine {
  readonly level: number;
  readonly text: string;
}

export function describeCondition(condition: Condition, level = 0): readonly ConditionLine[] {
  if ("test" in condition) return [{ level, text: name(describeTest(condition)) }];
  const [text, parts] =
    "not" in condition
      ? (["Not true:", [condition.not]] as const)
      : "all" in condition
        ? (["All of these:", condition.all] as const)
        : (["At least one of these:", condition.any] as const);
  return [{ level, text }, ...parts.flatMap((part) => describeCondition(part, level + 1))];
}
