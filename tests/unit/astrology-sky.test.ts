/** Our own sky against NASA/JPL, and what a rough birth time leaves certain (M). */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AstroTime, e_tilt } from "astronomy-engine";
import {
  AnswerReader,
  AstrologyError,
  DHAN_YOG_PLAN,
  buildResult,
  buildRequest,
  createSimulatedSender,
  isCombust,
  outlookPeriods,
  sourceVersion,
  type DashaPeriod,
  type SavedAnswer,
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
import { birthMs, possibleRisingSigns, risingDegrees, type PlacedMoment } from "@arthaveda/core";
import { getTown, townLabel } from "@arthaveda/places";
import { describe, expect, it } from "vitest";
import reference from "../fixtures/reference-births.json" with { type: "json" };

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

/** The planets that an answer calls combust, and those that our limits for made-up answers would. */
const combustIn = ({ planets }: Positions) => {
  const sun = planets.find((p) => p.planet === "Sun")!.degree;
  return {
    said: planets.filter((p) => p.combust).map((p) => p.planet),
    ours: planets
      .filter((p) => isCombust(p.planet, p.degree, sun, p.retrograde))
      .map((p) => p.planet),
  };
};

describe("planets too close to the Sun", () => {
  it("has a limit for each planet, smaller for Mercury and Venus when they move backwards", () => {
    expect(isCombust("Mars", 16.9, 0, false)).toBe(true);
    expect(isCombust("Mars", 17.1, 0, false)).toBe(false);
    expect(isCombust("Saturn", 350, 4, false)).toBe(true);
    expect([false, true].map((back) => isCombust("Mercury", 13, 0, back))).toEqual([true, false]);
    expect([false, true].map((back) => isCombust("Venus", 9, 0, back))).toEqual([true, false]);
    for (const planet of ["Sun", "Rahu", "Ketu"] as const) {
      expect(isCombust(planet, 1, 1, false)).toBe(false);
    }
  });

  it("is said by simulated answers too, as real ones do", async () => {
    const birth = {
      ...{ year: 1995, month: 12, day: 21, hour: 22, minute: 45 },
      ...{ latitude: -33.87, longitude: 151.21, timezone: 11 },
    };
    const question = { kind: "birth", birth } as const;
    const { body } = await createSimulatedSender().send(
      buildRequest("planets", question),
      new AbortController().signal,
    );
    const positions = OPERATIONS.planets.check(JSON.parse(body!), new AnswerReader()) as Positions;
    expect(combustIn(positions).said).toEqual(["Moon", "Mars", "Jupiter"]);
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
const MORE = resolve(import.meta.dirname, "../../dist/astrology-live-more-answers.jsonl");
describe("far north", () => {
  it("a sign is certain only when both ways to measure latitude give it", () => {
    let differing = 0;
    for (let hour = 0; hour < 24; hour += 1) {
      for (let minute = 0; minute < 60; minute += 5) {
        const birth: PlacedMoment = {
          ...{ year: 1990, month: 5, day: 10, hour, minute },
          ...{ latitude: 65.8, longitude: 24.1, timezone: 3 },
        };
        const both = new Set(risingDegrees(birth).map(signIndex));
        if (both.size > 1) differing += 1;
        for (const sign of both) expect(possibleRisingSigns(birth, 0)).toContain(sign);
      }
    }
    expect(differing).toBeGreaterThan(0);
  });
});

describe.runIf(existsSync(MORE))("the real answers of the second live test", () => {
  const at = ([year, month, day, hour, minute, latitude, longitude, timezone]: number[]) =>
    ({ year, month, day, hour, minute, latitude, longitude, timezone }) as PlacedMoment;
  /** R5, R2, R4, R9, R10 and R12, as asked in requests 1 to 6. All made up. */
  const births = [
    [1943, 7, 1, 8, 30, 21.15, 79.08, 6.5],
    [1985, 8, 15, 0, 0, 28.65, 77.23, 5.5],
    [1988, 2, 29, 6, 10, 22.56, 88.36, 5.5],
    [1982, 7, 4, 9, 15, 40.71, -74.01, -4],
    [1970, 1, 15, 7, 40, 51.51, -0.13, 1],
    [1995, 12, 21, 22, 45, -33.87, 151.21, 11],
  ].map(at);
  const wartime = births[0]!;
  const rows = () =>
    readFileSync(MORE, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { no: number; status: number; body: string });
  const read = (no: number, key: OperationKey, question: object) => {
    const row = rows().find((r) => r.no === no && r.status === 200)!;
    return OPERATIONS[key].check(JSON.parse(row.body), new AnswerReader(), question as never);
  };
  const birthOf = (birth: PlacedMoment) => ({ kind: "birth", birth });

  it("six charts, with wartime, midnight, a leap day and three births abroad, fit our own sky", () => {
    births.forEach((birth, at) => {
      const planets = read(at + 1, "planets", birthOf(birth)) as Positions;
      expect(() => mustFit("planets", planets, { birth })).not.toThrow();
      const sky = skyAt(birthMs(birth));
      const apart = planets.planets.map((p) => degreesApart(p.degree, sky[p.planet].degree));
      // Only the verdict, never a paid value, may appear in a message.
      expect(apart.every((a) => a < 0.002)).toBe(true);
      expect(degreesApart(planets.ascendant.degree, ascendantDegree(birth)) < 0.005).toBe(true);
      const { said, ours } = combustIn(planets);
      expect(said.join() === ours.join()).toBe(true);
    });
  });

  it("the wartime report becomes the common format, with nothing left over", () => {
    const numbers: Partial<Record<OperationKey, number>> = {
      ...{ planets: 1, birth_details: 11, astro_details: 12 },
      ...{ horo_chart_d2: 13, horo_chart_d4: 14, horo_chart_d9: 15, horo_chart_d10: 16 },
      ...{ shadbala: 17, bhavabala: 18, sarvashtak: 19, major_vdasha: 20 },
    };
    const answers = new Map<string, SavedAnswer>();
    const add = (slot: string, key: OperationKey, value: unknown) =>
      answers.set(slot, { value, calculatedAt: "madeup", sourceVersion: sourceVersion(key) });
    for (const { slot, operation } of DHAN_YOG_PLAN.slots) {
      if (operation !== "sub_vdasha")
        add(slot, operation, read(numbers[operation]!, operation, birthOf(wartime)));
    }
    const main = answers.get("major_vdasha")!.value as readonly DashaPeriod[];
    const periods = outlookPeriods(
      main,
      "2026-12-25T05:20:03.911Z",
      windowOf(wartime, 0).reachOfPeriods,
    );
    // The five years touch one main period only, so one list was asked.
    expect(periods).toHaveLength(1);
    add(
      "sub_vdasha.1",
      "sub_vdasha",
      read(21, "sub_vdasha", { kind: "period", birth: wartime, period: periods[0] }),
    );
    let verdict = "good";
    try {
      const window = windowOf(wartime, 0);
      const more = {
        ...{ isExact: true, offsetConfirmed: false, coversOutlook: true },
        mode: "live",
      } as const;
      buildResult({ plan: DHAN_YOG_PLAN, answers, window, ...more, birthMs: birthMs(wartime) });
    } catch (error) {
      verdict = String((error as AstrologyError).detail);
    }
    expect(verdict).toBe("good");
  });
});

describe.runIf(existsSync(SAVED))("the saved real answers", () => {
  const birth = {
    ...{ year: 1990, month: 5, day: 10, hour: 19, minute: 55 },
    ...{ latitude: 19.07, longitude: 72.88, timezone: 5.5 },
  };
  const saved = () =>
    readFileSync(SAVED, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { path: string; status: number; body: string });
  const read = (path: string, key: OperationKey, question: object = { kind: "birth", birth }) => {
    const row = saved().findLast((r) => r.path === path && r.status === 200)!;
    return OPERATIONS[key].check(JSON.parse(row.body), new AnswerReader(), question as never);
  };
  it("fit our own sky, points and strengths", () => {
    const planets = read("planets", "planets") as Positions;
    expect(() => mustFit("planets", planets, { birth })).not.toThrow();
    const sky = skyAt(Date.parse("1990-05-10T14:25:00.000Z"));
    const apart = planets.planets.map((p) => degreesApart(p.degree, sky[p.planet].degree));
    // A paid value itself must never appear in a message, so only the verdict is compared.
    expect(apart.every((a) => a < 0.001)).toBe(true);
    const { said, ours } = combustIn(planets);
    expect(said.join() === ours.join()).toBe(true);
    for (const key of ["shadbala", "sarvashtak", "bhavabala", "major_vdasha"] as const) {
      expect(() => mustFit(key, read(key, key), { birth, planets }), key).not.toThrow();
    }
  });

  it("become the common format, with nothing left over", () => {
    const answers = new Map<string, SavedAnswer>();
    const add = (slot: string, key: OperationKey, value: unknown) =>
      answers.set(slot, { value, calculatedAt: "madeup", sourceVersion: sourceVersion(key) });
    for (const { slot, operation } of DHAN_YOG_PLAN.slots) {
      if (operation === "sub_vdasha") continue;
      add(slot, operation, read(OPERATIONS[operation].path, operation));
    }
    const main = answers.get("major_vdasha")!.value as readonly DashaPeriod[];
    outlookPeriods(main, "2026-12-24T12:00:00.000Z", windowOf(birth, 0).reachOfPeriods).forEach(
      (period, at) => {
        const path = `sub_vdasha/${period.planet.toLowerCase()}`;
        add(
          `sub_vdasha.${at + 1}`,
          "sub_vdasha",
          read(path, "sub_vdasha", { kind: "period", birth, period }),
        );
      },
    );
    let verdict = "good";
    try {
      const window = windowOf(birth, 0);
      const more = {
        ...{ isExact: true, offsetConfirmed: false, coversOutlook: true },
        mode: "live",
      } as const;
      buildResult({ plan: DHAN_YOG_PLAN, answers, window, ...more, birthMs: birthMs(birth) });
    } catch (error) {
      // The code of the check only, never a paid value.
      verdict = String((error as AstrologyError).detail);
    }
    expect(verdict).toBe("good");
  });
});
