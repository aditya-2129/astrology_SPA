/**
 * Simulated answers in the documented form. Every value follows from the request, so the same birth
 * always gets the same chart, and the parts fit together. The planets, periods and points are where
 * our own sky has them. Most strengths and the sunrise are made up. Every row made from it is marked
 * as simulated.
 */
import { birthMs, canonicalJson, digest } from "@arthaveda/core";
import type { ProviderRequest } from "../catalogue.ts";
import { MAX_ANSWER_BYTES, SendFailure, type ProviderReply, type Sender } from "../connection.ts";
import { KARANAS, TITHIS, YOGAS, karanaIndex, tithiIndex, yogaIndex } from "../names.ts";
import {
  ashtakavargaOf,
  dividedSign,
  exaltationStrength,
  isCombust,
  naturalStrength,
  signIndex,
  type DividedChart,
} from "../rules.ts";
import { skyAt } from "../sky.ts";
import {
  DASHA_YEAR_DAYS,
  NAKSHATRA_DEGREES,
  PADA_DEGREES,
  PLANETS,
  SIGNS,
  SIGN_LORDS,
  VISIBLE_PLANETS,
  ascendantDegree,
  dashaOrderFrom,
  expectedAyanamsha,
  nakshatraLordOf,
  signOf,
  type Planet,
} from "../zodiac.ts";

/** Searched for in browser files, so this code is noticed if it ever gets there. */
export const SIMULATED_ASTROLOGY_MARKER = "arthaveda-simulated-astrology";

export type SimulatedFault =
  | { readonly kind: "status"; readonly status: number }
  /** The connection was never made. */
  | { readonly kind: "not_sent" }
  /** Sent, and then the connection broke. */
  | { readonly kind: "lost" }
  /** No answer until the caller gives up. */
  | { readonly kind: "slow" }
  /** Only the first half of the answer. */
  | { readonly kind: "cut" }
  /** Good JSON with one field missing. */
  | { readonly kind: "incomplete" }
  /** Good JSON about somebody else. */
  | { readonly kind: "other_birth" }
  | { readonly kind: "not_json" }
  | { readonly kind: "too_large" };

export interface SimulatedOptions {
  /** Called for every request with its number, starting at 1. */
  readonly fault?: (path: string, number: number) => SimulatedFault | undefined;
  /** Time each answer takes. */
  readonly delayMs?: number;
}

export interface SimulatedSender extends Sender {
  readonly mode: "simulated";
  /** Paths only, in the order they were sent. */
  readonly requests: readonly string[];
}

const NAKSHATRAS = [
  "Ashwini",
  "Bharani",
  "Krittika",
  "Rohini",
  "Mrigashira",
  "Ardra",
  "Punarvasu",
  "Pushya",
  "Ashlesha",
  "Magha",
  "Purva Phalguni",
  "Uttra Phalguni",
  "Hasta",
  "Chitra",
  "Swati",
  "Vishakha",
  "Anuradha",
  "Jyeshtha",
  "Mula",
  "Purva Shadha",
  "Uttra Shadha",
  "Shravan",
  "Dhanishta",
  "Shatabhisha",
  "Purva Bhadrapad",
  "Uttra Bhadrapad",
  "Revati",
];
const HOUSES = [
  "Lagna",
  "Dhana",
  "Sahaja",
  "Sukha",
  "Putra",
  "Ripu",
  "Yuvati",
  "Randhra",
  "Dharma",
  "Karma",
  "Labha",
  "Vyaya",
];

/** As they write it: "Krishna Dwadashi". */
const shown = (name: string) =>
  name
    .split("_")
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ");
const six = (value: number) => Math.round(value * 1e6) / 1e6;
const pad = (value: number) => String(value).padStart(2, "0");

/** Repeatable numbers between 0 and 1, by name. */
function numbersFrom(body: ProviderRequest["body"]) {
  const seed = digest(canonicalJson(body));
  return (name: string) => parseInt(digest(`${seed}:${name}`).slice(0, 12), 16) / 2 ** 48;
}

function chartOf(body: ProviderRequest["body"]) {
  const random = numbersFrom(body);
  const degrees = {} as Record<Planet | "Ascendant", number>;
  const speeds = {} as Record<Planet, number>;
  const at = (key: string) => Number(body[key]);
  // Place and offset questions have no birth, and no chart either.
  if (body.year !== undefined) {
    const birth = {
      year: at("year"),
      month: at("month"),
      day: at("day"),
      hour: at("hour"),
      minute: at("min"),
      timezone: at("tzone"),
      latitude: at("lat"),
      longitude: at("lon"),
    };
    const sky = skyAt(birthMs(birth));
    for (const planet of PLANETS) {
      degrees[planet] = sky[planet].degree;
      speeds[planet] = sky[planet].speed;
    }
    degrees.Ascendant = ascendantDegree(birth);
  }
  return { random, degrees, speeds };
}

function periodsOf(body: ProviderRequest["body"], moon: number) {
  const number = (key: string) => Number(body[key]);
  const born = Date.UTC(
    number("year"),
    number("month") - 1,
    number("day"),
    number("hour"),
    number("min"),
  );
  const order = dashaOrderFrom(nakshatraLordOf(moon));
  const passed = (moon % NAKSHATRA_DEGREES) / NAKSHATRA_DEGREES;
  return split(order, born - passed * order[0]![1] * YEAR_MS, 1);
}
const YEAR_MS = DASHA_YEAR_DAYS * 24 * 60 * 60 * 1000;
function split(order: ReturnType<typeof dashaOrderFrom>, startMs: number, share: number) {
  let at = startMs;
  return order.map(([planet, years]) => {
    const start = at;
    at += years * share * YEAR_MS;
    return { planet, years, start, end: at };
  });
}
const written = (periods: ReturnType<typeof split>) =>
  periods.map((p) => ({
    planet: p.planet,
    planet_id: PLANETS.indexOf(p.planet),
    start: moment(p.start),
    end: moment(p.end),
  }));
function moment(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCDate()}-${d.getUTCMonth() + 1}-${d.getUTCFullYear()}  ${d.getUTCHours()}:${d.getUTCMinutes()}`;
}

function answerFor({ path, body }: ProviderRequest): unknown {
  const { random, degrees, speeds } = chartOf(body);
  const [name, part] = path.split("/") as [string, string?];
  const nakshatra = (degree: number) => ({
    name: NAKSHATRAS[Math.floor(degree / NAKSHATRA_DEGREES)]!,
    lord: nakshatraLordOf(degree),
    pada: (Math.floor(degree / PADA_DEGREES) % 4) + 1,
  });
  const ascendant = signOf(degrees.Ascendant ?? 0);

  switch (name) {
    case "geo_details":
      return {
        geonames: ["Madeup Town", "New Madeup Town", "Madeup Nagar"]
          .slice(0, Number(body.maxRows))
          .map((place_name) => ({
            place_name,
            latitude: six(10 + random(place_name) * 20),
            longitude: String(six(70 + random(`${place_name}:lon`) * 18)),
            timezone_id: "Asia/Kolkata",
            country_code: "IN",
          })),
      };
    case "timezone_with_dst": {
      const [month, day, year] = String(body.date).split("-").map(Number) as [
        number,
        number,
        number,
      ];
      const date = `${year}-${pad(month)}-${pad(day)}`;
      // India's clocks were an hour ahead during the war.
      const timezone = date >= "1942-09-01" && date < "1945-10-15" ? 6.5 : 5.5;
      return {
        status: true,
        timezone,
        timezone_in_ms: timezone * 3_600_000,
        date: `${date}T00:00:00.000Z`,
      };
    }
    case "birth_details":
      return {
        year: body.year,
        month: body.month,
        day: body.day,
        hour: body.hour,
        minute: body.min,
        latitude: body.lat,
        longitude: body.lon,
        timezone: body.tzone,
        sunrise: `6:${Math.floor(random("sunrise") * 60)}:5`,
        sunset: `18:${Math.floor(random("sunset") * 60)}:9`,
        ayanamsha: expectedAyanamsha(Number(body.year), Number(body.month)),
      };
    case "astro_details": {
      const moon = nakshatra(degrees.Moon);
      const sign = signOf(degrees.Moon);
      return {
        ascendant,
        Varna: "Vaishya",
        Vashya: "Maanav",
        Yoni: "Gau",
        Gan: "Manushya",
        Nadi: "Adi",
        SignLord: SIGN_LORDS[sign],
        sign,
        Naksahtra: moon.name,
        NaksahtraLord: moon.lord,
        Charan: moon.pada,
        Yog: shown(YOGAS[yogaIndex(degrees.Sun, degrees.Moon)]!),
        Karan: shown(KARANAS[karanaIndex(degrees.Sun, degrees.Moon)]!),
        Tithi: shown(TITHIS[tithiIndex(degrees.Sun, degrees.Moon)]!),
        yunja: "Madhya",
        tatva: "Earth",
        name_alphabet: "Pa",
        paya: "Silver",
      };
    }
    case "planets":
      return [...PLANETS, "Ascendant" as const].map((planet, id) => {
        const degree = degrees[planet];
        const sign = signOf(degree);
        const star = nakshatra(degree);
        const isPoint = planet === "Ascendant";
        return {
          id,
          name: planet,
          fullDegree: degree,
          normDegree: degree % 30,
          speed: isPoint ? 0 : six(speeds[planet]),
          isRetro: isPoint ? false : String(speeds[planet] < 0),
          sign,
          signLord: SIGN_LORDS[sign],
          nakshatra: star.name,
          nakshatraLord: star.lord,
          nakshatra_pad: star.pada,
          house: ((SIGNS.indexOf(sign) - SIGNS.indexOf(ascendant) + 12) % 12) + 1,
          is_planet_set: !isPoint && isCombust(planet, degree, degrees.Sun, speeds[planet] < 0),
          planet_awastha: isPoint ? "--" : "Yuva",
        };
      });
    case "horo_chart": {
      const key = `horo_chart_${part!.toLowerCase()}` as DividedChart;
      const inChart = (degree: number) => dividedSign(key, degree);
      return SIGNS.map((_, step) => {
        const sign = (inChart(degrees.Ascendant) + step) % 12;
        const here = PLANETS.filter((p) => inChart(degrees[p]) === sign);
        return {
          sign: sign + 1,
          sign_name: SIGNS[sign],
          planet: here.map((p) => p.toUpperCase()),
          planet_small: here.map((p) => `${p.slice(0, 2)} `),
          planet_degree: [],
        };
      });
    }
    case "shadbala": {
      const required = [390, 360, 300, 420, 390, 330, 300];
      return VISIBLE_PLANETS.map((planet, at) => {
        const size = (key: string, most: number) => six(random(`${planet}:${key}`) * most);
        const total = (parts: Record<string, number>) => ({
          ...parts,
          total: six(Object.values(parts).reduce((a, b) => a + b, 0)),
        });
        const kala = total({
          abda_masa_vara_hora: 0,
          ayana: size("ayana", 60),
          natonnata: size("natonnata", 60),
          paksha: size("paksha", 60),
          tribhaga: 0,
          yuddha_correction: 0,
        });
        const sthana = total({
          drekkana: 0,
          kendradi: 30,
          ojayugma: 15,
          saptavargaja: size("saptavargaja", 150),
          uccha: six(exaltationStrength(planet, degrees[planet])),
        });
        const natural = six(naturalStrength(planet));
        const components = {
          cheshta_bala: size("cheshta", 60),
          dig_bala: size("dig", 60),
          drik_bala: six(size("drik", 40) - 20),
          naisargika_bala: natural,
          kala_bala: kala,
          sthana_bala: sthana,
        };
        const virupa = six(
          components.cheshta_bala +
            components.dig_bala +
            components.drik_bala +
            natural +
            kala.total! +
            sthana.total!,
        );
        const percent = six((virupa / required[at]!) * 100);
        return {
          id: planet.toLowerCase(),
          is_strong: percent >= 100,
          name: planet,
          required_minimum_virupa: required[at],
          strength_percent_of_minimum: percent,
          total_shadbala_rupa: six(virupa / 60),
          total_shadbala_virupa: virupa,
          components,
        };
      });
    }
    case "bhavabala": {
      const houses = HOUSES.map((house, at) => {
        const sign = (SIGNS.indexOf(ascendant) + at) % 12;
        const components = {
          bhava_dikbala: 10,
          bhava_drigbala: six(random(`${house}:drig`) * 60 - 20),
          bhava_kalabala: 15,
          bhava_yuti_bala: 0,
          bhavanatha_bala: six(random(`${house}:lord`) * 90),
        };
        const virupa = six(Object.values(components).reduce((a, b) => a + b, 0));
        return {
          bhava_sign: SIGNS[sign],
          bhavamadhya_longitude: sign * 30 + 15,
          id: at + 1,
          name: house,
          strength_percent_of_baseline: six((virupa / 240) * 100),
          total_bhavabala_rupa: six(virupa / 60),
          total_bhavabala_virupa: virupa,
          components,
        };
      });
      const ranked = [...houses]
        .sort((a, b) => b.total_bhavabala_virupa - a.total_bhavabala_virupa)
        .map((h) => h.id);
      return {
        summary: {
          strongest_house_id: ranked[0],
          weakest_house_id: ranked[11],
          ranked_house_ids_desc: ranked,
        },
        houses,
      };
    }
    case "sarvashtak": {
      const own = ashtakavargaOf(
        [...VISIBLE_PLANETS, "Ascendant" as const].map((point) => signIndex(degrees[point])),
      );
      const rows = SIGNS.map((_, sign) => {
        const points = Object.fromEntries(
          Object.entries(own).map(([giver, row]) => [giver, row[sign]!]),
        );
        const total = Object.values(points).reduce((x, y) => x + y, 0);
        return { ascendant: 0, total, ...points };
      });
      return {
        ashtak_varga: {
          type: "Sarvashtak",
          sign: SIGNS.indexOf(ascendant) + 1,
          sign_id: ascendant,
        },
        ashtak_points: Object.fromEntries(SIGNS.map((s, at) => [s.toLowerCase(), rows[at]])),
      };
    }
    case "major_vdasha":
      return written(periodsOf(body, degrees.Moon));
    case "sub_vdasha": {
      const main = periodsOf(body, degrees.Moon).find((p) => p.planet.toLowerCase() === part)!;
      return written(split(dashaOrderFrom(main.planet), main.start, main.years / 120));
    }
    default:
      return { status: false };
  }
}

const simulated = new WeakSet<object>();
/** True only for what this file made. The word `simulated` on any other object proves nothing. */
export const isSimulatedSender = (sender: Sender) => simulated.has(sender);

/** For this file and `testing.ts` only. The package does not export it. */
export function asSimulated<T extends Sender>(sender: T): T {
  simulated.add(sender);
  return sender;
}

export function createSimulatedSender(options: SimulatedOptions = {}): SimulatedSender {
  const requests: string[] = [];

  async function send(request: ProviderRequest, signal: AbortSignal): Promise<ProviderReply> {
    requests.push(request.path);
    const fault = options.fault?.(request.path, requests.length);
    if (options.delayMs) await wait(options.delayMs, signal);
    const good = (value: unknown): ProviderReply => ({
      status: 200,
      isJson: true,
      body: JSON.stringify(value),
    });
    switch (fault?.kind) {
      case undefined:
        return good(answerFor(request));
      case "status":
        return { status: fault.status, isJson: true, body: JSON.stringify({ status: false }) };
      case "not_sent":
        throw new SendFailure("no");
      case "lost":
        throw new SendFailure("unknown");
      case "slow":
        return wait(MAX_WAIT_MS, signal).then(() => {
          throw new SendFailure("unknown");
        });
      case "cut": {
        const { body } = good(answerFor(request));
        return { status: 200, isJson: true, body: body!.slice(0, body!.length / 2) };
      }
      case "incomplete": {
        const value = answerFor(request) as Record<string, unknown> | Record<string, unknown>[];
        const target = Array.isArray(value) ? value.at(-1)! : value;
        delete target[Object.keys(target)[0]!];
        return good(value);
      }
      case "other_birth":
        return good(answerFor({ ...request, body: { ...request.body, day: 1, year: 1950 } }));
      case "not_json":
        return { status: 200, isJson: false, body: `<html>${SIMULATED_ASTROLOGY_MARKER}</html>` };
      case "too_large":
        return { status: 200, isJson: true, body: `"${"x".repeat(MAX_ANSWER_BYTES)}"` };
    }
  }
  return asSimulated(Object.freeze({ mode: "simulated" as const, requests, send }));
}

const MAX_WAIT_MS = 60_000;
/** Ends early, with an unknown result, when the caller gives up. */
function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new SendFailure("unknown"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
}
