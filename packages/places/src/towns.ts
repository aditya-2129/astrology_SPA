/**
 * The towns a customer can choose from. The list is ours and stays on the server, so a search
 * costs nothing and nobody else learns what was typed.
 * Data: GeoNames (https://www.geonames.org), CC BY 4.0, shortened by scripts/build-towns.ts.
 */
import { TOWNS } from "./data/towns.ts";
import { countryName, foldName, isOneApart, soundOf } from "./names.ts";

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
  /** The names as they sound, in the same form. */
  readonly sounds: string;
}

export interface TownList {
  readonly byId: ReadonlyMap<string, Entry>;
  readonly entries: readonly Entry[];
  /** By the first two letters of each name, so a search looks at few towns. */
  readonly byStart: ReadonlyMap<string, readonly Entry[]>;
  /** By the first letter of each sound. */
  readonly bySound: ReadonlyMap<string, readonly Entry[]>;
}

export const MAX_TOWN_MATCHES = 10;
const MAX_QUERY = 80;

/** Shorter words are too alike to guess what was meant. */
const MIN_SOUND = 3;
const MIN_NEAR = 5;

const startOf = (name: string, letters = 2) => [...name].slice(0, letters).join("");
const partsOf = (names: string) => names.split("|").filter(Boolean);

function indexBy(entries: readonly Entry[], startsOf: (entry: Entry) => readonly string[]) {
  const index = new Map<string, Entry[]>();
  for (const entry of entries) {
    for (const start of new Set(startsOf(entry))) {
      const some = index.get(start);
      if (some) some.push(entry);
      else index.set(start, [entry]);
    }
  }
  return index;
}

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
      const names = `|${foldName(name!)}|${others}|`;
      return {
        town,
        people: Number(people),
        own: foldName(name!),
        names,
        sounds: soundOf(names),
        region: ` ${foldName(`${district} ${state} ${country} ${countryName(country!)}`)}`,
      };
    });
  return {
    entries,
    byStart: indexBy(entries, (e) => partsOf(e.names).map((name) => startOf(name))),
    bySound: indexBy(entries, (e) => partsOf(e.sounds).map((name) => startOf(name, 1))),
    byId: new Map(entries.map((e) => [e.town.id, e])),
  };
}

let list: TownList | undefined;
const towns = () => (list ??= readTowns(TOWNS));

/** Only this decides the coordinates and the zone. What a browser says about them is ignored. */
export const getTown = (id: unknown): Town | null =>
  (typeof id === "string" && towns().byId.get(id)?.town) || null;

interface Match {
  readonly entry: Entry;
  readonly rank: number;
}

/**
 * Further towns whose name sounds like it. When there are none and no town has exactly this name,
 * those with one letter wrong: "Ahmadnagar" is an old name of one town and nearly that of another.
 */
function similarTowns(
  name: string,
  words: readonly string[],
  from: TownList,
  found: readonly Match[],
): readonly Match[] {
  const sound = soundOf(name);
  if (sound.length < MIN_SOUND) return [];
  const wanted = words.map(soundOf);
  const known = new Set(found.map(({ entry }) => entry));
  const near = (from.bySound.get(startOf(sound, 1)) ?? []).filter((entry) => !known.has(entry));
  const isThere = ({ region }: Entry) => {
    if (wanted.length === 0) return true;
    const parts = soundOf(region).split(" ");
    return wanted.every((word) =>
      parts.some(
        (part) => part.startsWith(word) || (word.length >= MIN_NEAR && isOneApart(word, part)),
      ),
    );
  };
  const alike = near
    .filter((entry) => entry.sounds.includes(`|${sound}`) && isThere(entry))
    .map((entry) => ({ entry, rank: entry.sounds.includes(`|${sound}|`) ? 4 : 5 }));
  const isNamed = found.some(({ rank }) => rank === 0);
  if (alike.length > 0 || isNamed || sound.length < MIN_NEAR) return alike;
  return near
    .filter((entry) => partsOf(entry.sounds).some((own) => isOneApart(own, sound)))
    .filter(isThere)
    .map((entry) => ({ entry, rank: 6 }));
}

/**
 * The best matches, larger towns first: the whole name before a beginning of it. Words after a
 * comma must fit the district, state or country: "Aurangabad, Bihar". Other spellings come last,
 * and the customer always chooses: nothing is corrected for them.
 */
export function findTowns(query: string, from: TownList = towns()): readonly Town[] {
  if (query.length > MAX_QUERY) return [];
  const [name = "", ...where] = query.split(",").map(foldName);
  // One letter would match a third of the list.
  if ([...name].length < 2) return [];
  const words = where.filter(Boolean).flatMap((part) => part.split(" "));
  const found: Match[] = [];
  for (const entry of from.byStart.get(startOf(name)) ?? []) {
    if (!entry.names.includes(`|${name}`)) continue;
    if (!words.every((word) => entry.region.includes(` ${word}`))) continue;
    const isWhole = entry.names.includes(`|${name}|`);
    // Its own name comes before what others call it: New York before places nicknamed after it.
    const rank = entry.own === name ? 0 : isWhole ? 1 : entry.own.startsWith(name) ? 2 : 3;
    found.push({ entry, rank });
  }
  if (found.length < MAX_TOWN_MATCHES) found.push(...similarTowns(name, words, from, found));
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
