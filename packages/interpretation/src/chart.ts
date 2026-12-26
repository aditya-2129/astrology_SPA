/** Facts of the chart as lines and tables: no meaning, only where something stands. */
import type { CalculationResult, FindingValue } from "@arthaveda/astrology";
import { SIGNS, SIGN_LORDS, type Sign } from "@arthaveda/astrology";
import { MONEY_HOUSES, type ChartRow, type HouseRow } from "@arthaveda/core";
import type { Words } from "./words.ts";

export function chartRows(result: CalculationResult, { word, start }: Words): ChartRow[] {
  return Object.entries(result.findings).flatMap(([finding, { value, certainty }]) => {
    const planet = /^d1\.planet\.([a-z]+)$/.exec(finding)?.[1];
    if (!planet && finding !== "d1.ascendant") return [];
    const { sign, house } = value as { sign: string; house?: number | null };
    return [
      {
        finding,
        label: start(word(planet ? `planet.${planet}` : "word.ascendant")),
        sign: word(`sign.${sign}`),
        signNumber: SIGNS.findIndex((name) => name.toLowerCase() === sign) + 1,
        house: planet ? (house ?? null) : 1,
        isOnBorder: certainty !== "certain",
      },
    ];
  });
}

/** The houses that speak of money, with their sign, its lord and where that planet stands. */
export function houseRows(
  result: CalculationResult,
  { word, start, houseNames }: Words,
): HouseRow[] {
  const rising = result.findings["d1.ascendant"];
  const names = houseNames();
  if (!rising || names?.kind !== "glossary") return [];
  const low = SIGNS.map((sign) => sign.toLowerCase());
  const first = low.indexOf((rising.value as { sign: string }).sign);
  if (first < 0) return [];
  return MONEY_HOUSES.flatMap((house) => {
    const sign: Sign = SIGNS[(first + house - 1) % 12]!;
    const lord = SIGN_LORDS[sign].toLowerCase();
    const place = result.findings[`d1.planet.${lord}`];
    const standsIn = (place?.value as { house?: number | null } | undefined)?.house;
    if (!place || !standsIn) return [];
    return [
      {
        house,
        name: start(names.words[`house.${house}`]!),
        sign: word(`sign.${sign.toLowerCase()}`),
        lord: start(word(`planet.${lord}`)),
        standsIn,
        isOnBorder: rising.certainty !== "certain" || place.certainty !== "certain",
      },
    ];
  });
}

/** One finding in the reader's words, for "In your chart". Null: the heading says it already. */
export function factOf(finding: string, value: FindingValue, words: Words): string | null {
  const { word, label, start } = words;
  const planet = (key: string) => start(word(`planet.${key}`));
  const [area, kind, key] = finding.split(".") as [string, string, string];
  const { sign, house, total, isStrong } = Object(value) as {
    sign?: string;
    house?: number | null;
    total?: number;
    isStrong?: boolean;
  };
  switch (`${area}.${kind}`) {
    case "d1.ascendant":
      return `${start(word("word.ascendant"))}: ${word(`sign.${sign}`)}`;
    case "d1.planet": {
      const place = house ? `, ${label("label.house").toLowerCase()} ${house}` : "";
      return `${planet(key)}: ${word(`sign.${sign}`)}${place}`;
    }
    case "d9.planet":
      return `${planet(key)}, ${label("label.d9")}: ${word(`sign.${sign}`)}`;
    case "points.sign":
      return `${word(`sign.${key}`)}: ${total} ${label("label.points")}`;
    case "strength.planet":
      return `${planet(key)}: ${label(isStrong ? "label.strong" : "label.not_strong")}`;
    case "d1.combust":
      return `${planet(key)}: ${label(value === true ? "label.combust" : "label.not_combust")}`;
    default:
      return null;
  }
}
