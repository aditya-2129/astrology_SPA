/**
 * Writes complete reports of made-up births as plain text, in both languages, next to the facts of
 * the calculation, so that somebody who knows nothing of the engine can compare them. Besides the
 * twelve reference births it looks for the rare cases that a reader should see.
 * Simulated answers, in memory, no network. See docs/phase-11/implementation-plan.md section 14.
 *
 * node scripts/show-reports.ts [--out dist/phase-11-samples]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { reportView, type Interpretation, type ReportView } from "@arthaveda/core";
import { births, madeUpReport, randomBirth, type MadeUpBirth } from "./made-up-report.ts";

const { values } = parseArgs({
  options: { out: { type: "string", default: "dist/phase-11-samples" } },
});
/** The next five years begin here, so that two runs show the same. */
const NOW = Date.parse("2026-12-26T06:00:00.000Z");
const LOOKED_AT = 1_500;

type Made = Extract<Awaited<ReturnType<typeof madeUpReport>>, { status: "done" }>;
const told = (made: Made, language: string): Interpretation | null => {
  const outcome = made.tell(language);
  return outcome.status === "done" ? outcome.interpretation : null;
};
const chapterOf = (i: Interpretation, key: string) => i.chapters.find((c) => c.key === key)!;
const summaryOf = (i: Interpretation) => chapterOf(i, "summary").summary!;
const has = (i: Interpretation, key: string, note: string) =>
  chapterOf(i, key).notes.some((n) => n.key === note);
const CASES: Record<string, (i: Interpretation) => boolean> = {
  "no-combination": (i) => has(i, "wealth_combinations", "frame.none_found"),
  "told-elsewhere": (i) => has(i, "wealth_combinations", "frame.told_elsewhere"),
  "more-care": (i) => summaryOf(i).areas.filter((a) => a.lean === "care").length > 1,
  "too-little": (i) => summaryOf(i).areas.filter((a) => a.lean === "few").length > 1,
  "opposite-verses": (i) =>
    i.chapters.some((c) => c.notes.some((n) => n.key === "frame.cancelled")),
  "two-main-periods": (i) =>
    chapterOf(i, "outlook").periods.filter((p) => p.level === "main").length > 1,
};

function asText(view: ReportView): string {
  const { labels } = view;
  const lines = [`# ${view.title}`, view.opening];
  for (const c of view.chapters) {
    lines.push("", `## ${c.title}`, ...c.notes);
    if (c.summary) {
      const { says, areas, combinations, now, how } = c.summary;
      lines.push(says);
      for (const a of areas) {
        const more = a.chapters.map((x) => x.title).join(", ");
        lines.push(`- ${a.name}: ${a.says}${a.common ? ` ${a.common}` : ""}`);
        lines.push(`  ${labels.helps} ${a.helps} · ${labels.limits} ${a.limits}`);
        if (more) lines.push(`  ${labels.readMore}: ${more}`);
      }
      if (combinations) lines.push(`${combinations.label}: ${combinations.says}`);
      if (now) lines.push(`${now.label}: ${now.says.join(" ")}`);
      if (how) lines.push(how);
    }
    for (const t of c.tables) {
      if (t.title) lines.push(`[${t.title}]`);
      for (const row of [t.head, ...t.rows]) lines.push(`| ${row.join(" | ")} |`);
    }
    for (const b of c.blocks) {
      const periods = b.headings.map((h) => `${h.name}, ${h.when}`);
      if (periods.length > 0) lines.push(`### ${periods.join(" · ")}`);
      for (const s of b.statements) {
        lines.push(`* [${s.tag}] ${s.text}${s.note ? ` (${s.note})` : ""}`);
        const chart = s.inChart ? `${labels.inChart}: ${s.inChart} · ` : "";
        lines.push(
          `  ${chart}${labels.source}: ${s.source}${s.sourcesDiffer ? ` · ${s.sourcesDiffer}` : ""}`,
        );
      }
    }
    lines.push(...c.after);
    for (const p of c.practices) lines.push(`* ${p.text} (${labels.source}: ${p.source})`);
    if (c.terms) lines.push(`[${c.terms.title}]`, ...c.terms.texts);
  }
  return `${lines.join("\n")}\n`;
}

const out = resolve(import.meta.dirname, "..", values.out);
mkdirSync(out, { recursive: true });
function write(name: string, birth: MadeUpBirth, made: Made) {
  const facts = Object.entries(made.result.findings).map(
    ([key, { value, certainty }]) => `${key} = ${JSON.stringify(value)} (${certainty})`,
  );
  const about = `Made-up birth ${birth.date} ${birth.time}, today 2026-12-26`;
  writeFileSync(resolve(out, `${name}.facts.txt`), `${about}\n${facts.join("\n")}\n`);
  for (const language of ["en", "hi"]) {
    const interpretation = told(made, language);
    if (interpretation) {
      writeFileSync(
        resolve(out, `${name}.${language}.txt`),
        asText(reportView({ ...interpretation, revision: 1 })),
      );
    }
  }
}

for (const birth of births) {
  const made = await madeUpReport(birth, { now: NOW });
  if (made.status === "done") write(birth.id.toLowerCase(), birth, made);
  else console.log(`${birth.id} waits: ${made.code}`);
}
const open = new Set(Object.keys(CASES));
let longest: { readonly size: number; readonly birth: MadeUpBirth; readonly made: Made } | null =
  null;
for (let at = 0; at < LOOKED_AT; at += 1) {
  const birth = randomBirth(20_261_226, at);
  const made = await madeUpReport(birth, { now: NOW });
  const interpretation = made.status === "done" ? told(made, "en") : null;
  if (made.status !== "done" || !interpretation) continue;
  const found = [...open].find((name) => CASES[name]!(interpretation));
  if (found) {
    write(found, birth, made);
    open.delete(found);
  }
  const size = JSON.stringify(interpretation).length;
  if (size > (longest?.size ?? 0)) longest = { size, birth, made };
}
if (longest) write("longest", longest.birth, longest.made);
console.log(
  open.size ? `Not found: ${[...open].join(", ")}` : `Every case found, see ${values.out}`,
);
