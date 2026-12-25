/** Every reason why a report may not go out, once: a sound report is damaged in exactly one place. */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  REPORT_PROBLEMS,
  REVIEW_REASONS,
  checkReport,
  contentRef,
  differsFromResult,
  type ReportProblem,
  type SavedReport,
} from "@arthaveda/core";
import { recheckReport, reportRowId } from "@arthaveda/database";
import { CLEAR_BIRTH, reportWorld } from "./report-fixture.ts";

type Loose<T> = T extends (...args: never) => unknown
  ? T
  : T extends object
    ? { -readonly [K in keyof T]: Loose<T[K]> }
    : T;
type Draft = Loose<SavedReport>;

const w = await reportWorld();
const { order, jobId } = await w.order(CLEAR_BIRTH);
await w.run();
const sound = await w.saved(order.$id);
const { ready, result } = await w.read(jobId);
const definition = ready.definitions.report.definition;
const against = {
  definition,
  content: ready.content,
  withdrawn: new Set<string>(),
  mode: "simulated",
};
type Against = Parameters<typeof checkReport>[1];
const check = (change: (r: Draft) => void = () => undefined, more: Partial<Against> = {}) => {
  const copy = structuredClone(sound) as Draft;
  change(copy);
  return checkReport(copy as SavedReport, { ...against, ...more } as Against);
};
const chapterOf = (r: Draft, key: string) => r.chapters.find((c) => c.key === key)!;
const spoken = (r: Draft) => r.chapters.filter((c) => c.statements.length > 0);
const firstOf = (r: Draft) => spoken(r)[0]!.statements[0]!;

describe("the checks of a finished report", () => {
  it("find nothing in a sound one", () => {
    expect(check()).toEqual({ blocked: [], review: [] });
    expect(differsFromResult(sound, result.findings)).toBe(false);
  });

  const damage: Partial<Record<ReportProblem, [(r: Draft) => void, Partial<Against>?]>> = {
    chapter_missing: [(r) => void r.chapters.splice(r.chapters.length - 1, 1)],
    chapter_empty: [
      (r) => {
        const chapter = chapterOf(r, "practices");
        Object.assign(chapter, { practices: [], statements: [], groups: [], notes: [] });
      },
    ],
    text_changed: [(r) => void (r.title.text += " More")],
    rule_changed: [(r) => void (firstOf(r).rule.checksum = "0".repeat(64))],
    text_withdrawn: [
      () => undefined,
      { withdrawn: new Set([contentRef(sound.title.key, sound.language, sound.title.version)]) },
    ],
    evidence_missing: [(r) => void (firstOf(r).evidence = [])],
    summary_wrong: [
      (r) => void chapterOf(r, "summary").summary!.areas[0]!.helps.push("nothing-of-this-report"),
    ],
    words_blocked: [(r) => void (firstOf(r).evidence[0]!.fact = "You will become rich")],
    private_detail: [
      () => undefined,
      { details: [firstOf(sound as Draft).text.text.slice(0, 12)] },
    ],
    said_twice: [(r) => void spoken(r)[0]!.statements.push(structuredClone(firstOf(r)))],
    costs_wrong: [(r) => void (r.costs.totalMicros += 1)],
    source_wrong: [() => undefined, { mode: "live" }],
  };
  it.each(Object.entries(damage))("%s", (code, [change, more]) => {
    expect(check(change, more).blocked).toContain(code);
  });

  it("finds a chapter that must be there and was left out, and an open blank", () => {
    expect(check((r) => void (chapterOf(r, "not_told").state = "left_out")).blocked).toContain(
      "chapter_missing",
    );
    expect(check((r) => void (firstOf(r).text.text += " {months}")).blocked).toContain(
      "words_blocked",
    );
  });

  it("finds two statements of which the rules say that they exclude each other", () => {
    const [a, b] = spoken(sound as Draft)
      .flatMap((c) => c.statements)
      .filter(
        (s, at, all) =>
          s.certainty === "certain" && all.findIndex((x) => x.rule.key === s.rule.key) === at,
      );
    // Both rules now speak about the same thing in opposite ways.
    const content = structuredClone(ready.content) as Loose<typeof ready.content>;
    const rule = (key: string) => content.rules.find((r) => r.key === key)!.definition;
    Object.assign(rule(a!.rule.key), { stance: "helps", about: "same.thing", topic: a!.topic });
    Object.assign(rule(b!.rule.key), { stance: "limits", about: "same.thing", topic: a!.topic });
    const { blocked } = check(undefined, { content: content as typeof ready.content });
    expect(blocked).toContain("statements_opposite");
  });

  it("finds evidence that the calculation does not say", () => {
    const changed = structuredClone(sound) as Draft;
    firstOf(changed).evidence[0]!.value = "something else";
    expect(differsFromResult(changed as SavedReport, result.findings)).toBe(true);
    const unknown = structuredClone(sound) as Draft;
    firstOf(unknown).evidence[0]!.finding = "toString";
    expect(differsFromResult(unknown as SavedReport, result.findings)).toBe(true);
  });

  it("finds details that were replaced, and versions that are gone", async () => {
    const row = (await w.store.get("reports", reportRowId(order.$id, 1)))!;
    const deps = { store: w.store, keys: w.keys };
    const now = await w.orderNow(order.$id);
    expect((await recheckReport(deps, now, row)).blocked).toEqual([]);
    const corrected = { ...now, birthProfileId: "brp_other" };
    expect((await recheckReport(deps, corrected, row)).blocked).toEqual(["birth_replaced"]);
    const { reportDefinitionId } = w.definitions.ids;
    await w.store.commit([
      {
        kind: "update",
        table: "report_definitions",
        rowId: reportDefinitionId,
        data: { checksum: "0".repeat(64) },
      },
    ]);
    expect((await recheckReport(deps, now, row)).blocked).toEqual(["versions_changed"]);
  });

  it("leave no reason without a test", () => {
    const elsewhere = [
      "evidence_wrong",
      "statements_opposite",
      "birth_replaced",
      "versions_changed",
    ];
    expect([...Object.keys(damage), ...elsewhere].sort()).toEqual([...REPORT_PROBLEMS].sort());
  });
});

describe("the reasons for a person to look first", () => {
  const few = (over: object) => ({ definition: { ...definition, ...over } }) as Partial<Against>;
  const reasons: Record<string, [(r: Draft) => void, Partial<Against>?]> = {
    few_statements: [() => undefined, few({ fewestStatements: { exact: 999, rough: 999 } })],
    many_on_border: [
      (r) => spoken(r).forEach((c) => c.statements.forEach((s) => (s.certainty = "border"))),
      few({ mostOnBorder: 0 }),
    ],
    many_left_out: [(r) => r.chapters.slice(2, 11).forEach((c) => (c.state = "left_out"))],
    offset_confirmed: [(r) => void (r.time.offsetConfirmed = true)],
    new_version: [(r) => void (r.revision = 2)],
    all_reports: [() => undefined, few({ review: "all" })],
  };
  it.each(Object.entries(reasons))("%s", (code, [change, more]) => {
    expect(check(change, more).review).toContain(code);
  });
  it("are all tested", () => {
    expect(Object.keys(reasons)).toEqual([...REVIEW_REASONS]);
  });
});

describe("settings that are no longer used", () => {
  it("are read by no product code: the chapters and rules come from the definitions", () => {
    const root = resolve(import.meta.dirname, "../..");
    // Where settings are described, checked and shown, not used.
    const about = /packages\/core\/src\/(config|admin)\/|apps\/web\/src\/(lib|components)\/admin/;
    const found = ["packages", "functions", "apps/web/src"].flatMap((folder) =>
      readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
        .filter(
          (e) => e.isFile() && /\.tsx?$/.test(e.name) && !e.parentPath.includes("node_modules"),
        )
        .map((e) => join(e.parentPath, e.name))
        .filter((path) => /["'`]report\.(chapters|rules)["'`]/.test(readFileSync(path, "utf8")))
        .map((path) => path.slice(root.length + 1).replaceAll("\\", "/")),
    );
    expect(found.length).toBeGreaterThan(1);
    expect(found.filter((path) => !about.test(path) && !path.includes("/admin-text"))).toEqual([]);
  });
});
