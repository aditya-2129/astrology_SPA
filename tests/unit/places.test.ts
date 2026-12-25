import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isKnownZone } from "@arthaveda/core";
import {
  MAX_TOWN_MATCHES,
  TOWNS_CHECKSUM,
  findTowns,
  getTown,
  readTowns,
  townLabel,
} from "@arthaveda/places";
import { describe, expect, it } from "vitest";

const labels = (query: string) => findTowns(query).map(townLabel);
const FILE = readFileSync(
  join(import.meta.dirname, "../../packages/places/src/data/towns.ts"),
  "utf8",
);

describe("finding a birthplace (P)", () => {
  it("shows both towns called Aurangabad so that a person can tell them apart", () => {
    expect(labels("Aurangabad").slice(0, 2)).toEqual([
      "Aurangabad, Aurangabad district, Maharashtra, India",
      "Aurangabad, Aurangabad district, Bihar, India",
    ]);
    expect(labels("aurangabad, bihar")).toEqual(["Aurangabad, Aurangabad district, Bihar, India"]);
  });

  it("shows the same name in two countries, and twice in one district", () => {
    expect(labels("Hyderabad")).toEqual(
      expect.arrayContaining([
        "Hyderabad, Hyderabad district, Telangana, India",
        "Hyderabad, Hyderabad district, Sindh, Pakistan",
      ]),
    );
    const same = labels("Uniara");
    expect(same).toHaveLength(2);
    expect(new Set(same).size).toBe(2);
  });

  it.each([
    ["Bombay", "Mumbai"],
    ["Allahabad", "Prayagraj"],
    ["Poona", "Pune"],
    ["मुंबई", "Mumbai"],
    ["वाराणसी", "Varanasi"],
    ["  NEW   YORK ", "New York City"],
    ["Zurich", "Zürich"],
  ])("knows %s", (typed, name) => {
    expect(findTowns(typed)[0]?.name).toBe(name);
  });

  it("puts larger towns first, whole names before beginnings, and stops at ten", () => {
    const all = findTowns("Rampur");
    expect(all).toHaveLength(MAX_TOWN_MATCHES);
    expect(townLabel(all[0]!)).toBe("Rampur, Rampur district, Uttar Pradesh, India");
    expect(findTowns("New York")[0]!.country).toBe("US");
  });

  it.each([
    ["Tiruwannamalai", "Tiruvannamalai, Tiruvannamalai district, Tamil Nadu, India"],
    ["Kolhapoor", "Kolhapur, Kolhapur district, Maharashtra, India"],
    ["Zansi", "Jhansi, Jhansi district, Uttar Pradesh, India"],
    ["Lukhnow", "Lucknow, Lucknow district, Uttar Pradesh, India"],
    ["Vijaywada", "Vijayawada, NTR, Andhra Pradesh, India"],
    ["Banglore", "Bengaluru, Bangalore Urban, Karnataka, India"],
    ["Kanpru", "Kanpur, Kanpur district, Uttar Pradesh, India"],
    ["Aurangabad, Maharashta", "Aurangabad, Aurangabad district, Maharashtra, India"],
  ])("understands the spelling %s", (typed, label) => {
    expect(labels(typed)[0]).toBe(label);
  });

  it("offers other spellings after the exact ones, and never a second time", () => {
    // An old name of Himatnagar, and nearly that of the much larger Ahmednagar.
    expect(findTowns("Ahmadnagar").map((t) => t.name)).toEqual(
      expect.arrayContaining(["Himatnagar", "Ahilyanagar"]),
    );
    for (const typed of ["Wardha", "Kanpur", "Nashik", "Aurangabad"]) {
      const found = findTowns(typed);
      expect(found[0]!.name).toBe(typed);
      expect(new Set(found.map((t) => t.id)).size).toBe(found.length);
    }
    // A name that is right gets no guesses.
    expect(labels("Kolhapur")).toEqual(["Kolhapur, Kolhapur district, Maharashtra, India"]);
    // Neither do short words or another state.
    expect(findTowns("Pnue")).toEqual([]);
    expect(findTowns("Kolhapoor, Bihar")).toEqual([]);
  });

  it.each(["", " ", "a", ",", "411001", "9000000001", "|", "\t", "x".repeat(81), ".*", "zzzzzz"])(
    "finds nothing for %j",
    (typed) => expect(findTowns(typed)).toEqual([]),
  );

  it("accepts only a known number as a choice", () => {
    const [town] = findTowns("Nashik");
    expect(getTown(town!.id)).toBe(town);
    for (const id of ["", "0", "-1", "999999999", "__proto__", "constructor", 1, null, {}]) {
      expect(getTown(id)).toBeNull();
    }
  });

  it("has no two towns that look the same, and only usable rows", () => {
    const { entries } = readTowns(/`([^`]*)`;\n$/.exec(FILE)![1]!);
    expect(entries.length).toBeGreaterThan(38_000);
    const seen = new Set<string>();
    const zones = new Set<string>();
    const bad: string[] = [];
    for (const { town } of entries) {
      const label = townLabel(town);
      if (seen.has(label)) bad.push(`twice: ${label}`);
      seen.add(label);
      zones.add(town.zone);
      const fine =
        /^\d+$/.test(town.id) &&
        !/[<>;"\t\n]/.test(label) &&
        Math.abs(town.latitude) <= 90 &&
        Math.abs(town.longitude) <= 180;
      if (!fine) bad.push(label);
    }
    expect(bad).toEqual([]);
    expect([...zones].filter((zone) => !isKnownZone(zone))).toEqual([]);
  });

  it("is the file that was checked, with its source and licence", () => {
    const text = /`([^`]*)`;\n$/.exec(FILE)![1]!;
    expect(createHash("sha256").update(text).digest("hex")).toBe(TOWNS_CHECKSUM);
    expect(FILE).toContain("https://www.geonames.org");
    expect(FILE).toContain("https://creativecommons.org/licenses/by/4.0/");
  });
});
