/** The written coverage list and the code say the same (roadmap: complete inventory). */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { format, resolveConfig } from "prettier";
import { describe, expect, it } from "vitest";
import { MICROS_PER_RUPEE, OPERATIONS, OPERATION_KEYS } from "@arthaveda/astrology";
import documented from "../fixtures/astrology-documented.json" with { type: "json" };

const FILE = resolve(import.meta.dirname, "../../docs/phase-07/coverage.md");
const PART = /(<!-- operations:start -->\n)[\s\S]*?(<!-- operations:end -->)/;
const INPUTS = {
  birth: "Birth",
  period: "Birth, main period",
  place: "Place name, number of rows",
  offset: "Coordinates, date",
} as const;

const table = () =>
  [
    "| Operation | Path | Input | What we keep | Cost | Needs first | Exact birth time | True for | Languages | Check | Status |",
    `|${" --- |".repeat(11)}`,
    ...OPERATION_KEYS.map((key) => {
      const o = OPERATIONS[key];
      return `| ${[
        `\`${key}\``,
        `\`${o.path}\``,
        INPUTS[o.input],
        o.output,
        `₹${(o.costMicros / MICROS_PER_RUPEE).toFixed(2)}`,
        o.needs.map((n) => `\`${n}\``).join(", ") || "-",
        o.needsBirthTime ? "Yes" : "No",
        o.validFor === "always" ? "Always" : "The order",
        o.languages === "eight" ? "Their 8, we ask for English" : "English",
        `v${o.checkVersion}`,
        o.verification,
      ].join(" | ")} |`;
    }),
  ].join("\n");

describe("coverage list", () => {
  it("matches the code", async () => {
    const now = readFileSync(FILE, "utf8").replaceAll("\r\n", "\n");
    const next = await format(now.replace(PART, `$1\n${table()}\n\n$2`), {
      ...(await resolveConfig(FILE)),
      filepath: FILE,
    });
    // UPDATE_COVERAGE=1 writes the table after a change in the code.
    if (process.env.UPDATE_COVERAGE === "1") writeFileSync(FILE, next);
    else expect(now).toBe(next);
  });

  it("claims nothing that is not proven", () => {
    const samples = Object.keys(documented);
    for (const key of OPERATION_KEYS) {
      const operation = OPERATIONS[key];
      // Only the owner-approved live test may change this, together with its record.
      expect(operation.verification, key).toBe("simulated");
      expect(
        samples.some((name) => key.startsWith(name)),
        key,
      ).toBe(true);
      expect(operation.costMicros).toBeGreaterThan(0);
      for (const need of operation.needs) expect(OPERATION_KEYS).toContain(need);
    }
  });
});
