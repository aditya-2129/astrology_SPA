/**
 * Works out one condition against the findings of Phase 08. Three answers, never two: what is
 * missing is unknown, and unknown is never "no".
 * See docs/phase-09/implementation-plan.md sections 4 and 5.
 */
import type { CalculationResult, Finding } from "@arthaveda/astrology";
import { SIGNS, SIGN_LORDS } from "@arthaveda/astrology";
import {
  AppError,
  RULE_LIMITS,
  type Condition,
  type ContentPlanet,
  type Dignity,
  type PlanetGroup,
  type RuleTest,
  type Who,
} from "@arthaveda/core";

export type Answer = "yes" | "no" | "unknown";
export interface Outcome {
  readonly answer: Answer;
  /** What decided it. For "unknown": what is missing. */
  readonly findings: readonly string[];
}

/** Counts every test of one report, over all rules and both passes. */
export interface Steps {
  taken: number;
}

const SIGN_NAMES = SIGNS.map((sign) => sign.toLowerCase());
const lordOf = (sign: number) => SIGN_LORDS[SIGNS[sign]!].toLowerCase() as ContentPlanet;
const EXALTED: Readonly<Partial<Record<ContentPlanet, number>>> = {
  sun: 0,
  moon: 1,
  mars: 9,
  mercury: 5,
  jupiter: 3,
  venus: 11,
  saturn: 6,
};
/** Brihat Jataka 2.16-17. The Moon has none. */
const NATURAL_ENEMIES: Readonly<Partial<Record<ContentPlanet, readonly ContentPlanet[]>>> = {
  sun: ["venus", "saturn"],
  moon: [],
  mars: ["mercury"],
  mercury: ["moon"],
  jupiter: ["mercury", "venus"],
  venus: ["sun", "moon"],
  saturn: ["sun", "moon", "mars"],
};
const MALEFIC: readonly ContentPlanet[] = ["sun", "mars", "saturn", "rahu", "ketu"];
const STAR_PLANETS: readonly ContentPlanet[] = ["mars", "mercury", "jupiter", "venus", "saturn"];
/** Whole signs, counted with the planet's own sign as 1. The texts disagree about the nodes. */
const ASPECTS: Readonly<Record<ContentPlanet, readonly number[]>> = {
  sun: [7],
  moon: [7],
  mars: [4, 7, 8],
  mercury: [7],
  jupiter: [5, 7, 9],
  venus: [7],
  saturn: [3, 7, 10],
  rahu: [],
  ketu: [],
};

const merge = (parts: readonly Outcome[]) => [...new Set(parts.flatMap((p) => p.findings))];
const outcome = (answer: Answer, ...findings: readonly string[]): Outcome => ({ answer, findings });

/** "no" as soon as one part is certainly not so, whatever else is missing. */
export function allOf(parts: readonly Outcome[]): Outcome {
  const no = parts.find((p) => p.answer === "no");
  if (no) return no;
  const unknown = parts.filter((p) => p.answer === "unknown");
  return unknown.length > 0
    ? { answer: "unknown", findings: merge(unknown) }
    : { answer: "yes", findings: merge(parts) };
}
export function anyOf(parts: readonly Outcome[]): Outcome {
  const yes = parts.find((p) => p.answer === "yes");
  if (yes) return yes;
  const unknown = parts.filter((p) => p.answer === "unknown");
  return unknown.length > 0
    ? { answer: "unknown", findings: merge(unknown) }
    : { answer: "no", findings: merge(parts) };
}
export const notOf = (part: Outcome): Outcome =>
  part.answer === "unknown"
    ? part
    : { answer: part.answer === "yes" ? "no" : "yes", findings: part.findings };

interface Placed {
  readonly sign: number;
  readonly house: number | null;
}

/**
 * One reading of the chart. `strict` sees only what is certain. Otherwise what stands on a border
 * counts as it was calculated.
 */
export class ChartReader {
  readonly #result: CalculationResult;
  readonly #strict: boolean;
  readonly #steps: Steps;

  constructor(result: CalculationResult, strict: boolean, steps: Steps) {
    this.#result = result;
    this.#strict = strict;
    this.#steps = steps;
  }

  /** Undefined: left out, or not certain enough for this reading. Dates are never read here. */
  #value<T>(id: string): T | undefined {
    const finding: Finding | undefined = Object.hasOwn(this.#result.findings, id)
      ? this.#result.findings[id]
      : undefined;
    if (!finding || finding.certainty === "range") return undefined;
    if (this.#strict && finding.certainty !== "certain") return undefined;
    return finding.value as T;
  }

  #step(): void {
    this.#steps.taken += 1;
    if (this.#steps.taken > RULE_LIMITS.steps) {
      throw new AppError("invalid", "Too many tests for one report", "content_limit");
    }
  }

  #signOf(id: string): number | undefined {
    const sign = this.#value<{ sign: string }>(id)?.sign;
    const at = sign === undefined ? -1 : SIGN_NAMES.indexOf(sign);
    return at < 0 ? undefined : at;
  }

  /** The planet a rule speaks of. A lord needs the ascendant. */
  planetOf(who: Who): { planet?: ContentPlanet; findings: readonly string[] } {
    if (!who.startsWith("lord:")) return { planet: who as ContentPlanet, findings: [] };
    const rising = this.#signOf("d1.ascendant");
    const findings = ["d1.ascendant"];
    return rising === undefined
      ? { findings }
      : { planet: lordOf((rising + Number(who.slice(5)) - 1) % 12), findings };
  }

  /** Where the lord of this house stands, and which other house the same planet rules. */
  lordPlace(lord: number): { house: number; other: number | null } | null {
    const planet = this.planetOf(`lord:${lord}`).planet;
    const house = planet && this.#placed(planet)?.house;
    if (!planet || !house) return null;
    const twelve = Array.from({ length: 12 }, (_, at) => at + 1);
    const other = twelve.find((n) => n !== lord && this.planetOf(`lord:${n}`).planet === planet);
    return { house, other: other ?? null };
  }

  /**
   * The sign of a planet counted from another planet, as PD 20.29 counts a shorter period from its
   * main period, and whether 20.28 speaks against it.
   */
  fromMain(sub: ContentPlanet, main: ContentPlanet): Outcome & { place?: number; foe?: boolean } {
    this.#step();
    const [idA, idB] = [`d1.planet.${main}`, `d1.planet.${sub}`];
    const [from, to] = [this.#signOf(idA), this.#signOf(idB)];
    const { planet: first } = this.planetOf("lord:1");
    if (from === undefined || to === undefined || !first) {
      return outcome("unknown", idA, idB, "d1.ascendant");
    }
    const areFoes = (a: ContentPlanet, b: ContentPlanet) =>
      Boolean(NATURAL_ENEMIES[a]?.includes(b) || NATURAL_ENEMIES[b]?.includes(a));
    return {
      ...outcome("yes", idA, idB, "d1.ascendant"),
      place: ((to - from + 12) % 12) + 1,
      foe: areFoes(sub, main) || areFoes(sub, first),
    };
  }

  #placed(planet: ContentPlanet): Placed | undefined {
    const id = `d1.planet.${planet}`;
    const sign = this.#signOf(id);
    if (sign === undefined) return undefined;
    return { sign, house: this.#value<{ house: number | null }>(id)?.house ?? null };
  }

  /** Runs a test for one planet, or for each planet of a group until one fits. */
  #each(who: Who | PlanetGroup, test: (planet: ContentPlanet) => Outcome): Outcome {
    if (who === "malefic") return anyOf(MALEFIC.map(test));
    if (who === "star_planet") return anyOf(STAR_PLANETS.map(test));
    if (who === "benefic") {
      const alone = notOf(anyOf(MALEFIC.map((other) => this.#with("mercury", other))));
      return anyOf([test("jupiter"), test("venus"), allOf([test("mercury"), alone])]);
    }
    const { planet, findings } = this.planetOf(who);
    if (!planet) return outcome("unknown", ...findings);
    const found = test(planet);
    return found.answer === "unknown"
      ? found
      : { answer: found.answer, findings: [...new Set([...findings, ...found.findings])] };
  }

  /** Compares two signs. Unknown names only what is missing. */
  #pair(a: ContentPlanet, b: ContentPlanet, fits: (from: number, to: number) => boolean): Outcome {
    this.#step();
    const [idA, idB] = [`d1.planet.${a}`, `d1.planet.${b}`];
    const [x, y] = [this.#signOf(idA), this.#signOf(idB)];
    if (x === undefined || y === undefined) {
      return outcome(
        "unknown",
        ...(x === undefined ? [idA] : []),
        ...(y === undefined ? [idB] : []),
      );
    }
    return outcome(fits(x, y) ? "yes" : "no", idA, idB);
  }

  /** A planet is never with itself. */
  #with(a: ContentPlanet, b: ContentPlanet): Outcome {
    return a === b ? outcome("no") : this.#pair(a, b, (x, y) => x === y);
  }

  #dignity(planet: ContentPlanet, wanted: Dignity): Outcome {
    this.#step();
    const id = wanted === "own_d9" ? `d9.planet.${planet}` : `d1.planet.${planet}`;
    const sign = this.#signOf(id);
    const top = EXALTED[planet];
    const enemies = NATURAL_ENEMIES[planet];
    // The texts disagree about the dignities of Rahu and Ketu.
    if (sign === undefined || top === undefined || !enemies) return outcome("unknown", id);
    const fits = {
      own: () => lordOf(sign) === planet,
      own_d9: () => lordOf(sign) === planet,
      exalted: () => sign === top,
      debilitated: () => sign === (top + 6) % 12,
      enemy: () => enemies.includes(lordOf(sign)),
    }[wanted]();
    return outcome(fits ? "yes" : "no", id);
  }

  #pointsOf(house: number): { total?: number; findings: readonly string[] } {
    const rising = this.#signOf("d1.ascendant");
    if (rising === undefined) return { findings: ["d1.ascendant"] };
    const id = `points.sign.${SIGN_NAMES[(rising + house - 1) % 12]!}`;
    const total = this.#value<{ total: number }>(id)?.total;
    return total === undefined ? { findings: [id] } : { total, findings: ["d1.ascendant", id] };
  }

  #test(test: RuleTest): Outcome {
    this.#step();
    switch (test.test) {
      case "is_planet": {
        const { planet, findings } = this.planetOf(test.who);
        if (!planet) return outcome("unknown", ...findings);
        return outcome(test.is.includes(planet) ? "yes" : "no", ...findings);
      }
      case "in_house":
        return this.#each(test.who, (planet) => {
          this.#step();
          const id = `d1.planet.${planet}`;
          const house = this.#placed(planet)?.house;
          if (house === undefined || house === null) return outcome("unknown", id);
          return outcome(test.houses.includes(house) ? "yes" : "no", id);
        });
      case "in_house_from":
        return this.#each(test.from, (from) =>
          this.#each(test.who, (planet) =>
            this.#pair(from, planet, (x, y) => test.houses.includes(((y - x + 12) % 12) + 1)),
          ),
        );
      case "dignity":
        return this.#each(test.who, (planet) =>
          anyOf(test.in.map((wanted) => this.#dignity(planet, wanted))),
        );
      case "with":
        return this.#each(test.who, (a) => this.#each(test.other, (b) => this.#with(a, b)));
      case "aspected_by":
        return this.#each(test.who, (a) =>
          this.#each(test.by, (b) =>
            a === b
              ? outcome("no")
              : this.#pair(b, a, (x, y) => ASPECTS[b].includes(((y - x + 12) % 12) + 1)),
          ),
        );
      case "strong":
        return this.#each(test.who, (planet) => {
          const id = `strength.planet.${planet}`;
          const strong = this.#value<{ isStrong: boolean }>(id)?.isStrong;
          if (strong === undefined) return outcome("unknown", id);
          return outcome(strong ? "yes" : "no", id);
        });
      case "points_compare": {
        const [more, than] = [this.#pointsOf(test.more), this.#pointsOf(test.than)];
        const findings = [...new Set([...more.findings, ...than.findings])];
        if (more.total === undefined || than.total === undefined) {
          const missing = [more, than].filter((p) => p.total === undefined);
          return outcome("unknown", ...new Set(missing.flatMap((p) => p.findings)));
        }
        return outcome(more.total > than.total ? "yes" : "no", ...findings);
      }
      case "is_combust":
        return this.#each(test.who, (planet) => {
          // The Sun cannot be too close to itself, and the nodes have no light.
          if (["sun", "rahu", "ketu"].includes(planet)) return outcome("no");
          const id = `d1.combust.${planet}`;
          const combust = this.#value<boolean>(id);
          return combust === undefined
            ? outcome("unknown", id)
            : outcome(combust ? "yes" : "no", id);
        });
      case "d9_lord_is":
        return this.#each(test.who, (planet) => {
          const id = `d9.planet.${planet}`;
          const sign = this.#signOf(id);
          if (sign === undefined) return outcome("unknown", id);
          return outcome(test.is.includes(lordOf(sign)) ? "yes" : "no", id);
        });
      case "same_sign_d9":
        return this.#each(test.who, (planet) => {
          const [idA, idB] = [`d1.planet.${planet}`, `d9.planet.${planet}`];
          const [a, b] = [this.#signOf(idA), this.#signOf(idB)];
          const missing = [...(a === undefined ? [idA] : []), ...(b === undefined ? [idB] : [])];
          if (missing.length > 0) return outcome("unknown", ...missing);
          return outcome(a === b ? "yes" : "no", idA, idB);
        });
      case "points_total": {
        const { total, findings } = this.#pointsOf(test.house);
        if (total === undefined) return outcome("unknown", ...findings);
        const fits = test.is === "many" ? total > 30 : total < 25;
        return outcome(fits ? "yes" : "no", ...findings);
      }
      case "sub_period":
        // Which shorter periods, and when, is worked out by the caller.
        return outcome("yes");
      case "period_of": {
        // Which period, and when, is worked out by the caller. Here only: whose.
        const { planet, findings } = this.planetOf(test.who);
        return outcome(planet ? "yes" : "unknown", ...findings);
      }
    }
  }

  check(condition: Condition): Outcome {
    if ("test" in condition) return this.#test(condition);
    if ("not" in condition) return notOf(this.check(condition.not));
    return "all" in condition
      ? allOf(condition.all.map((part) => this.check(part)))
      : anyOf(condition.any.map((part) => this.check(part)));
  }
}
