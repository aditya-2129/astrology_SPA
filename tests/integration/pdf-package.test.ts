/** The folder that goes to Appwrite with the report engine, outside of this repository. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RENDERERS, createPdfMaker } from "@arthaveda/pdf";
import { births } from "../../scripts/made-up-report.ts";
import { savedReports, subjectOf, template } from "../../scripts/made-up-pdf.ts";
import { APPWRITE_NATIVE, ownNative, packagePdf } from "../../scripts/package-pdf.ts";

describe("the packaged PDF program", () => {
  const folder = mkdtempSync(join(tmpdir(), "av-pdf-"));
  let paths: string[] = [];
  beforeAll(async () => {
    paths = await packagePdf(folder, ownNative());
  });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it("holds the program, template, fonts, two libraries and their licences only", () => {
    const own = paths.filter((path) => !path.includes("node_modules"));
    expect(own.sort()).toEqual(
      [
        "pdf/package.json",
        "pdf/program.mjs",
        ...Object.values(RENDERERS).map(({ file }) => `pdf/${file}`),
        "pdf/fonts/OFL.txt",
        ...template.fonts.map(({ file }) => `pdf/fonts/${file}`),
      ].sort(),
    );
    const libraries = paths.filter((path) => path.includes("node_modules"));
    expect(libraries).toHaveLength(11);
    expect(libraries.filter((path) => /LICENSE|NOTICES/.test(path))).toHaveLength(3);
    expect(libraries.filter((path) => path.endsWith(".node"))).toHaveLength(1);
    const program = readFileSync(join(folder, "pdf/program.mjs"), "utf8");
    expect(program).not.toMatch(/appwrite|astrologyapi|process\.env/i);
    expect(program.length).toBeLessThan(100_000);
  });

  it("makes the very same PDF as the source", async () => {
    const birth = births[0]!;
    const [report] = await savedReports(birth);
    const subject = subjectOf(birth, report!.language);
    const assets = join(folder, "pdf");
    const packed = createPdfMaker({ assets, program: join(assets, "program.mjs") });
    const [here, there] = await Promise.all([
      createPdfMaker().make(report!, subject, template),
      packed.make(report!, subject, template),
    ]);
    expect(there.bytes.equals(here.bytes)).toBe(true);
  });

  it("takes the library for Appwrite only from the address and checksum in the lock file", async () => {
    const lock = readFileSync(join(import.meta.dirname, "../../package-lock.json"), "utf8");
    expect(lock).toContain(`typst-ts-node-compiler-${APPWRITE_NATIVE}/-/`);
    const out = join(folder, "other");
    mkdirSync(out);
    await expect(packagePdf(out, "plan9-x64")).rejects.toThrow(/not locked/);
  });
});
