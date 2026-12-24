/** Names, places and birth details. Nothing is guessed: a missing time stays missing. */

export const RELATIONS = ["self", "spouse", "child", "parent", "sibling", "other"] as const;
export type Relation = (typeof RELATIONS)[number];
export const TIME_PRECISIONS = ["exact", "approximate", "unknown"] as const;
export type TimePrecision = (typeof TIME_PRECISIONS)[number];

export const ADULT_YEARS = 18;
const EARLIEST_YEAR = 1900;
const INDIA_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Text in any script, on one line. Joiners stay, because Indian scripts need them. */
export function cleanText(input: unknown, min: number, max: number): string | null {
  if (typeof input !== "string" || input.length > max * 4) return null;
  const value = input.normalize("NFC").trim().replace(/\s+/gu, " ");
  const length = [...value].length;
  if (length < min || length > max || !/\p{L}/u.test(value)) return null;
  return /[\p{C}]/u.test(value.replace(/[\u200c\u200d]/g, "")) ? null : value;
}

export const cleanName = (input: unknown) => cleanText(input, 1, 80);
export const cleanPlace = (input: unknown) => cleanText(input, 2, 120);

export function cleanEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim();
  const at = value.lastIndexOf("@");
  const local = value.slice(0, at);
  const domain = value.slice(at + 1).toLowerCase();
  const ok =
    value.length <= 254 &&
    at > 0 &&
    local.length <= 64 &&
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local) &&
    /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain);
  return ok ? `${local}@${domain}` : null;
}

/** Today's date in India, where the age rule applies. */
export const todayInIndia = (nowMs: number) =>
  new Date(nowMs + INDIA_OFFSET_MS).toISOString().slice(0, 10);

export function checkBirthDate(input: unknown, nowMs: number): "ok" | "date_invalid" | "under_age" {
  if (typeof input !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input)) return "date_invalid";
  const parsed = new Date(`${input}T00:00:00.000Z`);
  // An impossible date such as 31 February moves to another day, or is not a date at all.
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== input) {
    return "date_invalid";
  }
  const today = todayInIndia(nowMs);
  const year = Number(input.slice(0, 4));
  if (year < EARLIEST_YEAR || input > today) return "date_invalid";
  return `${year + ADULT_YEARS}${input.slice(4)}` <= today ? "ok" : "under_age";
}

export const isBirthTime = (input: unknown): input is string =>
  typeof input === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(input);
