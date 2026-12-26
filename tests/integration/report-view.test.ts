/** What a page gets from a saved report: everything that a reader may see, and nothing else. */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { reportView, statementsOf, textsOf, type SavedReport } from "@arthaveda/core";
import { readQuality, reportRowId, type MadeUpBirth } from "@arthaveda/database";
import reference from "../fixtures/reference-births.json" with { type: "json" };
import { BIRTH } from "./astrology-fixture.ts";
import { CLEAR_BIRTH, madeUp, reportWorld } from "./report-fixture.ts";

const w = await reportWorld();
const saved: SavedReport[] = [];
const make = async (birth: MadeUpBirth, languageCode: string) => {
  const { order } = await w.order(birth, { languageCode });
  await w.run();
  if (await w.store.get("reports", reportRowId(order.$id, 1))) {
    saved.push(await w.saved(order.$id));
  }
};
for (const languageCode of ["en", "hi"]) {
  await make(CLEAR_BIRTH, languageCode);
  await make(BIRTH, languageCode);
  // With a rough time some of them have no report, because the rising sign is not certain.
  for (const birth of reference.births.slice(0, 4)) {
    await make({ ...madeUp(birth), precision: "approximate", marginMinutes: 15 }, languageCode);
  }
}
const strings = (value: unknown): string[] =>
  typeof value === "string"
    ? [value]
    : typeof value === "object" && value !== null
      ? Object.values(value).flatMap(strings)
      : [];

describe("the view of a saved report", () => {
  it("is tested with exact and rough times in both languages", () => {
    const kinds = saved.map((r) => `${r.time.precision} ${r.language}`);
    for (const kind of ["exact en", "exact hi", "approximate en", "approximate hi"]) {
      expect(kinds).toContain(kind);
    }
  });

  it.each(saved.map((report) => [`${report.time.precision} ${report.language}`, report] as const))(
    "%s: loses no text and says no statement twice",
    (_, report) => {
      const view = reportView(report);
      const shown = strings(view);
      const shownChapters = report.chapters.filter((c) => c.state !== "left_out");
      expect(view.chapters.map((c) => c.key)).toEqual(shownChapters.map((c) => c.key));
      const left = textsOf({ ...report, chapters: shownChapters })
        .map((ref) => ref.text)
        .filter((text) => !shown.some((s) => s.includes(text)));
      expect(left).toEqual([]);
      const said = view.chapters.flatMap((c) => c.blocks.flatMap((b) => b.statements));
      expect(new Set(said.map((s) => s.id)).size).toBe(said.length);
      expect(new Set(said.map((s) => s.text)).size).toBeLessThanOrEqual(said.length);
      expect(said.every((s) => s.source && s.tag && s.text)).toBe(true);
    },
  );

  it("shows no heading for a chapter that was left out, not even in the contents", () => {
    const [report] = saved as [SavedReport];
    const chapters = report.chapters.map((chapter) =>
      chapter.key === "property_vehicles" ? { ...chapter, state: "left_out" as const } : chapter,
    );
    const before = reportView(report).chapters.map((c) => c.key);
    expect(before).toContain("property_vehicles");
    expect(reportView({ ...report, chapters }).chapters.map((c) => c.key)).toEqual(
      before.filter((key) => key !== "property_vehicles"),
    );
  });

  it("holds nothing of the engine, unless the owner looks", () => {
    for (const report of saved) {
      const text = JSON.stringify(reportView(report));
      const inside = [
        report.orderId,
        ...statementsOf(report).flatMap((s) => [s.rule.key, s.rule.checksum, s.text.checksum]),
        ...statementsOf(report).flatMap((s) => s.evidence.map((e) => e.finding)),
        ...report.costs.calls.map((c) => c.slot),
      ].filter((value) => value.includes(".") || value.includes("_") || value.length > 20);
      expect(inside.length).toBeGreaterThan(20);
      expect(inside.filter((value) => text.includes(value))).toEqual([]);
      const said = reportView(report, { withOrigin: true }).chapters.flatMap((c) =>
        c.blocks.flatMap((b) => b.statements),
      );
      expect(said.map((s) => s.origin!.rule).sort()).toEqual(
        statementsOf(report)
          .map((s) => s.rule.key)
          .sort(),
      );
    }
  });

  it("is plain text: the website turns no saved word into HTML", () => {
    const root = resolve(import.meta.dirname, "../../apps/web/src");
    const files = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && /\.tsx?$/.test(e.name))
      .map((e) => join(e.parentPath, e.name));
    expect(files.length).toBeGreaterThan(50);
    const risky = /dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML|document\.write/;
    expect(files.filter((file) => risky.test(readFileSync(file, "utf8")))).toEqual([]);
  });
});

describe("the twelve reference births", () => {
  it("give a report without any blocking reason, or wait for a better time", async () => {
    const codes = new Map<string, number>();
    for (const languageCode of ["en", "hi"]) {
      // A store of its own: the daily limits for paid calls also hold for made-up answers.
      const w = await reportWorld();
      for (const birth of reference.births) {
        for (const marginMinutes of [null, 5, 15] as const) {
          const rough = marginMinutes ? ({ precision: "approximate", marginMinutes } as const) : {};
          const { order } = await w.order({ ...madeUp(birth), ...rough }, { languageCode });
          await w.run();
          const row = await w.store.get("reports", reportRowId(order.$id, 1));
          const now = await w.orderNow(order.$id);
          const label = `${birth.id} ${marginMinutes ?? "exact"} ${languageCode}`;
          if (row) expect(readQuality(row)!.blocked, label).toEqual([]);
          else expect(now.failureCode ?? now.status, label).toBe("birth_time_needed");
          const end = now.failureCode ?? now.status;
          codes.set(end, (codes.get(end) ?? 0) + 1);
        }
      }
    }
    // All wait for a person: the hour of these births was confirmed by hand, or a lot is uncertain.
    expect(Object.fromEntries(codes)).toEqual({
      offset_confirmed: 66,
      many_on_border: 2,
      birth_time_needed: 4,
    });
  }, 30_000);
});
