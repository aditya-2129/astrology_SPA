/**
 * What the clocks showed at a place in the past. The rules come from the public time zone data
 * inside Node. Where that data is known to be weak, the answer says so and a person decides.
 * See docs/phase-08/implementation-plan.md section 3.
 */
import { AppError } from "../errors.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
export const INDIA_ZONE = "Asia/Kolkata";

/** Which version of the time zone data worked an offset out. */
export const CLOCK_DATA_VERSION = `tz-${process.versions.tz ?? "unknown"}`;

const formats = new Map<string, Intl.DateTimeFormat>();
function formatOf(zone: string): Intl.DateTimeFormat {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      calendar: "gregory",
      numberingSystem: "latn",
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formats.set(zone, format);
  }
  return format;
}

export function isKnownZone(zone: string): boolean {
  try {
    formatOf(zone);
    return true;
  } catch {
    return false;
  }
}

/** Seconds ahead of UTC at one moment. */
export function offsetAt(zone: string, utcMs: number): number {
  const parts: Record<string, number> = {};
  for (const { type, value } of formatOf(zone).formatToParts(utcMs)) parts[type] = Number(value);
  const shown = Date.UTC(
    parts.year!,
    parts.month! - 1,
    parts.day!,
    parts.hour!,
    parts.minute!,
    parts.second!,
  );
  return Math.round((shown - utcMs) / 1000);
}

const localMs = (date: string, time: string) => Date.parse(`${date}T${time}:00.000Z`);

/** Every offset with which the clocks showed this date and time, the earlier moment first. */
export function possibleOffsets(zone: string, date: string, time: string): readonly number[] {
  const local = localMs(date, time);
  const near = [-DAY_MS, 0, DAY_MS].map((by) => offsetAt(zone, local + by));
  return [...new Set(near)]
    .filter((offset) => offsetAt(zone, local - offset * 1000) === offset)
    .sort((a, b) => b - a);
}

/** Why an offset needs a person. */
export type OffsetDoubt =
  | "war_change"
  | "city_time"
  | "before_1970"
  | "before_1906"
  | "foreign_rule"
  | "zone_unclear"
  | "clock_unknown"
  | "clock_change";

export type ClockChoice = "first" | "second" | "unknown";

export type OffsetResult =
  | {
      readonly kind: "found";
      /** Seconds ahead of UTC. Some old local times were not whole minutes. */
      readonly offsetSeconds: number;
      readonly doubt: OffsetDoubt | null;
    }
  /** The clocks went back that night, so the time came twice. */
  | { readonly kind: "twice" }
  /** The clocks went forward, so this time was never shown. */
  | { readonly kind: "never" };

export interface OffsetQuestion {
  readonly zone: string;
  /** As in the town list. */
  readonly country?: string;
  readonly townId?: string;
  readonly state?: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly date: string;
  readonly time: string;
  /** How far the true time may be from the given one. */
  readonly marginMinutes?: number;
  /** Which of two equal times it was. */
  readonly clock?: ClockChoice;
}

/** India's wartime clock. The offset is certain. The exact nights rest on one doubtful source. */
const WAR_CHANGES = ["1941-10-01", "1942-05-15", "1942-09-01", "1945-10-15"];
/** Cities that kept their own time long after India had one, reported until these years. */
const CITY_TIMES = [
  { latitude: 18.98, longitude: 72.83, until: "1956-01-01" },
  { latitude: 22.57, longitude: 88.36, until: "1949-01-01" },
];
const CITY_KM = 40;
/** Under Portugal and France. The data for India says nothing about their clocks. */
const FOREIGN_RULE: Readonly<Record<string, string>> = {
  Goa: "1962-01-01",
  "Dadra and Nagar Haveli and Daman and Diu": "1962-01-01",
  Puducherry: "1955-01-01",
};
/** Mahe, Yanam and Chandannagar: also French, now in other states. By number in the town list. */
const FRENCH_TOWNS: readonly string[] = ["1264403", "1252795", "1274784"];

function doubtAbout(q: OffsetQuestion): OffsetDoubt | null {
  // Two towns that the list files under India with another country's clock.
  if (q.country === "IN" && q.zone !== INDIA_ZONE) return "zone_unclear";
  if (q.date >= "1970-01-01") return null;
  if (q.zone !== INDIA_ZONE) return "before_1970";
  if (q.date < "1906-01-02") return "before_1906";
  const isFrench = FRENCH_TOWNS.includes(q.townId ?? "");
  const foreignUntil = FOREIGN_RULE[isFrench ? "Puducherry" : (q.state ?? "")];
  if (q.country === "IN" && foreignUntil && q.date < foreignUntil) return "foreign_rule";
  const day = Date.parse(q.date);
  if (WAR_CHANGES.some((change) => Math.abs(day - Date.parse(change)) <= 7 * DAY_MS)) {
    return "war_change";
  }
  const isCity = CITY_TIMES.some(({ latitude, longitude, until }) => {
    const north = q.latitude - latitude;
    const east = (q.longitude - longitude) * Math.cos((latitude * Math.PI) / 180);
    return q.date < until && Math.hypot(north, east) * 111.2 <= CITY_KM;
  });
  return isCity ? "city_time" : null;
}

export function settleOffset(q: OffsetQuestion): OffsetResult {
  const offsets = possibleOffsets(q.zone, q.date, q.time);
  if (offsets.length === 0) return { kind: "never" };
  if (offsets.length > 1 && !q.clock) return { kind: "twice" };
  const offsetSeconds = q.clock === "second" ? offsets.at(-1)! : offsets[0]!;
  let doubt = doubtAbout(q);
  if (offsets.length > 1 && q.clock === "unknown") doubt ??= "clock_unknown";
  // A rough time close to a change of the clocks can lie on either side of it.
  const at = localMs(q.date, q.time) - offsetSeconds * 1000;
  const margin = (q.marginMinutes ?? 0) * 60_000;
  if (margin && [at - margin, at + margin].some((ms) => offsetAt(q.zone, ms) !== offsetSeconds)) {
    doubt ??= "clock_change";
  }
  return { kind: "found", offsetSeconds, doubt };
}

/** Known offsets. One that differs means the data here is not what we tested with. */
const KNOWN: readonly (readonly [string, string, number])[] = [
  [INDIA_ZONE, "1943-07-01", 23_400],
  [INDIA_ZONE, "1990-07-01", 19_800],
  ["America/New_York", "1982-07-04", -14_400],
  ["Europe/London", "1970-01-15", 3_600],
  ["Asia/Kathmandu", "1985-06-01", 19_800],
];
let checked = false;
/** Called before any birth is worked out, on the website and in the engine. */
export function assertClockData(known = KNOWN): void {
  if (checked && known === KNOWN) return;
  for (const [zone, date, seconds] of known) {
    const [offset, ...more] = isKnownZone(zone) ? possibleOffsets(zone, date, "12:00") : [];
    if (offset !== seconds || more.length > 0) {
      throw new AppError("invalid_env", "The time zone data is not as expected", "clock_data");
    }
  }
  if (known === KNOWN) checked = true;
}

/** "UTC+5:30", or with seconds for old local times. */
export function offsetText(seconds: number): string {
  const abs = Math.abs(seconds);
  const two = (n: number) => String(n).padStart(2, "0");
  const rest = abs % 60 ? `:${two(abs % 60)}` : "";
  return `UTC${seconds < 0 ? "-" : "+"}${Math.floor(abs / 3600)}:${two(Math.floor(abs / 60) % 60)}${rest}`;
}
