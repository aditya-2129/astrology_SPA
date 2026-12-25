/**
 * Writes tests/fixtures/reference-births.json: twelve made-up births, and where the planets were
 * according to NASA/JPL Horizons. Started by hand once. It sends seven requests, one for each
 * body, with moments in UTC and nothing else.
 *
 *   node scripts/reference-sky.ts
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { settleOffset } from "@arthaveda/core";
import { findTowns, townLabel } from "@arthaveda/places";

const CASES = [
  ["R1", "1990-05-10", "19:55", "Mumbai"],
  ["R2", "1985-08-15", "00:00", "Delhi"],
  ["R3", "1999-12-31", "23:59", "Chennai"],
  ["R4", "1988-02-29", "06:10", "Kolkata"],
  ["R5", "1943-07-01", "08:30", "Nagpur"],
  ["R6", "1945-10-14", "23:30", "Lucknow"],
  ["R7", "1978-03-20", "12:20", "Aurangabad, Bihar"],
  ["R8", "1978-03-20", "12:20", "Aurangabad, Maharashtra"],
  ["R9", "1982-07-04", "09:15", "New York City"],
  ["R10", "1970-01-15", "07:40", "London, England"],
  ["R11", "1985-06-01", "17:05", "Kathmandu"],
  ["R12", "1995-12-21", "22:45", "Sydney"],
] as const;
const BODIES = {
  Sun: 10,
  Moon: 301,
  Mars: 499,
  Mercury: 199,
  Jupiter: 599,
  Venus: 299,
  Saturn: 699,
} as const;

const births = CASES.map(([id, date, time, place]) => {
  const town = findTowns(place)[0]!;
  // R6 is a time the clocks showed twice. The first one is used.
  const offset = settleOffset({ ...town, date, time, clock: "first" });
  if (offset.kind !== "found") throw new Error(`${id} has no offset`);
  const utc = new Date(Date.parse(`${date}T${time}:00.000Z`) - offset.offsetSeconds * 1000);
  return {
    id,
    date,
    time,
    townId: town.id,
    place: townLabel(town),
    latitude: town.latitude,
    longitude: town.longitude,
    offsetSeconds: offset.offsetSeconds,
    utc: utc.toISOString(),
    longitudes: {} as Record<string, number>,
  };
});
const moments = [...new Set(births.map((b) => b.utc))].sort();
const julian = (iso: string) => (Date.parse(iso) / 86_400_000 + 2_440_587.5).toFixed(9);

for (const [body, number] of Object.entries(BODIES)) {
  const query = new URLSearchParams({
    format: "text",
    COMMAND: `'${number}'`,
    OBJ_DATA: "'NO'",
    MAKE_EPHEM: "'YES'",
    EPHEM_TYPE: "'OBSERVER'",
    CENTER: "'500@399'",
    TLIST: moments.map((m) => `'${julian(m)}'`).join(" "),
    TLIST_TYPE: "'JD'",
    TIME_TYPE: "'UT'",
    // Apparent longitude and latitude from the Earth's centre, true ecliptic of the day.
    QUANTITIES: "'31'",
    CSV_FORMAT: "'YES'",
    CAL_FORMAT: "'JD'",
  });
  const answer = await fetch(`https://ssd.jpl.nasa.gov/api/horizons.api?${query}`);
  const text = await answer.text();
  const rows = /\$\$SOE\s*\n([\s\S]*?)\n\$\$EOE/.exec(text)?.[1]?.trim().split("\n") ?? [];
  if (!answer.ok || rows.length !== moments.length) {
    throw new Error(`Unexpected answer for ${body}: ${text.slice(0, 2000)}`);
  }
  rows.forEach((row, at) => {
    const values = row.split(",").map((v) => v.trim());
    const longitude = Number(values.filter((v) => /^-?\d+\.\d+$/.test(v)).at(-2));
    if (Math.abs(Number(values[0]) - Number(julian(moments[at]!))) > 1e-6) {
      throw new Error("Rows are in another order");
    }
    for (const birth of births.filter((b) => b.utc === moments[at])) {
      birth.longitudes[body] = longitude;
    }
  });
  await delay(2_000);
}

writeFileSync(
  resolve(import.meta.dirname, "../tests/fixtures/reference-births.json"),
  `${JSON.stringify(
    {
      note: "Made-up births. They belong to nobody.",
      source:
        "NASA/JPL Horizons, https://ssd.jpl.nasa.gov/horizons/, observer table, quantity 31, centre 500@399",
      read: new Date().toISOString().slice(0, 10),
      meaning: "Apparent tropical longitude in degrees, true ecliptic and equinox of the day",
      births,
    },
    null,
    2,
  )}\n`,
);
console.log(births.map((b) => `${b.id} ${b.place} ${b.utc}`).join("\n"));
