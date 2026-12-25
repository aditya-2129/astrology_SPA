/**
 * Prints every statement of a report for one of the twelve made-up births, back to the rule, the
 * verse, the finding and the saved answer. It takes no order and no birth from anybody, uses
 * simulated answers and a store in memory, and there is no way to point it at Appwrite.
 *
 * node scripts/trace-statements.ts [--birth R1] [--language en] [--all]
 */
import { parseArgs } from "node:util";
import { CONTENT_LANGUAGES } from "@arthaveda/core";
import { births, madeUpReport, type MadeUpBirth } from "./made-up-report.ts";

const { values } = parseArgs({
  options: {
    birth: { type: "string", default: "R1" },
    language: { type: "string", default: "en" },
    all: { type: "boolean", default: false },
  },
});

async function trace(birth: MadeUpBirth): Promise<void> {
  console.log(`\n=== ${birth.id}, a made-up birth, simulated answers ===`);
  const made = await madeUpReport(birth);
  if (made.status !== "done") {
    console.log(`Waits: ${made.code}`);
    return;
  }
  const outcome = made.tell(values.language);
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
