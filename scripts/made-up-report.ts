/**
 * One made-up birth, calculated with simulated answers and told in our own words, in memory. The
 * operator's tools that trace, measure and show reports share it. It takes no order and no birth
 * from anybody, and there is no way to point it at Appwrite.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createSimulatedSender, outlookDays, runCalculation } from "@arthaveda/astrology";
import {
  canonicalJson,
  createFieldCipher,
  createFixedClock,
  digest,
  parseContentRelease,
  parseReportDefinition,
  parseRule,
  parseText,
  ruleChecksum,
  textChecksum,
  todayInIndia,
  type BirthTown,
  type TimeMargin,
} from "@arthaveda/core";
import {
  MemoryRowStore,
  buildSyntheticBirthOrderInput,
  createJobsRepository,
  createOrdersRepository,
} from "@arthaveda/database";
import { readContentFiles } from "@arthaveda/infrastructure";
import { interpret } from "@arthaveda/interpretation";

export interface MadeUpBirth {
  readonly id: string;
  readonly date: string;
  readonly time: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly offsetSeconds: number;
}
export const births = (
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, "../tests/fixtures/reference-births.json"), "utf8"),
  ) as { births: MadeUpBirth[] }
).births;

const { report: reportFile } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../content/dhan-yog/definitions.json"), "utf8"),
) as { report: { definition: unknown } };
export const report = parseReportDefinition(reportFile.definition);

// The words as they are in the files, approved or not. Nothing here reaches a customer.
const items = readContentFiles();
export const content = parseContentRelease({
  schema: 1,
  mark: "test",
  rules: items.flatMap((item) => {
    if (item.kind !== "rule") return [];
    const definition = parseRule(item.definition, item.key);
    return [
      { key: item.key, version: 1, checksum: ruleChecksum(item.key, 1, definition), definition },
    ];
  }),
  texts: items.flatMap((item) => {
    if (item.kind !== "text") return [];
    const { key, language } = item;
    const definition = parseText(key, item.definition, key);
    return [
      {
        key,
        language,
        version: 1,
        checksum: textChecksum(key, language, 1, definition),
        definition,
      },
    ];
  }),
});
export const pin = { release: 1, checksum: digest(canonicalJson(content)) };

const keys = {
  cipher: createFieldCipher(new Map([[1, randomBytes(32)]])),
  lookupKey: randomBytes(32),
};

/** Any birth has a number of its own, so the share of a worker never changes the result. */
export function randomBirth(seed: number, at: number): MadeUpBirth {
  let state = (seed * 1_000_003 + at * 7_919) >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const between = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
  const two = (n: number) => String(n).padStart(2, "0");
  return {
    id: `M${String(at).padStart(6, "0")}`,
    date: `${between(1950, 2007)}-${two(between(1, 12))}-${two(between(1, 28))}`,
    time: `${two(between(0, 23))}:${two(between(0, 59))}`,
    latitude: Number((9 + random() * 24).toFixed(4)),
    longitude: Number((70 + random() * 22).toFixed(4)),
    offsetSeconds: 19_800,
  };
}

/** The time decides which periods lie in the next five years. Fixed, two runs say the same. */
export async function madeUpReport(
  birth: MadeUpBirth,
  { marginMinutes, now = Date.now() }: { marginMinutes?: TimeMargin; now?: number } = {},
) {
  const clock = createFixedClock(new Date(now).toISOString());
  const store = new MemoryRowStore();
  const town: BirthTown = {
    townId: "0",
    name: "Made up",
    district: "Made up",
    state: "Made up",
    country: "IN",
    near: "",
    latitude: birth.latitude,
    longitude: birth.longitude,
    zone: "Asia/Kolkata",
    townsVersion: "made-up",
  };
  const orders = createOrdersRepository({ store, clock });
  const { order, jobId } = await orders.createWithJob(
    buildSyntheticBirthOrderInput(keys, `made-up-report-${birth.id}`, {
      birthDate: birth.date,
      birthTime: birth.time,
      clock: "first",
      place: { offsetStatus: "confirmed", offsetSeconds: birth.offsetSeconds },
      town,
      ...(marginMinutes ? { precision: "approximate" as const, marginMinutes } : {}),
    }),
  );
  const jobs = createJobsRepository({ store, clock });
  const leaseOwner = "made-up";
  const claim = await jobs.tryClaimJob((await jobs.getById(jobId))!, {
    leaseOwner,
    leaseSeconds: 1_080,
    moveOrderToProcessing: true,
  });
  const done = await runCalculation(
    { store, sender: createSimulatedSender(), keys, clock, leaseSeconds: 1_080 },
    { job: claim!.job, leaseOwner },
  );
  if (done.status !== "done") {
    return { status: "waits" as const, code: "code" in done ? done.code : done.status };
  }
  const day = todayInIndia(now);
  const tell = (language: string) =>
    interpret({
      result: done.result,
      content,
      pin,
      withdrawn: new Set(),
      language,
      outlook: outlookDays(order.placedAt),
      report,
      today: day,
      revision: 1,
      madeOn: day,
    });
  return { status: "done" as const, result: done.result, tell };
}
