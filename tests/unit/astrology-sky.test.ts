/** Our own sky against NASA/JPL, and what a rough birth time leaves certain (M). */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AstroTime, e_tilt } from "astronomy-engine";
import {
  AnswerReader,
  OPERATIONS,
  PLANETS,
  SKY_TOLERANCE,
  VISIBLE_PLANETS,
  ashtakavargaOf,
  ascendantDegree,
  ayanamshaAt,
  degreesApart,
  dividedSign,
  mustFit,
  signIndex,
  skyAt,
  windowOf,
  type OperationKey,
  type Positions,
} from "@arthaveda/astrology";
import { possibleRisingSigns, type PlacedMoment } from "@arthaveda/core";
import { getTown, townLabel } from "@arthaveda/places";
import { describe, expect, it } from "vitest";
import reference from "../fixtures/reference-births.json" with { type: "json" };

const placed = (b: (typeof reference.births)[number]): PlacedMoment => {
  const [year, month, day] = b.date.split("-").map(Number) as [number, number, number];
  const [hour, minute] = b.time.split(":").map(Number) as [number, number];
  const { latitude, longitude } = b;
  return { year, month, day, hour, minute, latitude, longitude, timezone: b.offsetSeconds / 3600 };
};
const REFERENCE = new Map(reference.births.map((b) => [b.id, b]));

describe("our own sky", () => {
  it.each(reference.births)("agrees with NASA/JPL for $id, $place", (birth) => {
    const sky = skyAt(Date.parse(birth.utc));
    const time = new AstroTime(new Date(birth.utc));
    // Theirs count from the true equinox of the day, ours from the mean one.
    const lahiri = ayanamshaAt(time) + e_tilt(time).dpsi / 3600;
    const worst = VISIBLE_PLANETS.map((planet) => {
      const theirs = birth.longitudes[planet as keyof typeof birth.longitudes] - lahiri;
      return degreesApart(sky[planet].degree, (theirs + 360) % 360);
    });
    if (process.env.SHOW_SKY === "1") {
      console.log(birth.id, worst.map((w) => (w * 3600).toFixed(1)).join(" "));
    }
    // One arcminute. A paid answer may be three times as far away.
    expect(Math.max(...worst)).toBeLessThan(1 / 60);
    const town = getTown(birth.townId)!;
    expect(townLabel(town)).toBe(birth.place);
  });

  it("moves planets backwards when they do, and the nodes always", () => {
    const sky = skyAt(Date.parse(REFERENCE.get("R1")!.utc));
    expect(PLANETS.filter((p) => sky[p].speed < 0)).toEqual(["Mercury", "Saturn", "Rahu", "Ketu"]);
    expect(degreesApart(sky.Rahu.degree, sky.Ketu.degree)).toBeCloseTo(180, 9);
  });
});

describe("points of Ashtakavarga", () => {
  it("always add up to 337, whatever the signs", () => {
    for (let turn = 0; turn < 50; turn += 1) {
      const signs = Array.from({ length: 8 }, (_, at) => (turn * 7 + at * at * 5) % 12);
      const all = Object.values(ashtakavargaOf(signs)).flat();
      expect(all.reduce((a, b) => a + b, 0)).toBe(337);
      expect(Math.max(...all)).toBeLessThanOrEqual(8);
    }
  });
});

describe("what a rough time leaves certain (M)", () => {
  const births = Array.from({ length: 60 }, (_, n): PlacedMoment => ({
    year: 1940 + ((n * 13) % 65),
    month: 1 + ((n * 5) % 12),
    day: 1 + ((n * 11) % 28),
    hour: (n * 7) % 24,
    minute: (n * 17) % 60,
    timezone: 5.5,
    latitude: 9 + ((n * 3) % 25),
    longitude: 70 + ((n * 7) % 24),
  }));

  it("keeps nothing that any minute inside the margin would change", () => {
    for (const [n, birth] of births.entries()) {
      const margin = [1, 5, 15, 30, 60][n % 5]!;
      const window = windowOf(birth, margin);
      for (let minutes = -margin; minutes <= margin; minutes += Math.max(1, margin / 5)) {
        const utc = Date.UTC(birth.year, birth.month - 1, birth.day, birth.hour, birth.minute);
        const sky = skyAt(utc - 5.5 * 3_600_000 + minutes * 60_000);
        for (const planet of PLANETS) {
          const [was, is] = [window.sky[planet].degree, sky[planet].degree];
          if (window.sign[planet]) expect(signIndex(is)).toBe(signIndex(was));
          if (window.divided("horo_chart_d9", planet)) {
            expect(dividedSign("horo_chart_d9", is)).toBe(dividedSign("horo_chart_d9", was));
          }
        }
        if (window.sign.Ascendant) {
          expect(signIndex(ascendantDegree(birth, minutes))).toBe(
            signIndex(ascendantDegree(birth)),
          );
        }
      }
    }
  });

  it("knows less the rougher the time is", () => {
    const certain = (margin: number) =>
      births.filter((b) => windowOf(b, margin).sign.Ascendant).length;
    const counts = [0, 5, 15, 30, 60].map(certain);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(counts[0]).toBeGreaterThan(50);
    expect(counts[4]).toBeLessThan(12);
  });

  it("answers the same as the small formula the website uses", () => {
    for (const birth of births) {
      for (const margin of [5, 15, 30, 60]) {
        expect(possibleRisingSigns(birth, margin).length === 1).toBe(
          windowOf(birth, margin).sign.Ascendant,
        );
      }
    }
  });

  it("allows sub-periods only while their dates move by at most 30 days", () => {
    for (const birth of births) {
      const { periodShift, subPeriods } = windowOf(birth, 15);
      if (!periodShift) expect(subPeriods).toBe(false);
      else expect(subPeriods).toBe(Math.max(periodShift.earlier, periodShift.later) <= 30);
      if (periodShift) expect(Math.min(periodShift.earlier, periodShift.later)).toBeGreaterThan(5);
    }
  });

  it("marks a point on a border as uncertain, even for an exact time", () => {
    const birth = births[0]!;
    const window = windowOf(birth, 0);
    const at = window.sky.Sun.degree;
    expect(window.holds("Sun", (d) => (d < at + SKY_TOLERANCE / 2 ? 1 : 2))).toBe(false);
    expect(window.holds("Sun", (d) => (d < at + 1 ? 1 : 2))).toBe(true);
  });
});

/** Paid answers of the approved test. They exist on the owner's computer only, never in Git. */
const SAVED = resolve(import.meta.dirname, "../../dist/astrology-live-answers.jsonl");
describe.runIf(existsSync(SAVED))("the saved real answers", () => {
  it("fit our own sky, points and strengths", () => {
    const rows = readFileSync(SAVED, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { path: string; status: number; body: string });
    const birth = {
      ...{ year: 1990, month: 5, day: 10, hour: 19, minute: 55 },
      ...{ latitude: 19.07, longitude: 72.88, timezone: 5.5 },
    };
    const read = (path: string, key: OperationKey) => {
      const row = rows.findLast((r) => r.path === path && r.status === 200)!;
      const question = { kind: "birth", birth } as const;
      return OPERATIONS[key].check(JSON.parse(row.body), new AnswerReader(), question as never);
    };
    const planets = read("planets", "planets") as Positions;
    expect(() => mustFit("planets", planets, { birth })).not.toThrow();
    const sky = skyAt(Date.parse("1990-05-10T14:25:00.000Z"));
    const apart = planets.planets.map((p) => degreesApart(p.degree, sky[p.planet].degree));
    // A paid value itself must never appear in a message, so only the verdict is compared.
    expect(apart.every((a) => a < 0.001)).toBe(true);
    for (const key of ["shadbala", "sarvashtak", "bhavabala", "major_vdasha"] as const) {
      expect(() => mustFit(key, read(key, key), { birth, planets }), key).not.toThrow();
    }
  });
});
