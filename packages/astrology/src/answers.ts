/**
 * The check of every answer by itself. It returns our own small shape, or throws
 * `answer_invalid`. Sums and fixed relations are checked too, so a cut answer cannot pass. An
 * answer about somebody else can: `fit.ts` compares the answers with each other.
 */
import { dateText, type BirthInput, type DashaPeriod, type OperationInput } from "./input.ts";
import { AnswerReader, must, mustAgree, refuse } from "./reading.ts";
import {
  ASHTAKVARGA_TOTALS,
  DASHA_TOTAL_YEARS,
  DASHA_YEAR_DAYS,
  PADA_DEGREES,
  PLANETS,
  SARVASHTAK_TOTAL,
  SIGNS,
  SIGN_LORDS,
  VISIBLE_PLANETS,
  dashaOrderFrom,
  expectedAyanamsha,
  nakshatraLordOf,
  signOf,
  type Planet,
  type Sign,
} from "./zodiac.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface BirthFacts {
  readonly ayanamsha: number;
  readonly sunrise: string;
  readonly sunset: string;
}

export interface AstroFacts {
  readonly ascendant: Sign;
  readonly moonSign: Sign;
  readonly nakshatra: string;
  readonly nakshatraLord: Planet;
  readonly pada: number;
  readonly tithi: string;
  readonly yoga: string;
  readonly karana: string;
  readonly varna: string;
  readonly vashya: string;
  readonly yoni: string;
  readonly gana: string;
  readonly nadi: string;
  readonly yunja: string;
  readonly element: string;
  readonly paya: string;
  readonly nameLetters: string;
}

export interface PlanetPosition {
  readonly planet: Planet;
  readonly degree: number;
  readonly sign: Sign;
  readonly house: number;
  readonly nakshatra: string;
  readonly nakshatraLord: Planet;
  readonly pada: number;
  readonly speed: number;
  readonly retrograde: boolean;
  readonly combust: boolean;
  readonly state: string;
}

export interface Positions {
  readonly ascendant: {
    readonly degree: number;
    readonly sign: Sign;
    readonly nakshatra: string;
    readonly nakshatraLord: Planet;
    readonly pada: number;
  };
  readonly planets: readonly PlanetPosition[];
}

export interface DivisionalChart {
  readonly ascendant: Sign;
  /** Twelve signs, starting with the ascendant. */
  readonly signs: readonly { readonly sign: Sign; readonly planets: readonly Planet[] }[];
}

export interface PlanetStrength {
  readonly planet: Planet;
  readonly virupa: number;
  readonly required: number;
  readonly percent: number;
  readonly strong: boolean;
  /** A part of `sthana` that follows from the degree alone. */
  readonly exaltation: number;
  readonly parts: Readonly<
    Record<"sthana" | "dig" | "kala" | "cheshta" | "naisargika" | "drik", number>
  >;
}

export interface HouseStrength {
  readonly house: number;
  readonly sign: Sign;
  readonly virupa: number;
  readonly percent: number;
  readonly rank: number;
}

export interface SignPoints {
  readonly sign: Sign;
  readonly total: number;
  readonly points: Readonly<Record<keyof typeof ASHTAKVARGA_TOTALS, number>>;
}

export interface PlaceMatch {
  readonly name: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly zone: string;
  readonly country: string;
}

export interface OffsetFact {
  readonly timezone: number;
}

const birthOf = (input: OperationInput): BirthInput => {
  if (input.kind !== "birth" && input.kind !== "period") throw refuse("input_kind");
  return input.birth;
};

export function checkBirthDetails(raw: unknown, r: AnswerReader, input: OperationInput) {
  const birth = birthOf(input);
  const keys = ["year", "month", "day", "hour", "minute", "latitude", "longitude", "timezone"];
  const row = r.record(raw, [...keys, "sunrise", "sunset", "ayanamsha"], "birth_fields");
  // They repeat what they calculated with. Anything else would be somebody else's chart.
  for (const key of keys) {
    const got = r.number(row[key], -2200, 2200, "birth_repeat");
    mustAgree(got, birth[key as keyof BirthInput], 0.0001, "birth_repeat");
  }
  const clock = (value: unknown) => {
    const match = /^(\d{1,2}):(\d{1,2}):(\d{1,2})$/.exec(typeof value === "string" ? value : "");
    const [h, m, s] = (match ?? []).slice(1).map(Number);
    must(match !== null && h! < 24 && m! < 60 && s! < 60, "birth_sun_time");
    return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
  };
  const ayanamsha = r.number(row.ayanamsha, 20, 30, "birth_ayanamsha");
  mustAgree(ayanamsha, expectedAyanamsha(birth.year, birth.month), 0.03, "birth_ayanamsha");
  return {
    ayanamsha,
    sunrise: clock(row.sunrise),
    sunset: clock(row.sunset),
  } satisfies BirthFacts;
}

export function checkAstroDetails(raw: unknown, r: AnswerReader): AstroFacts {
  // Two of their field names are misspelt.
  const texts = {
    nakshatra: "Naksahtra",
    tithi: "Tithi",
    yoga: "Yog",
    karana: "Karan",
    varna: "Varna",
    vashya: "Vashya",
    yoni: "Yoni",
    gana: "Gan",
    nadi: "Nadi",
    yunja: "yunja",
    element: "tatva",
    paya: "paya",
    nameLetters: "name_alphabet",
  } as const;
  const row = r.record(
    raw,
    ["ascendant", "sign", "SignLord", "NaksahtraLord", "Charan", ...Object.values(texts)],
    "astro_fields",
  );
  const moonSign = r.oneOf(row.sign, SIGNS, "astro_sign");
  must(row.SignLord === SIGN_LORDS[moonSign], "astro_sign_lord");
  return {
    ascendant: r.oneOf(row.ascendant, SIGNS, "astro_ascendant"),
    moonSign,
    nakshatraLord: r.oneOf(row.NaksahtraLord, PLANETS, "astro_nakshatra_lord"),
    pada: r.whole(row.Charan, 1, 4, "astro_pada"),
    ...(Object.fromEntries(
      Object.entries(texts).map(([ours, theirs]) => [ours, r.text(row[theirs], "astro_text")]),
    ) as Record<keyof typeof texts, string>),
  };
}

export function checkPlanets(raw: unknown, r: AnswerReader): Positions {
  const rows = r.list(raw, 10, "planets_count").map((entry, at) => {
    const row = r.record(
      entry,
      [
        "id",
        "name",
        "fullDegree",
        "normDegree",
        "speed",
        "isRetro",
        "sign",
        "signLord",
        "nakshatra",
        "nakshatraLord",
        "nakshatra_pad",
        "house",
        "is_planet_set",
        "planet_awastha",
      ],
      "planets_fields",
    );
    must(row.id === at && row.name === [...PLANETS, "Ascendant"][at], "planets_order");
    const degree = r.number(row.fullDegree, 0, 360, "planets_degree");
    must(degree < 360, "planets_degree");
    const inSign = r.number(row.normDegree, 0, 30, "planets_degree");
    mustAgree(inSign, degree % 30, 0.001, "planets_degree");
    const sign = r.oneOf(row.sign, SIGNS, "planets_sign");
    must(sign === signOf(degree), "planets_sign");
    must(row.signLord === SIGN_LORDS[sign], "planets_sign_lord");
    const pada = r.whole(row.nakshatra_pad, 1, 4, "planets_pada");
    const nakshatraLord = r.oneOf(row.nakshatraLord, PLANETS, "planets_nakshatra");
    // Exactly on a border, rounding may put it on either side.
    const near = [degree, degree + 1e-6, Math.max(0, degree - 1e-6)];
    must(
      near.some(
        (d) =>
          pada === (Math.floor(d / PADA_DEGREES) % 4) + 1 &&
          nakshatraLord === nakshatraLordOf(d % 360),
      ),
      "planets_nakshatra",
    );
    return {
      degree,
      sign,
      nakshatra: r.text(row.nakshatra, "planets_nakshatra"),
      nakshatraLord,
      pada,
      house: r.whole(row.house, 1, 12, "planets_house"),
      speed: r.number(row.speed, -20, 20, "planets_speed"),
      retrograde: r.flag(row.isRetro, "planets_flag"),
      combust: r.flag(row.is_planet_set, "planets_flag"),
      state: r.text(row.planet_awastha, "planets_state"),
    };
  });
  const first = rows[9]!;
  for (const row of rows) {
    const house = ((SIGNS.indexOf(row.sign) - SIGNS.indexOf(first.sign) + 12) % 12) + 1;
    must(row.house === house, "planets_house");
  }
  // The two nodes are always opposite each other.
  mustAgree((rows[8]!.degree - rows[7]!.degree + 360) % 360, 180, 0.01, "planets_nodes");
  return {
    ascendant: {
      degree: first.degree,
      sign: first.sign,
      nakshatra: first.nakshatra,
      nakshatraLord: first.nakshatraLord,
      pada: first.pada,
    },
    planets: rows.slice(0, 9).map((row, at) => ({ planet: PLANETS[at]!, ...row })),
  };
}

export function checkChart(raw: unknown, r: AnswerReader): DivisionalChart {
  const signs = r.list(raw, 12, "chart_count").map((entry) => {
    const row = r.record(
      entry,
      ["sign", "sign_name", "planet", "planet_small", "planet_degree"],
      "chart_fields",
    );
    const sign = SIGNS[r.whole(row.sign, 1, 12, "chart_sign") - 1]!;
    must(row.sign_name === sign, "chart_sign");
    must(Array.isArray(row.planet) && row.planet.length <= 9, "chart_planets");
    const planets = row.planet.map((name: unknown) => {
      const planet = PLANETS.find((p) => p.toUpperCase() === name);
      if (!planet) throw refuse("chart_planets");
      return planet;
    });
    return { sign, planets };
  });
  const first = SIGNS.indexOf(signs[0]!.sign);
  must(
    signs.every(({ sign }, at) => SIGNS.indexOf(sign) === (first + at) % 12),
    "chart_order",
  );
  const all = signs.flatMap((s) => s.planets);
  must(all.length === 9 && new Set(all).size === 9, "chart_planets");
  return { ascendant: signs[0]!.sign, signs };
}

/** Printed with six decimals, so a sum of several parts may differ a little. */
const SUM_TOLERANCE = 0.0001;
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

export function checkShadbala(raw: unknown, r: AnswerReader): readonly PlanetStrength[] {
  return r.list(raw, 7, "shadbala_count").map((entry, at) => {
    const row = r.record(
      entry,
      [
        "id",
        "is_strong",
        "name",
        "required_minimum_virupa",
        "strength_percent_of_minimum",
        "total_shadbala_rupa",
        "total_shadbala_virupa",
        "components",
      ],
      "shadbala_fields",
    );
    const planet = VISIBLE_PLANETS[at]!;
    must(row.name === planet && row.id === planet.toLowerCase(), "shadbala_order");
    const size = (value: unknown) => r.number(value, -2000, 2000, "shadbala_number");
    /** A group of parts with its own total. */
    const group = (value: unknown, keys: readonly string[]) => {
      const parts = r.record(value, [...keys, "total"], "shadbala_fields");
      mustAgree(sum(keys.map((k) => size(parts[k]))), size(parts.total), SUM_TOLERANCE, "sum");
      return size(parts.total);
    };
    const c = r.record(
      row.components,
      ["cheshta_bala", "dig_bala", "drik_bala", "naisargika_bala", "kala_bala", "sthana_bala"],
      "shadbala_fields",
    );
    const parts = {
      sthana: group(c.sthana_bala, ["drekkana", "kendradi", "ojayugma", "saptavargaja", "uccha"]),
      dig: size(c.dig_bala),
      kala: group(c.kala_bala, [
        "abda_masa_vara_hora",
        "ayana",
        "natonnata",
        "paksha",
        "tribhaga",
        "yuddha_correction",
      ]),
      cheshta: size(c.cheshta_bala),
      naisargika: size(c.naisargika_bala),
      drik: size(c.drik_bala),
    };
    // `group` has checked that it is there.
    const exaltation = size((c.sthana_bala as Record<string, unknown>).uccha);
    const virupa = size(row.total_shadbala_virupa);
    mustAgree(sum(Object.values(parts)), virupa, SUM_TOLERANCE, "sum");
    mustAgree(size(row.total_shadbala_rupa) * 60, virupa, 0.001, "shadbala_rupa");
    const required = r.number(row.required_minimum_virupa, 1, 1000, "shadbala_number");
    const percent = size(row.strength_percent_of_minimum);
    mustAgree(percent, (virupa / required) * 100, 0.001, "shadbala_percent");
    const strong = r.flag(row.is_strong, "shadbala_flag");
    must(strong === percent >= 100 || Math.abs(percent - 100) < 0.001, "shadbala_flag");
    return { planet, virupa, required, percent, strong, exaltation, parts };
  });
}

const HOUSE_BASELINE = 240;

export function checkBhavabala(raw: unknown, r: AnswerReader): readonly HouseStrength[] {
  const top = r.record(raw, ["summary", "houses"], "bhavabala_fields");
  const houses = r.list(top.houses, 12, "bhavabala_count").map((entry, at) => {
    const row = r.record(
      entry,
      [
        "bhava_sign",
        "bhavamadhya_longitude",
        "id",
        "name",
        "strength_percent_of_baseline",
        "total_bhavabala_rupa",
        "total_bhavabala_virupa",
        "components",
      ],
      "bhavabala_fields",
    );
    must(row.id === at + 1, "bhavabala_order");
    const size = (value: unknown) => r.number(value, -2000, 2000, "bhavabala_number");
    const keys = [
      "bhava_dikbala",
      "bhava_drigbala",
      "bhava_kalabala",
      "bhava_yuti_bala",
      "bhavanatha_bala",
    ];
    const parts = r.record(row.components, keys, "bhavabala_fields");
    const virupa = size(row.total_bhavabala_virupa);
    mustAgree(sum(keys.map((k) => size(parts[k]))), virupa, SUM_TOLERANCE, "sum");
    mustAgree(size(row.total_bhavabala_rupa) * 60, virupa, 0.001, "bhavabala_rupa");
    const percent = size(row.strength_percent_of_baseline);
    mustAgree(percent, (virupa / HOUSE_BASELINE) * 100, 0.001, "bhavabala_percent");
    const sign = r.oneOf(row.bhava_sign, SIGNS, "bhavabala_sign");
    r.number(row.bhavamadhya_longitude, 0, 360, "bhavabala_number");
    return { house: at + 1, sign, virupa, percent };
  });
  const first = SIGNS.indexOf(houses[0]!.sign);
  must(
    houses.every(({ sign }, at) => SIGNS.indexOf(sign) === (first + at) % 12),
    "bhavabala_sign",
  );
  const summary = r.record(
    top.summary,
    ["strongest_house_id", "weakest_house_id", "ranked_house_ids_desc"],
    "bhavabala_fields",
  );
  const ranked = r
    .list(summary.ranked_house_ids_desc, 12, "bhavabala_rank")
    .map((id) => r.whole(id, 1, 12, "bhavabala_rank"));
  must(new Set(ranked).size === 12, "bhavabala_rank");
  must(
    ranked.every(
      (id, at) => at === 0 || houses[ranked[at - 1]! - 1]!.virupa >= houses[id - 1]!.virupa,
    ),
    "bhavabala_rank",
  );
  must(
    summary.strongest_house_id === ranked[0] && summary.weakest_house_id === ranked[11],
    "bhavabala_rank",
  );
  return houses.map((h) => ({ ...h, rank: ranked.indexOf(h.house) + 1 }));
}

export function checkSarvashtak(raw: unknown, r: AnswerReader): readonly SignPoints[] {
  const top = r.record(raw, ["ashtak_varga", "ashtak_points"], "sarvashtak_fields");
  // `sign` and `sign_id` are swapped in their sample. Nothing here uses them.
  const head = r.record(top.ashtak_varga, ["type", "sign", "sign_id"], "sarvashtak_fields");
  must(head.type === "Sarvashtak", "sarvashtak_type");
  const givers = Object.keys(ASHTAKVARGA_TOTALS) as (keyof typeof ASHTAKVARGA_TOTALS)[];
  const table = r.record(
    top.ashtak_points,
    SIGNS.map((s) => s.toLowerCase()),
    "sarvashtak_fields",
  );
  const signs = SIGNS.map((sign) => {
    const row = r.record(
      table[sign.toLowerCase()],
      [...givers, "ascendant", "total"],
      "sarvashtak_fields",
    );
    const points = Object.fromEntries(
      givers.map((g) => [g, r.whole(row[g], 0, 8, "sarvashtak_points")]),
    ) as Record<keyof typeof ASHTAKVARGA_TOTALS, number>;
    // They leave the ascendant at 0. If it ever counts, the total of 337 no longer holds.
    must(row.ascendant === 0, "sarvashtak_points");
    const total = r.whole(row.total, 0, 56, "sarvashtak_points");
    must(sum(Object.values(points)) === total, "sum");
    return { sign, total, points };
  });
  must(sum(signs.map((s) => s.total)) === SARVASHTAK_TOTAL, "sum");
  return signs;
}

/** `d-m-yyyy  h:m`, local time at the birthplace. */
function readMoment(value: unknown): string {
  const match = /^(\d{1,2})-(\d{1,2})-(\d{4}) +(\d{1,2}):(\d{1,2})$/.exec(
    typeof value === "string" ? value : "",
  );
  if (!match) throw refuse("period_date");
  const [day, month, year, hour, minute] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const text = `${dateText(year, month, day)}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  const ms = momentMs(text);
  must(!Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 16) === text, "period_date");
  return text;
}

export const momentMs = (text: string) => Date.parse(`${text}:00.000Z`);
/** The day of a moment, or of one some days earlier or later. */
export const dayOf = (text: string, days = 0) =>
  new Date(momentMs(text) + days * DAY_MS).toISOString().slice(0, 10);

function readPeriods(raw: unknown, r: AnswerReader): readonly DashaPeriod[] {
  const periods = r.list(raw, 9, "period_count").map((entry) => {
    const row = r.record(entry, ["planet", "planet_id", "start", "end"], "period_fields");
    const planet = r.oneOf(row.planet, PLANETS, "period_planet");
    must(row.planet_id === PLANETS.indexOf(planet), "period_planet");
    return { planet, start: readMoment(row.start), end: readMoment(row.end) };
  });
  must(
    periods.every((p, at) => at === 0 || p.start === periods[at - 1]!.end),
    "period_gap",
  );
  return periods;
}

/** Order and length of the nine periods inside `days`. */
function checkPeriods(periods: readonly DashaPeriod[], days: number, toleranceDays: number) {
  const order = dashaOrderFrom(periods[0]!.planet);
  for (const [at, period] of periods.entries()) {
    const [planet, years] = order[at]!;
    must(period.planet === planet, "period_order");
    const length = (momentMs(period.end) - momentMs(period.start)) / DAY_MS;
    mustAgree(length, (days * years) / DASHA_TOTAL_YEARS, toleranceDays, "period_length");
  }
}

export function checkMajorPeriods(
  raw: unknown,
  r: AnswerReader,
  input: OperationInput,
): readonly DashaPeriod[] {
  const birth = birthOf(input);
  const periods = readPeriods(raw, r);
  checkPeriods(periods, DASHA_TOTAL_YEARS * DASHA_YEAR_DAYS, 2);
  // A person is born during the first of them.
  const born = Date.parse(`${dateText(birth.year, birth.month, birth.day)}T00:00:00.000Z`);
  must(
    momentMs(periods[0]!.start) <= born + 2 * DAY_MS && momentMs(periods[0]!.end) >= born - DAY_MS,
    "period_birth",
  );
  return periods;
}

export function checkSubPeriods(
  raw: unknown,
  r: AnswerReader,
  input: OperationInput,
): readonly DashaPeriod[] {
  if (input.kind !== "period") throw refuse("input_kind");
  const periods = readPeriods(raw, r);
  const { period } = input;
  must(periods[0]!.planet === period.planet, "period_order");
  const minutes = (a: string, b: string) => Math.abs(momentMs(a) - momentMs(b)) / 60_000;
  must(
    minutes(periods[0]!.start, period.start) <= 2 && minutes(periods[8]!.end, period.end) <= 2,
    "period_fill",
  );
  checkPeriods(periods, (momentMs(period.end) - momentMs(period.start)) / DAY_MS, 1);
  return periods;
}

export function checkPlaces(
  raw: unknown,
  r: AnswerReader,
  input: OperationInput,
): readonly PlaceMatch[] {
  if (input.kind !== "place") throw refuse("input_kind");
  const top = r.record(raw, ["geonames"], "place_fields");
  must(Array.isArray(top.geonames) && top.geonames.length <= input.rows, "place_count");
  /** The latitude is a number, the longitude is text. */
  const coordinate = (value: unknown, limit: number) => {
    const text = typeof value === "string" && /^-?\d{1,3}(\.\d{1,12})?$/.test(value);
    return r.number(text ? Number(value) : value, -limit, limit, "place_coordinate");
  };
  return top.geonames.flatMap((entry: unknown): PlaceMatch[] => {
    const row = r.record(
      entry,
      ["place_name", "latitude", "longitude", "timezone_id", "country_code"],
      "place_fields",
    );
    must(
      typeof row.timezone_id === "string" &&
        /^[A-Za-z_]{2,20}(\/[A-Za-z_-]{2,30}){0,2}$/.test(row.timezone_id),
      "place_zone",
    );
    must(
      typeof row.country_code === "string" && /^[A-Z]{2}$/.test(row.country_code),
      "place_country",
    );
    const name = r.placeName(row.place_name, "place_name");
    const place = {
      latitude: coordinate(row.latitude, 90),
      longitude: coordinate(row.longitude, 180),
      zone: row.timezone_id,
      country: row.country_code,
    };
    return name === null ? [] : [{ name, ...place }];
  });
}

export function checkOffset(raw: unknown, r: AnswerReader, input: OperationInput): OffsetFact {
  if (input.kind !== "offset") throw refuse("input_kind");
  const row = r.record(raw, ["status", "timezone", "timezone_in_ms", "date"], "offset_fields");
  must(row.status === true, "offset_status");
  const timezone = r.number(row.timezone, -14, 14, "offset_number");
  const ms = r.number(row.timezone_in_ms, -14 * 3_600_000, 14 * 3_600_000, "offset_number");
  mustAgree(timezone * 3_600_000, ms, 1000, "offset_agree");
  must(typeof row.date === "string" && row.date.slice(0, 10) === input.date, "offset_date");
  return { timezone };
}

/** The Moon sign and the ascendant come from two operations. Both must be the same chart. */
export function chartsAgree(facts: AstroFacts, positions: Positions): void {
  const moon = positions.planets.find((p) => p.planet === "Moon")!;
  must(
    facts.ascendant === positions.ascendant.sign &&
      facts.moonSign === moon.sign &&
      facts.nakshatraLord === moon.nakshatraLord &&
      facts.pada === moon.pada,
    "charts_differ",
  );
}
