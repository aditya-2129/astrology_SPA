import {
  assertClockData,
  offsetText,
  possibleOffsets,
  settleOffset,
  type OffsetQuestion,
} from "@arthaveda/core";
import { describe, expect, it } from "vitest";

const NAGPUR = { zone: "Asia/Kolkata", latitude: 21.15, longitude: 79.09 };
const ask = (date: string, time: string, more: Partial<OffsetQuestion> = {}) =>
  settleOffset({ ...NAGPUR, date, time, ...more });
const found = (hours: number, doubt: string | null = null) => ({
  kind: "found",
  offsetSeconds: Math.round(hours * 3600),
  doubt,
});
const place = (zone: string, latitude = 50, longitude = 0) => ({ zone, latitude, longitude });

describe("historical time offsets (T)", () => {
  it.each([
    ["1990-05-10", "19:55"],
    ["1985-08-15", "00:00"],
    ["1999-12-31", "23:59"],
    ["2000-01-01", "00:00"],
    ["1988-02-29", "06:10"],
    ["2000-02-29", "23:59"],
    ["1970-01-01", "00:00"],
    ["1969-12-31", "23:59"],
    ["1950-06-01", "12:00"],
    ["1942-06-15", "12:00"],
  ])("India on %s at %s is +5:30", (date, time) => {
    expect(ask(date, time)).toEqual(found(5.5));
  });

  it.each([
    ["1943-07-01", "08:30"],
    ["1941-12-01", "00:00"],
    ["1945-09-01", "23:59"],
  ])("India during the war on %s is +6:30", (date, time) => {
    expect(ask(date, time)).toEqual(found(6.5));
  });

  it("holds every birth within a week of the four war changes", () => {
    for (const [date, hours] of [
      ["1941-09-24", 5.5],
      ["1941-10-08", 6.5],
      ["1942-05-08", 6.5],
      ["1942-05-22", 5.5],
      ["1942-08-25", 5.5],
      ["1942-09-08", 6.5],
      ["1945-10-08", 6.5],
      ["1945-10-22", 5.5],
    ] as const) {
      expect(ask(date, "12:00"), date).toEqual(found(hours, "war_change"));
    }
    for (const date of ["1941-09-23", "1941-10-09", "1945-10-07", "1945-10-23"]) {
      expect(ask(date, "12:00"), date).toMatchObject({ doubt: null });
    }
  });

  it("asks which one, when the clocks showed a time twice", () => {
    expect(ask("1945-10-14", "23:30")).toEqual({ kind: "twice" });
    expect(ask("1945-10-14", "23:30", { clock: "first" })).toMatchObject({ offsetSeconds: 23_400 });
    expect(ask("1945-10-14", "23:30", { clock: "second" })).toMatchObject({
      offsetSeconds: 19_800,
    });
    const york = place("America/New_York", 40.71, -74.01);
    expect(ask("1990-10-28", "01:30", york)).toEqual({ kind: "twice" });
    expect(ask("1990-10-28", "01:30", { ...york, clock: "first" })).toEqual(found(-4));
    expect(ask("1990-10-28", "01:30", { ...york, clock: "second" })).toEqual(found(-5));
    expect(ask("1990-10-28", "01:30", { ...york, clock: "unknown" })).toEqual(
      found(-4, "clock_unknown"),
    );
  });

  it("notices a time the clocks never showed", () => {
    expect(ask("1941-10-01", "00:30")).toEqual({ kind: "never" });
    expect(ask("1990-04-01", "02:30", place("America/New_York"))).toEqual({ kind: "never" });
    expect(ask("1986-01-01", "00:05", place("Asia/Kathmandu"))).toEqual({ kind: "never" });
    expect(ask("2011-12-30", "12:00", place("Pacific/Apia"))).toEqual({ kind: "never" });
  });

  it.each([
    ["America/New_York", "1982-07-04", -4],
    ["America/New_York", "1982-01-04", -5],
    ["Europe/London", "1970-01-15", 1],
    ["Europe/London", "1972-01-15", 0],
    ["Asia/Kathmandu", "1985-06-01", 5.5],
    ["Asia/Kathmandu", "1986-06-01", 5.75],
    ["Australia/Sydney", "1995-12-21", 11],
    ["Australia/Sydney", "1995-06-21", 10],
    ["Asia/Dubai", "1995-06-21", 4],
  ])("%s on %s", (zone, date, hours) => {
    expect(ask(date, "09:15", place(zone))).toEqual(found(hours));
  });

  it("does not trust old clocks where the data is weak", () => {
    expect(ask("1969-12-31", "09:00", place("Europe/London"))).toEqual(found(1, "before_1970"));
    expect(ask("1905-06-01", "09:00")).toEqual({
      kind: "found",
      offsetSeconds: 19_270,
      doubt: "before_1906",
    });
    const mumbai = { latitude: 19.07, longitude: 72.88 };
    const kolkata = { latitude: 22.56, longitude: 88.36 };
    expect(ask("1955-12-31", "09:00", mumbai)).toEqual(found(5.5, "city_time"));
    expect(ask("1956-01-01", "09:00", mumbai)).toEqual(found(5.5));
    expect(ask("1948-12-31", "09:00", kolkata)).toEqual(found(5.5, "city_time"));
    expect(ask("1949-01-01", "09:00", kolkata)).toEqual(found(5.5));
    expect(ask("1950-01-01", "09:00", { latitude: 18.52, longitude: 73.86 })).toEqual(found(5.5));
  });

  it("does not trust India's clock for places under Portugal or France, or filed elsewhere", () => {
    const ask = (state: string, date: string, zone = "Asia/Kolkata") => {
      const place = { zone, country: "IN", state, latitude: 15.5, longitude: 73.8 };
      const answer = settleOffset({ ...place, date, time: "09:00" });
      return answer.kind === "found" ? answer.doubt : answer.kind;
    };
    expect(ask("Goa", "1961-06-01")).toBe("foreign_rule");
    expect(ask("Goa", "1962-06-01")).toBeNull();
    expect(ask("Puducherry", "1950-06-01")).toBe("foreign_rule");
    expect(ask("Kerala", "1950-06-01")).toBeNull();
    expect(ask("Jammu and Kashmir", "1990-06-01", "Asia/Karachi")).toBe("zone_unclear");
  });

  it("notices a rough time that may lie on either side of a change", () => {
    const york = place("America/New_York");
    const at = (time: string, marginMinutes: number) =>
      ask("1990-04-01", time, { ...york, marginMinutes });
    expect(at("03:30", 15)).toEqual(found(-4));
    expect(at("03:30", 60)).toEqual(found(-4, "clock_change"));
  });

  it("refuses to work with other time zone data", () => {
    expect(() => assertClockData()).not.toThrow();
    expect(() => assertClockData([["Asia/Kolkata", "1943-07-01", 19_800]])).toThrow(
      "time zone data",
    );
    expect(() => assertClockData([["Not/AZone", "1943-07-01", 19_800]])).toThrow("time zone data");
    expect(possibleOffsets("Asia/Kolkata", "1990-01-01", "00:00")).toEqual([19_800]);
  });

  it("writes an offset the way people read it", () => {
    expect(offsetText(19_800)).toBe("UTC+5:30");
    expect(offsetText(-14_400)).toBe("UTC-4:00");
    expect(offsetText(19_270)).toBe("UTC+5:21:10");
  });
});
