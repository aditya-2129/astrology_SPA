/** Town, time and clock questions of the order form: groups P, T, M and L of the Phase 08 plan. */
import { describe, expect, it } from "vitest";
import { getTown } from "@arthaveda/places";
import { MUMBAI, Shopper, checkoutFixture, details, recording } from "./checkout-fixture.ts";

async function shop() {
  const steps: string[][] = [];
  const f = await checkoutFixture({
    wrap: (store) => {
      const seen = recording(store);
      steps.push(seen.steps);
      return seen.store;
    },
  });
  const shopper = new Shopper(f);
  const places = (query: unknown) => shopper.call("POST checkout/places", "", { body: { query } });
  const idOf = async (query: string, label: string) => {
    const { towns } = (await places(query)).data as { towns: { id: string; label: string }[] };
    return towns.find((t) => t.label === label)!.id;
  };
  const birth = (over: Record<string, unknown> = {}) =>
    shopper.call("POST checkout/birth", "", {
      body: {
        birthDate: "1990-05-10",
        timePrecision: "exact",
        birthTime: "19:55",
        placeId: MUMBAI,
        ...over,
      },
    });
  return { f, shopper, places, idOf, birth, steps };
}

describe("finding a town (P)", () => {
  it("shows same names with district and state, sends no coordinates and saves nothing", async () => {
    const { places, steps, f } = await shop();
    const before = structuredClone(f.store.snapshot().tables);
    const answer = await places("aurangabad");
    const labels = answer.data.towns.map((t: { label: string }) => t.label);
    expect(labels).toContain("Aurangabad, Aurangabad district, Bihar, India");
    expect(labels).toContain("Aurangabad, Aurangabad district, Maharashtra, India");
    for (const town of answer.data.towns) expect(Object.keys(town).sort()).toEqual(["id", "label"]);
    expect((await places("London")).data.towns.length).toBeLessThanOrEqual(10);
    for (const nothing of ["411001", "9000000001", "x", "", "<b>"]) {
      expect((await places(nothing)).data.towns, nothing).toEqual([]);
    }
    expect(f.store.snapshot().tables).toEqual(before);
    expect(steps.flat()).toEqual([]);
  });

  it("refuses anything but a short text, and foreign pages", async () => {
    const { places, shopper } = await shop();
    for (const wrong of [null, 5, ["Pune"], { a: 1 }, "x".repeat(81)]) {
      expect((await places(wrong)).code).toBe("invalid_request");
    }
    const more = { body: { query: "Pune", limit: 1000 } };
    expect((await shopper.call("POST checkout/places", "", more)).code).toBe("invalid_request");
    for (const route of ["POST checkout/places", "POST checkout/birth"] as const) {
      const foreign = await shopper.call(route, "", {
        body: { query: "Pune" },
        headers: { origin: "https://example.com", "sec-fetch-site": "cross-site" },
      });
      expect(foreign.status).toBe(403);
    }
  });

  it("an unknown town, or coordinates sent by a browser, never become an order", async () => {
    const { birth, shopper, f } = await shop();
    for (const placeId of ["0", "999999999", "1275339 ", "__proto__"]) {
      expect((await birth({ placeId })).body.fields).toEqual({ place: "missing" });
    }
    const { ref } = (await shopper.start()).data as { ref: string };
    const given = { ...details().subject, latitude: 1, longitude: 1, offsetSeconds: 0 } as never;
    expect((await shopper.submit(ref, { subject: given })).code).toBe("invalid_request");
    expect(f.rows("orders")).toEqual([]);
  });
});

describe("the clock (T)", () => {
  it.each([
    ["midnight", "1985-08-15", "00:00", 19_800],
    ["the last minute of a year", "1999-12-31", "23:59", 19_800],
    ["a leap day", "1988-02-29", "06:40", 19_800],
  ])("%s", async (_name, birthDate, birthTime, offsetSeconds) => {
    const { birth } = await shop();
    expect((await birth({ birthDate, birthTime })).data).toEqual({
      place: "Mumbai, Maharashtra, India",
      offsetSeconds,
      needsCheck: false,
      leftOut: [],
    });
  });

  it("abroad, by the rules of that year", async () => {
    const { birth, idOf } = await shop();
    const newYork = await idOf("New York", "New York City, New York, United States");
    const at = (placeId: string, birthDate: string, birthTime: string, clock?: string) =>
      birth({ placeId, birthDate, birthTime, ...(clock ? { clock } : {}) });
    expect((await at(newYork, "1982-07-04", "09:15")).data.offsetSeconds).toBe(-14_400);
    expect((await at(newYork, "1982-01-04", "09:15")).data.offsetSeconds).toBe(-18_000);
    // Set forward: there was no 02:30. Set back: 01:30 came twice.
    expect((await at(newYork, "1987-04-05", "02:30")).body.fields).toEqual({
      birthTime: "clock_never",
    });
    expect((await at(newYork, "1987-10-25", "01:30")).body.fields).toEqual({
      clock: "clock_twice",
    });
    expect((await at(newYork, "1987-10-25", "01:30", "first")).data.offsetSeconds).toBe(-14_400);
    expect((await at(newYork, "1987-10-25", "01:30", "second")).data.offsetSeconds).toBe(-18_000);
    expect((await at(newYork, "1987-10-25", "01:30", "unknown")).data.needsCheck).toBe(true);
    expect((await at(newYork, "1987-10-25", "01:30", "third")).code).toBe("invalid_request");
  });

  it("one minute from another rising sign, it says so and takes no order", async () => {
    const { birth, shopper, f } = await shop();
    // At 06:10 the sign changes in Mumbai. Twenty minutes later it is certain.
    const onBorder = { birthDate: "1988-02-29", birthTime: "06:10" };
    expect((await birth(onBorder)).body.fields).toEqual({ birthTime: "rising_on_border" });
    expect((await birth({ ...onBorder, birthTime: "06:30" })).body.ok).toBe(true);
    const { ref } = (await shopper.start()).data as { ref: string };
    const given = { ...details().subject, ...onBorder } as never;
    expect((await shopper.submit(ref, { subject: given })).code).toBe("invalid_details");
    expect(f.rows("orders")).toEqual([]);
  });

  it("under Portugal or France, a person looks at the clock first", async () => {
    const { birth, places } = await shop();
    for (const [query, birthDate] of [
      ["Panaji", "1950-06-01"],
      ["Puducherry", "1949-06-01"],
      ["Mahe, Kerala", "1949-06-01"],
      ["Yanam", "1949-06-01"],
      ["Chandannagar", "1950-06-01"],
      ["Abbaspur, Jammu", "1990-06-01"],
    ] as const) {
      const placeId = (await places(query)).data.towns[0].id;
      const answer = await birth({ placeId, birthDate, birthTime: "12:20" });
      expect(answer.data?.needsCheck, query).toBe(true);
    }
    const placeId = (await places("Panaji")).data.towns[0].id;
    expect(
      (await birth({ placeId, birthDate: "1990-06-01", birthTime: "12:20" })).data.needsCheck,
    ).toBe(false);
  });

  it("a day that never was, a child, and values that contradict each other", async () => {
    const { birth } = await shop();
    expect((await birth({ birthDate: "1987-02-29" })).body.fields).toHaveProperty("birthDate");
    expect((await birth({ birthDate: "2015-02-28" })).body.fields).toEqual({
      birthDate: "under_age",
    });
    for (const wrong of [
      { timePrecision: "unknown" },
      { marginMinutes: 5 },
      { offsetSeconds: 19_800 },
    ]) {
      expect((await birth(wrong)).code).toBe("invalid_request");
    }
  });
});

describe("how close the time is (M)", () => {
  it("names what is left out, and refuses what cannot be calculated", async () => {
    const { birth, shopper, f } = await shop();
    const about = (marginMinutes: number, birthTime = "19:55") =>
      birth({ timePrecision: "approximate", marginMinutes, birthTime });
    expect((await about(5)).data.leftOut).toEqual(["strengths", "day_parts", "changing"]);
    expect((await about(7)).body.fields).toEqual({ timeMargin: "missing" });
    // A sign rises for about two hours, so within an hour it is certain for almost nobody.
    const answers = [];
    for (let hour = 0; hour < 24; hour += 2) {
      answers.push((await about(60, `${String(hour).padStart(2, "0")}:10`)).code);
    }
    expect(answers).toContain("invalid_details");

    const { ref } = (await shopper.start()).data as { ref: string };
    const refused = await shopper.submit(ref, {
      subject: {
        relation: "self",
        birthDate: "1990-01-02",
        timePrecision: "unknown",
        placeId: MUMBAI,
      },
    });
    expect(refused.body.fields).toEqual({ timePrecision: "time_needed" });
    expect(f.rows("orders")).toEqual([]);
  });
});

describe("nothing typed is kept (L)", () => {
  it("not in logs, answers with an error, or rows", async () => {
    const { f, places, birth, shopper } = await shop();
    await places("Madeupville");
    await places("Madeupville".repeat(9));
    await birth({ birthDate: "1987-02-29", birthTime: "04:47" });
    const errors = [
      await birth({ birthTime: "25:61" }),
      await birth({ placeId: "Madeupville" }),
      await shopper.call("POST checkout/birth", "", { raw: '{"birthDate":"1987-11-23",' }),
    ];
    const ref = await shopper.order();
    const text = JSON.stringify([
      f.logs,
      errors.map((e) => e.body),
      f.store.snapshot().tables,
      (await shopper.view(ref)).body,
    ]);
    const town = getTown(MUMBAI)!;
    for (const word of [
      ...["Madeupville", "1987-", "04:47", "25:61", "1990-01-02", "03:04", "Mumbai", MUMBAI],
      ...[String(town.latitude), String(town.longitude), "Asia/Kolkata"],
    ]) {
      expect(text, word).not.toContain(word);
    }
  });
});
