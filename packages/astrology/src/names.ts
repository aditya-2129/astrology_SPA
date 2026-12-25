/**
 * Our own names for Nakshatras and the parts of the day. Which one it is follows from the degrees.
 * AstrologyAPI writes names in changing spellings ("Bharni", "Uttra Shadha"), so its word is only
 * compared: one that clearly names another is a contradiction.
 */
import { must } from "./reading.ts";

export const NAKSHATRAS = [
  "ashwini",
  "bharani",
  "krittika",
  "rohini",
  "mrigashira",
  "ardra",
  "punarvasu",
  "pushya",
  "ashlesha",
  "magha",
  "purva_phalguni",
  "uttara_phalguni",
  "hasta",
  "chitra",
  "swati",
  "vishakha",
  "anuradha",
  "jyeshtha",
  "mula",
  "purva_ashadha",
  "uttara_ashadha",
  "shravana",
  "dhanishta",
  "shatabhisha",
  "purva_bhadrapada",
  "uttara_bhadrapada",
  "revati",
] as const;

const TITHI_DAYS = [
  "pratipada",
  "dwitiya",
  "tritiya",
  "chaturthi",
  "panchami",
  "shashthi",
  "saptami",
  "ashtami",
  "navami",
  "dashami",
  "ekadashi",
  "dwadashi",
  "trayodashi",
  "chaturdashi",
] as const;
/** Fifteen of the growing Moon and fifteen of the shrinking one. */
export const TITHIS: readonly string[] = [
  ...TITHI_DAYS.map((day) => `shukla_${day}`),
  "purnima",
  ...TITHI_DAYS.map((day) => `krishna_${day}`),
  "amavasya",
];

export const YOGAS = [
  "vishkambha",
  "priti",
  "ayushman",
  "saubhagya",
  "shobhana",
  "atiganda",
  "sukarma",
  "dhriti",
  "shula",
  "ganda",
  "vriddhi",
  "dhruva",
  "vyaghata",
  "harshana",
  "vajra",
  "siddhi",
  "vyatipata",
  "variyana",
  "parigha",
  "shiva",
  "siddha",
  "sadhya",
  "shubha",
  "shukla",
  "brahma",
  "indra",
  "vaidhriti",
] as const;

const MOVING_KARANAS = [
  "bava",
  "balava",
  "kaulava",
  "taitila",
  "gara",
  "vanija",
  "vishti",
] as const;
/** Sixty half Tithis: seven names that repeat, and four that come once. */
export const KARANAS: readonly string[] = Array.from({ length: 60 }, (_, half) => {
  if (half === 0) return "kimstughna";
  if (half > 56) return ["shakuni", "chatushpada", "naga"][half - 57]!;
  return MOVING_KARANAS[(half - 1) % 7]!;
});

export const tithiIndex = (sun: number, moon: number) =>
  Math.floor(((((moon - sun) % 360) + 360) % 360) / 12) % 30;
export const karanaIndex = (sun: number, moon: number) =>
  Math.floor(((((moon - sun) % 360) + 360) % 360) / 6) % 60;
export const yogaIndex = (sun: number, moon: number) =>
  Math.floor(((moon + sun) % 360) / (360 / 27)) % 27;

/** What remains of a word whatever the spelling: its consonants, without "h". */
const bones = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/w/g, "v")
    .replace(/[aeiouyh]/g, "")
    .replace(/(.)\1+/g, "$1");

/** Refuses only when the word is one of the other names. An unknown spelling proves nothing. */
export function mustNotNameAnother(
  word: string,
  names: readonly string[],
  index: number,
  detail: string,
): void {
  const given = bones(word);
  const same = names.filter((name) => bones(name) === given);
  must(same.length === 0 || same.includes(names[index]!), detail);
}
