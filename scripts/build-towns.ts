/**
 * Makes packages/places/src/data/towns.ts from the free files of GeoNames. Started by hand when
 * the list should be renewed:
 *
 *   node scripts/build-towns.ts <folder with the unpacked files> <date of the files>
 *
 * Needs cities500.txt, cities15000.txt, admin1CodesASCII.txt and admin2Codes.txt from
 * https://download.geonames.org/export/dump/ (licence CC BY 4.0). It downloads nothing itself.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { foldName, townLabel } from "@arthaveda/places/names";

const [folder, date] = process.argv.slice(2);
if (!folder || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) {
  throw new Error("Usage: node scripts/build-towns.ts <folder> <yyyy-mm-dd>");
}
/** Where even small towns are listed. */
const NEARBY = new Set(["IN", "NP", "BD", "PK", "LK", "BT"]);
/** Places that no longer exist, or are left. */
const GONE = new Set(["PPLH", "PPLQ", "PPLW", "PPLCH"]);
/** No markup, no tab and nothing invisible can come in with a name. */
const SAFE = /^[\p{L}\p{M}\p{N} .,'’‘()/&-]+$/u;
const SEARCHABLE = /^[\p{Script=Latin}\p{Script=Devanagari}\p{M}\p{N} .,'’‘()/&-]+$/u;

const read = (name: string) =>
  readFileSync(join(folder, name), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\t"));
const states = new Map(read("admin1CodesASCII.txt").map((r) => [r[0]!, r[1]!]));
const districts = new Map(read("admin2Codes.txt").map((r) => [r[0]!, r[1]!]));

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .trim();
const zones = new Map<string, boolean>();
function knowsZone(zone: string): boolean {
  if (!zones.has(zone)) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: zone });
      zones.set(zone, true);
    } catch {
      zones.set(zone, false);
    }
  }
  return zones.get(zone)!;
}

interface Line {
  readonly id: string;
  readonly name: string;
  readonly others: readonly string[];
  readonly district: string;
  readonly state: string;
  readonly country: string;
  readonly lat: number;
  readonly lon: number;
  readonly zone: string;
  readonly people: number;
  near: string;
}

let left = 0;
const lines = [
  ...read("cities500.txt").filter((r) => NEARBY.has(r[8]!)),
  ...read("cities15000.txt").filter((r) => !NEARBY.has(r[8]!)),
].flatMap((r): Line[] => {
  const country = r[8]!;
  // In India the letters with a line above, as in "Aurangābād", are not what people write.
  const shown = (text = "") =>
    (NEARBY.has(country) ? plain(text) : text.trim()).replaceAll("`", "’");
  const line = {
    id: r[0]!,
    name: shown(r[1]),
    district: shown(districts.get(`${country}.${r[10]}.${r[11]}`)).replace(
      /^District | District$/i,
      "",
    ),
    state: shown(states.get(`${country}.${r[10]}`)),
    country,
    lat: Number(r[4]),
    lon: Number(r[5]),
    zone: r[17]!,
    people: Number(r[14]),
    near: "",
  };
  const texts = [line.name, line.district, line.state].filter(Boolean);
  const ok =
    /^\d{1,10}$/.test(line.id) &&
    line.name !== "" &&
    texts.every((t) => SAFE.test(t) && t.length <= 100) &&
    /^[A-Z]{2}$/.test(country) &&
    Math.abs(line.lat) <= 90 &&
    Math.abs(line.lon) <= 180 &&
    Number.isSafeInteger(line.people) &&
    knowsZone(line.zone);
  if (GONE.has(r[7]!)) return [];
  if (!ok) {
    left += 1;
    return [];
  }
  const own = foldName(line.name);
  const others = new Set(
    r[3]!
      .split(",")
      // Three capital letters are airports.
      .filter((n) => SEARCHABLE.test(n) && n.length <= 60 && !/^[A-Z]{3}$/.test(n))
      .map(foldName)
      .filter((n) => n.length > 1 && n !== own),
  );
  return [{ ...line, others: [...others].sort() }];
});

const km = (a: Line, b: Line) =>
  Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;
const labels = new Map<string, Line[]>();
for (const line of lines) {
  const key = foldName(townLabel(line));
  labels.set(key, [...(labels.get(key) ?? []), line]);
}
const dropped = new Set<Line>();
for (const same of [...labels.values()].filter((group) => group.length > 1)) {
  same.sort((a, b) => b.people - a.people);
  for (const [at, line] of same.entries()) {
    // The same town twice, for example as a place and as a seat of administration.
    if (same.slice(0, at).some((other) => !dropped.has(other) && km(other, line) < 10)) {
      dropped.add(line);
    }
  }
  const kept = same.filter((line) => !dropped.has(line));
  if (kept.length < 2) continue;
  for (const line of kept) {
    const near = lines
      .filter((o) => o.country === line.country && o.people > line.people && o.name !== line.name)
      .sort((a, b) => km(a, line) - km(b, line))
      .find((o) => !kept.some((k) => k.near === o.name));
    line.near = near?.name ?? `${line.lat.toFixed(1)}, ${line.lon.toFixed(1)}`;
  }
}

const text = lines
  .filter((line) => !dropped.has(line))
  .sort((a, b) => Number(a.id) - Number(b.id))
  .map((l) =>
    [
      l.id,
      l.name,
      l.others.join("|"),
      l.district,
      l.state,
      l.country,
      l.lat,
      l.lon,
      l.zone,
      l.people,
      l.near,
    ].join("\t"),
  )
  .join("\n");
if (/[`\\$]/.test(text)) throw new Error("A character would break the file");
const checksum = createHash("sha256").update(text).digest("hex");
writeFileSync(
  resolve(import.meta.dirname, "../packages/places/src/data/towns.ts"),
  `/**
 * Made by scripts/build-towns.ts. Do not edit.
 * Towns from GeoNames (https://www.geonames.org), files of ${date}, licence CC BY 4.0
 * (https://creativecommons.org/licenses/by/4.0/). Shortened: fewer towns and columns, names in
 * simple letters. GeoNames gives no promise of accuracy.
 */
export const TOWNS_VERSION = "geonames-${date}";
export const TOWNS_CHECKSUM = "${checksum}";
/** id, name, other names, district, state, country, latitude, longitude, zone, people, near */
export const TOWNS: string = \`${text}\`;
`,
  "utf8",
);
console.log(
  JSON.stringify({
    towns: lines.length - dropped.size,
    sameTwice: dropped.size,
    refused: left,
    bytes: Buffer.byteLength(text),
    checksum,
  }),
);
