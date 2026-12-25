/** Answers become one common format: groups N and F of the Phase 08 plan. No network. */
import { describe, expect, it } from "vitest";
import {
  AstrologyError,
  DHAN_YOG_PLAN,
  KARANAS,
  NAKSHATRAS,
  TITHIS,
  YOGAS,
  buildResult,
  mustFit,
  prepareCall,
  sendCall,
  createSimulatedSender,
  expectedFindings,
  mustBeComplete,
  mustNotNameAnother,
  omittedWithoutTime,
  runCalculation,
  settleBirth,
  type BirthInput,
  type CalculationResult,
  type OperationKey,
  type Positions,
  type Finding,
  type ResultInput,
  type SavedAnswer,
} from "@arthaveda/astrology";
import { birthMs, risingDegrees, type TimeMargin } from "@arthaveda/core";
import { readBirthOf, scopedStore, type MadeUpBirth } from "@arthaveda/database";
import reference from "../fixtures/reference-births.json" with { type: "json" };
import { BIRTH, LEASE, NOW, TOWN, astrologyFixture } from "./astrology-fixture.ts";

async function calculate(birth: MadeUpBirth) {
  const f = astrologyFixture();
  const c = await f.claimed("w1", birth);
  const sender = createSimulatedSender();
  const { store, keys, clock } = f;
  const outcome = await runCalculation({ store, sender, keys, leaseSeconds: LEASE, clock }, c);
  const reader = { store: scopedStore(store, "birth_reader"), cipher: keys.cipher };
  const settled = settleBirth(await readBirthOf(reader, c.order), clock.nowMs());
  return { f, c, sender, outcome, settled };
}
async function done(birth: MadeUpBirth) {
  const all = await calculate(birth);
  const { outcome, settled } = all;
  if (outcome.status !== "done") throw new Error(JSON.stringify(outcome));
  if (settled.kind !== "ready") throw new Error(settled.code);
  const input: ResultInput = {
    plan: DHAN_YOG_PLAN,
    ...settled,
    answers: outcome.answers,
    mode: "simulated",
    birthMs: birthMs(settled.birth),
    coversOutlook: true,
  };
  return { ...all, outcome, input, result: outcome.result };
}
const settledOf = (input: ResultInput) => input as unknown as { birth: BirthInput };
const value = <T>(result: CalculationResult, id: string) => result.findings[id]!.value as T;
const detailOf = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return (error as AstrologyError).detail;
  }
  return "accepted";
};
const rough = (marginMinutes: TimeMargin, over: Partial<MadeUpBirth> = {}): MadeUpBirth => ({
  ...BIRTH,
  precision: "approximate",
  marginMinutes,
  ...over,
});
const madeUp = (b: (typeof reference.births)[number]): MadeUpBirth => ({
  birthDate: b.date,
  birthTime: b.time,
  clock: "first",
  place: { offsetStatus: "confirmed" },
  town: {
    ...TOWN,
    latitude: b.latitude,
    longitude: b.longitude,
    zone:
      { R9: "America/New_York", R10: "Europe/London", R11: "Asia/Kathmandu" }[b.id] ??
      (b.id === "R12" ? "Australia/Sydney" : "Asia/Kolkata"),
  },
});

/** What this plan never buys, apart from what is missing for another reason. */
const split = (omitted: Readonly<Record<string, string>>) => {
  const all = Object.entries(omitted);
  return {
    bought: Object.fromEntries(all.filter(([, reason]) => reason !== "not_bought")),
    unbought: all.filter(([, reason]) => reason === "not_bought").map(([id]) => id.split(".")[0]),
  };
};

describe("one common format (N)", () => {
  it.each(reference.births)("holds every part for $id, $place", async (birth) => {
    const { result, sender } = await done(madeUp(birth));
    const subLists = sender.requests.filter((r) => r.startsWith("sub_vdasha")).length;
    expect(() => mustBeComplete(result, expectedFindings(subLists))).not.toThrow();
    expect(result.time).toEqual({ precision: "exact", marginMinutes: 0, offsetConfirmed: true });
    const { bought, unbought } = split(result.omitted);
    expect(new Set(unbought)).toEqual(new Set(["d2", "d4", "d10", "strength"]));
    expect(bought).toEqual({
      annual_charts: "not_supported",
      doshas: "not_supported",
      remedies: "not_supported",
      transits: "not_verified",
    });
    // Each planet stands in one house of each chart, and the house names it.
    for (const chart of ["d1", "d9"]) {
      const houses = Array.from({ length: 12 }, (_, at) =>
        value<{ planets: string[]; sign: string }>(result, `${chart}.house.${at + 1}`),
      );
      expect(houses.flatMap((h) => h.planets)).toHaveLength(9);
      expect(houses[0]!.sign).toBe(value<{ sign: string }>(result, `${chart}.ascendant`).sign);
      const sun = value<{ house: number; sign: string }>(result, `${chart}.planet.sun`);
      expect(houses[sun.house - 1]).toMatchObject({ sign: sun.sign });
      expect(houses[sun.house - 1]!.planets).toContain("sun");
    }
    // Text from the provider is never a finding, and nothing tells the birth.
    const text = JSON.stringify(result);
    for (const word of [birth.date, `"${birth.time}"`, "latitude", "Nakshatra", "Sun"]) {
      expect(text).not.toContain(word);
    }
  });

  it("says for each finding where it came from and how it was checked", async () => {
    const { result, f } = await done(BIRTH);
    const checked: Record<string, Set<string>> = {};
    for (const [id, finding] of Object.entries<Finding>(result.findings)) {
      const { source } = finding;
      expect(source).toMatchObject({
        calculatedAt: f.clock.nowIso(),
        mode: "simulated",
        mappingVersion: 1,
      });
      expect(DHAN_YOG_PLAN.slots.map((s) => s.operation)).toContain(source.operation);
      (checked[source.checked] ??= new Set()).add(id.split(".").slice(0, 2).join("."));
    }
    expect([...checked.provider_only!]).toEqual(["d1.combust"]);
    expect([...checked.consistent!]).toEqual(["strength.planet"]);
    expect(checked.recalculated).toContain("points.sign");
  });

  it("is the same again from the same answers, in any order", async () => {
    const { input, result } = await done(BIRTH);
    expect(buildResult(input)).toEqual(result);
    const answers = new Map([...input.answers].reverse());
    expect(buildResult({ ...input, answers })).toEqual(result);
  });

  it("marks what one minute would change", async () => {
    const all = await Promise.all(reference.births.map((b) => done(madeUp(b))));
    const near = all.flatMap(({ result, input }) =>
      Object.entries(result.findings).filter(([id, { certainty }]) => {
        if (id === "d9.ascendant") {
          const stays = input.window.divided("horo_chart_d9", "Ascendant");
          expect(certainty).toBe(stays ? "certain" : "near_border");
        }
        return certainty === "near_border";
      }),
    );
    expect(near.length).toBeGreaterThan(0);
    for (const { result } of all) {
      const { start } = value<{ start: Record<string, string> }>(result, "dasha.main.2");
      expect(start.earliest! <= start.date! && start.date! <= start.latest!).toBe(true);
    }
  });
});

describe("never more certain than it is", () => {
  const at = (birthDate: string, birthTime: string, over: Partial<MadeUpBirth> = {}) =>
    done({ ...BIRTH, birthDate, birthTime, place: { offsetStatus: "confirmed" }, ...over });

  it("a house is not certain while a planet in it, or next door, stands on a border", async () => {
    let open = 0;
    let strengths = 0;
    for (let n = 0; n < 40; n += 1) {
      const day = String(1 + (n % 28)).padStart(2, "0");
      const { result } = await at(
        `19${70 + (n % 30)}-0${1 + (n % 9)}-${day}`,
        `${10 + (n % 13)}:07`,
      );
      const found = Object.entries(result.findings);
      // The strengths are made of the signs of all planets.
      if (found.some(([id, f]) => /^d1\.planet/.test(id) && f.certainty === "near_border")) {
        strengths += 1;
        const sure = found.filter(([id, f]) => /^strength/.test(id) && f.certainty === "certain");
        expect(sure).toEqual([]);
      }
      for (const chart of ["d1", "d9"]) {
        for (let house = 1; house <= 12; house += 1) {
          const found = result.findings[`${chart}.house.${house}`]!;
          const { planets } = found.value as { planets: string[] };
          const near = planets.filter(
            (p) => result.findings[`${chart}.planet.${p}`]!.certainty === "near_border",
          );
          if (near.length === 0) continue;
          open += 1;
          expect(found.certainty).toBe("near_border");
        }
      }
    }
    expect(open).toBeGreaterThan(5);
    expect(strengths).toBeGreaterThan(0);
  });

  it("a planet that turns around within the time has no direction", async () => {
    // Mercury turned within these days of 1990. Somewhere in them it stands still.
    const directions = new Set<unknown>();
    for (let hour = 0; hour < 24 * 4; hour += 3) {
      const day = 21 + Math.floor(hour / 24);
      const time = `${String(hour % 24).padStart(2, "0")}:10`;
      const { result } = await at(`1990-04-${day}`, time);
      directions.add(value<{ isRetrograde: unknown }>(result, "d1.planet.mercury").isRetrograde);
    }
    expect(directions).toEqual(new Set([false, null, true]));
  });

  it("very old: the years after the last period are named as left out", async () => {
    const { result } = await at("1907-06-01", "04:47");
    expect(result.omitted["dasha.sub.1.1"]).toBe("periods_ended");
    const partly = (await at("1912-03-05", "04:47")).result;
    expect(partly.findings["dasha.sub.1.1"]).toBeDefined();
    expect(partly.omitted["dasha.sub.2.9"]).toBe("periods_ended");
  });

  it("far north, the ascendant is compared too", async () => {
    const town = { ...TOWN, latitude: 60.17, longitude: 24.94, zone: "Europe/Helsinki" };
    const { input } = await at("1987-11-23", "06:47", { town });
    const { birth } = settledOf(input);
    const planets = input.answers.get("planets")!.value as Positions;
    const fits = (degree: number) =>
      detailOf(() =>
        mustFit("planets", { ...planets, ascendant: { ...planets.ascendant, degree } }, { birth }),
      );
    expect(fits(planets.ascendant.degree)).toBe("accepted");
    // The other usual way to measure latitude is accepted as well.
    const both = risingDegrees(birth);
    expect(both).toHaveLength(2);
    expect(both.map(fits)).toEqual(["accepted", "accepted"]);
    expect(fits((planets.ascendant.degree + 20) % 360)).toBe("ascendant_differs");
  });
});

describe("a rough time (M)", () => {
  it("leaves out the strengths, buys nothing for them and names every reason", async () => {
    const { result, sender } = await done(rough(5));
    for (const path of ["shadbala", "bhavabala"]) expect(sender.requests).not.toContain(path);
    expect(sender.requests.length).toBeLessThanOrEqual(8);
    expect(result.time).toEqual({
      precision: "approximate",
      marginMinutes: 5,
      offsetConfirmed: false,
    });
    for (const id of ["strength.planet.sun", "panchang.yoga"]) {
      expect(result.omitted[id]).toBe("needs_exact_time");
    }
    expect(result.omitted["strength.house.7"]).toBe("not_bought");
    expect(result.findings["d1.ascendant"]!.certainty).toBe("certain");
    const certainties = new Set(Object.values(result.findings).map((x) => x.certainty));
    expect(certainties).not.toContain("near_border");
  });

  it("keeps only what is the same at every minute of the margin", async () => {
    let compared = 0;
    for (const birthTime of ["04:47", "09:30", "13:15", "18:40", "22:05"]) {
      for (const margin of [5, 15] as const) {
        const about = await calculate(rough(margin, { birthTime }));
        if (about.outcome.status !== "done") continue;
        const { findings } = about.outcome.result;
        for (const by of [-margin, margin]) {
          const [hour, minute] = birthTime.split(":").map(Number) as [number, number];
          const at = hour * 60 + minute + by;
          const other = `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;
          const { result } = await done({ ...BIRTH, birthTime: other });
          for (const [id, { value: is, certainty }] of Object.entries(findings)) {
            const was = result.findings[id]!.value as Record<string, unknown>;
            const now = is as Record<string, unknown>;
            if (certainty === "range") {
              const start = now.start as Record<string, string>;
              const { date } = was.start as Record<string, string>;
              expect(start.earliest! <= date! && date! <= start.latest!, id).toBe(true);
              continue;
            }
            for (const [key, part] of Object.entries(now)) {
              if (["degree", "within", "isRetrograde", "isComplete"].includes(key)) continue;
              if (key === "house" && part === null) continue;
              if (key === "planets" && now.isComplete === false) {
                expect(was.planets, id).toEqual(expect.arrayContaining(part as string[]));
              } else expect(was[key], `${id}.${key} ${birthTime} ${by}`).toEqual(part);
              compared += 1;
            }
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(1_000);
  });

  it("makes no report when two signs may have been rising, and none without a time", async () => {
    const wide = await calculate(rough(60));
    expect(wide.outcome).toMatchObject({ status: "held", code: "birth_time_needed" });
    expect(wide.sender.requests).toEqual([]);
    const left = omittedWithoutTime();
    expect(left["d1.ascendant"]).toBe("time_unknown");
    expect(left.transits).toBe("not_verified");
  });
});

describe("answers that contradict each other (F)", () => {
  const changed = (input: ResultInput, slot: string, change: (value: never) => unknown) => {
    const before = input.answers.get(slot)!;
    const after: SavedAnswer = {
      ...before,
      value: change(structuredClone(before.value) as never),
    };
    return { ...input, answers: new Map([...input.answers, [slot, after]]) };
  };

  it("are refused, and never picked from", async () => {
    const { input } = await done(BIRTH);
    const names = (word: string) =>
      changed(input, "astro_details", (v: { tithi: string }) => ({ ...v, tithi: word }));
    // Another word for the same day is no contradiction.
    expect(detailOf(() => buildResult(names("Something Else")))).toBe("accepted");
    const own = value<string>(buildResult(input), "panchang.tithi");
    const other = TITHIS.find((t) => t !== own)!;
    expect(detailOf(() => buildResult(names(other)))).toBe("day_name");
    const ayanamsha = changed(input, "birth_details", (v: object) => ({ ...v, ayanamsha: 22.4 }));
    expect(detailOf(() => buildResult(ayanamsha))).toBe("result_ayanamsha");
    const version = {
      ...input,
      answers: new Map([...input.answers].map(([k, v]) => [k, { ...v, sourceVersion: "x" }])),
    };
    expect(detailOf(() => buildResult(version))).toBe("result_source");
  });

  it("one moved planet, or a part of another person, does not fit", async () => {
    const birth: BirthInput = {
      ...{ year: 1987, month: 11, day: 23, hour: 4, minute: 47 },
      ...{ latitude: 21.17, longitude: 72.83, timezone: 5.5 },
    };
    const someone: BirthInput = { ...birth, year: 1975, month: 4, day: 9, hour: 13 };
    const answer = async (key: OperationKey, of: BirthInput) => {
      const question = { kind: "birth", birth: of } as const;
      const call = prepareCall(key, question, { mode: "simulated", nowMs: Date.parse(NOW) });
      return (await sendCall(call, createSimulatedSender(), 1_000)).value;
    };
    const planets = (await answer("planets", birth)) as Positions;
    const moved = (by: number): Positions => ({
      ...planets,
      planets: planets.planets.map((p) =>
        p.planet === "Moon" ? { ...p, degree: (p.degree + by) % 360 } : p,
      ),
    });
    const fits = (key: OperationKey, value: unknown) =>
      detailOf(() => mustFit(key, value, { birth, planets }));
    expect([1, 0.1, 0.001].map((by) => fits("planets", moved(by)))).toEqual([
      "planet_differs",
      "planet_differs",
      "accepted",
    ]);
    for (const [key, code] of [
      ["sarvashtak", "points_differ"],
      ["shadbala", "strength_differs"],
      ["major_vdasha", "period"],
      ["horo_chart_d9", "chart_differs"],
    ] as const) {
      expect(fits(key, await answer(key, birth)), key).toBe("accepted");
      expect(fits(key, await answer(key, someone)), key).toContain(code);
    }
  });

  it("a missing or additional part is never passed over", async () => {
    const { result, sender } = await done(BIRTH);
    const lists = sender.requests.filter((r) => r.startsWith("sub_vdasha")).length;
    const expected = expectedFindings(lists);
    const findings = { ...result.findings };
    delete findings["points.sign.leo"];
    const refused = (part: Partial<CalculationResult>) =>
      detailOf(() => mustBeComplete({ ...result, ...part }, expected));
    expect(refused({ findings })).toBe("result_incomplete");
    expect(refused({ omitted: { ...result.omitted, "d1.ascendant": "time_unknown" } })).toBe(
      "result_incomplete",
    );
    expect(refused({ omitted: { ...result.omitted, transit: "not_verified" } })).toBe(
      "result_unknown_part",
    );
  });
});

describe("names", () => {
  it("are complete and different", () => {
    expect([NAKSHATRAS, TITHIS, YOGAS, KARANAS].map((n) => new Set(n).size)).toEqual([
      27, 30, 27, 11,
    ]);
    expect(KARANAS).toHaveLength(60);
  });

  it("accept the spellings of AstrologyAPI and refuse another name", () => {
    const at = (name: (typeof NAKSHATRAS)[number]) => NAKSHATRAS.indexOf(name);
    for (const [word, name] of [
      ["Bharni", "bharani"],
      ["Uttra Shadha", "uttara_ashadha"],
      ["Purva Shadha", "purva_ashadha"],
      ["Ashwini", "ashwini"],
      ["Sravana", "shravana"],
    ] as const) {
      const other = at(name) === 5 ? 6 : 5;
      expect(detailOf(() => mustNotNameAnother(word, NAKSHATRAS, at(name), "x"))).toBe("accepted");
      expect(detailOf(() => mustNotNameAnother(word, NAKSHATRAS, other, "x"))).toBe("x");
    }
  });
});
