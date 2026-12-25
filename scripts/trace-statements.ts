/**
 * Prints every statement of a report for one of the twelve made-up births, back to the rule, the
 * verse, the finding and the saved answer. It takes no order and no birth from anybody, uses
 * simulated answers and a store in memory, and there is no way to point it at Appwrite.
 *
 * node scripts/trace-statements.ts [--birth R1] [--language en] [--all]
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { createSimulatedSender, outlookDays, runCalculation } from "@arthaveda/astrology";
import {
  CONTENT_LANGUAGES,
  canonicalJson,
  createFieldCipher,
  digest,
  parseContentRelease,
  parseReportDefinition,
  parseRule,
  parseText,
  ruleChecksum,
  textChecksum,
  todayInIndia,
  type BirthTown,
} from "@arthaveda/core";
import {
  MemoryRowStore,
  buildSyntheticBirthOrderInput,
  createJobsRepository,
  createOrdersRepository,
} from "@arthaveda/database";
import { readContentFiles } from "@arthaveda/infrastructure";
import { interpret } from "@arthaveda/interpretation";

const { values } = parseArgs({
  options: {
    birth: { type: "string", default: "R1" },
    language: { type: "string", default: "en" },
    all: { type: "boolean", default: false },
  },
});

interface Reference {
  readonly id: string;
  readonly date: string;
  readonly time: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly offsetSeconds: number;
}
const births = (
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, "../tests/fixtures/reference-births.json"), "utf8"),
  ) as { births: Reference[] }
).births;

const { report: reportFile } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../content/dhan-yog/definitions.json"), "utf8"),
) as { report: { definition: unknown } };
const report = parseReportDefinition(reportFile.definition);

// The words as they are in the files, approved or not. Nothing here reaches a customer.
const items = readContentFiles();
const content = parseContentRelease({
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
const pin = { release: 1, checksum: digest(canonicalJson(content)) };

async function trace(birth: Reference): Promise<void> {
  const keys = {
    cipher: createFieldCipher(new Map([[1, randomBytes(32)]])),
    lookupKey: randomBytes(32),
  };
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
  const orders = createOrdersRepository({ store });
  const { order, jobId } = await orders.createWithJob(
    buildSyntheticBirthOrderInput(keys, `trace-statements-${birth.id}`, {
      birthDate: birth.date,
      birthTime: birth.time,
      clock: "first",
      place: { offsetStatus: "confirmed", offsetSeconds: birth.offsetSeconds },
      town,
    }),
  );
  const jobs = createJobsRepository({ store });
  const leaseOwner = "trace";
  const claim = await jobs.tryClaimJob((await jobs.getById(jobId))!, {
    leaseOwner,
    leaseSeconds: 1_080,
    moveOrderToProcessing: true,
  });
  const done = await runCalculation(
    { store, sender: createSimulatedSender(), keys, leaseSeconds: 1_080 },
    { job: claim!.job, leaseOwner },
  );
  console.log(`\n=== ${birth.id}, a made-up birth, simulated answers ===`);
  if (done.status !== "done") {
    console.log(`Waits: ${"code" in done ? done.code : done.status}`);
    return;
  }
  const outcome = interpret({
    result: done.result,
    content,
    pin,
    withdrawn: new Set(),
    language: values.language,
    outlook: outlookDays(order.placedAt),
    report,
    today: todayInIndia(Date.parse(order.placedAt)),
    revision: 1,
    madeOn: todayInIndia(Date.now()),
  });
  if (outcome.status === "hold") {
    console.log(`Waits: ${outcome.code}`);
    return;
  }
  for (const chapter of outcome.interpretation.chapters) {
    const reason = chapter.reason ? `, ${chapter.reason}` : "";
    console.log(`\n${chapter.title.text} [${chapter.state}${reason}]`);
    for (const note of chapter.notes) console.log(`  (${note.key}) ${note.text}`);
    for (const s of chapter.statements) {
      console.log(`  * ${s.text.text}`);
      if (s.note) console.log(`    ${s.note.text}`);
      console.log(`    rule    ${s.rule.key} v${s.rule.version}, ${s.certainty}, ${s.stance}`);
      console.log(
        `    source  ${JSON.stringify(s.sources)}${s.sourcesDiffer ? ", sources differ" : ""}`,
      );
      for (const { finding, value, certainty, source } of s.evidence) {
        console.log(`    finding ${finding} = ${JSON.stringify(value)} (${certainty})`);
        console.log(`            from ${source.operation}, ${source.checked}, ${source.mode}`);
      }
    }
  }
  const { leftOut } = outcome.interpretation;
  console.log(`\nLeft out: ${leftOut.length} rules`);
  for (const { rule, reason, missing } of values.all ? leftOut : []) {
    console.log(`  ${rule}: ${reason}${missing.length ? ` (${missing.join(", ")})` : ""}`);
  }
}

if (!(CONTENT_LANGUAGES as readonly string[]).includes(values.language)) {
  throw new Error("--language must be en or hi");
}
const wanted = births.filter((b) => values.birth === "all" || b.id === values.birth);
if (wanted.length === 0) throw new Error("--birth must be R1 to R12 or all. Nothing else is read");
for (const birth of wanted) await trace(birth);
