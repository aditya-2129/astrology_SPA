/**
 * The towns a customer can choose from. The list is ours and stays on the server, so a search
 * costs nothing and nobody else learns what was typed.
 * Data: GeoNames (https://www.geonames.org), CC BY 4.0, shortened by scripts/build-towns.ts.
 */
import { TOWNS } from "./data/towns.ts";
import { countryName, foldName } from "./names.ts";

export interface Town {
  /** The number GeoNames uses. */
  readonly id: string;
  readonly name: string;
  readonly district: string;
  readonly state: string;
  /** Two letters. */
  readonly country: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly zone: string;
  /** A larger town nearby, only where two towns would otherwise look the same. */
  readonly near: string;
}

interface Entry {
  readonly town: Town;
  readonly people: number;
  readonly own: string;
  /** Every name in its simple form, each between two `|`. */
  readonly names: string;
  readonly region: string;
}

export interface TownList {
  readonly byId: ReadonlyMap<string, Entry>;
  readonly entries: readonly Entry[];
  /** By the first two letters of each name, so a search looks at few towns. */
  readonly byStart: ReadonlyMap<string, readonly Entry[]>;
}

export const MAX_TOWN_MATCHES = 10;
const MAX_QUERY = 80;

const startOf = (name: string) => [...name].slice(0, 2).join("");

export function readTowns(text: string): TownList {
  const entries = text
    .trim()
    .split("\n")
    .map((line): Entry => {
      const [id, name, others, district, state, country, lat, lon, zone, people, near] = line.split(
        "\t",
      ) as string[];
      const town = {
        id: id!,
        name: name!,
        district: district!,
        state: state!,
        country: country!,
        latitude: Number(lat),
        longitude: Number(lon),
        zone: zone!,
        near: near ?? "",
      };
      return {
        town,
        people: Number(people),
        own: foldName(name!),
        names: `|${foldName(name!)}|${others}|`,
        region: ` ${foldName(`${district} ${state} ${country} ${countryName(country!)}`)}`,
      };
    });
  const byStart = new Map<string, Entry[]>();
  for (const entry of entries) {
    for (const start of new Set(entry.names.split("|").filter(Boolean).map(startOf))) {
      const some = byStart.get(start);
      if (some) some.push(entry);
      else byStart.set(start, [entry]);
    }
  }
  return { entries, byStart, byId: new Map(entries.map((e) => [e.town.id, e])) };
}

let list: TownList | undefined;
const towns = () => (list ??= readTowns(TOWNS));

/** Only this decides the coordinates and the zone. What a browser says about them is ignored. */
export const getTown = (id: unknown): Town | null =>
  (typeof id === "string" && towns().byId.get(id)?.town) || null;

/**
 * The best matches, larger towns first: the whole name before a beginning of it. Words after a
 * comma must fit the district, state or country: "Aurangabad, Bihar".
 */
export function findTowns(query: string, from: TownList = towns()): readonly Town[] {
  if (query.length > MAX_QUERY) return [];
  const [name = "", ...where] = query.split(",").map(foldName);
  // One letter would match a third of the list.
  if ([...name].length < 2) return [];
  const words = where.filter(Boolean).flatMap((part) => part.split(" "));
  const found: { readonly entry: Entry; readonly rank: number }[] = [];
  for (const entry of from.byStart.get(startOf(name)) ?? []) {
    if (!entry.names.includes(`|${name}`)) continue;
    if (!words.every((word) => entry.region.includes(` ${word}`))) continue;
    const isWhole = entry.names.includes(`|${name}|`);
    // Its own name comes before what others call it: New York before places nicknamed after it.
    const rank = entry.own === name ? 0 : isWhole ? 1 : entry.own.startsWith(name) ? 2 : 3;
    found.push({ entry, rank });
  }
  return found
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        b.entry.people - a.entry.people ||
        Number(a.entry.town.id) - Number(b.entry.town.id),
    )
    .slice(0, MAX_TOWN_MATCHES)
    .map(({ entry }) => entry.town);
}
