/** The real program: the pages, the check against the report, and what happens at its limits. */
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  PDF_LIMITS,
  RENDERERS,
  SOURCE_PLACE,
  createPdfMaker,
  endsOf,
  findDifference,
  hasAllLetters,
  lettersOf,
  pdfData,
  piecesOf,
  readPdf,
  renderPdf,
  runProgram,
  squeeze,
  type PdfData,
} from "@arthaveda/pdf";
import { chartDrawing, parsePdfTemplate, type SavedReport } from "@arthaveda/core";
import { births } from "../../scripts/made-up-report.ts";
import { savedReports, subjectOf, template } from "../../scripts/made-up-pdf.ts";

const code = (detailCode: string) => expect.objectContaining({ detailCode });
const birth = births[0]!;
let en: SavedReport;
let hi: SavedReport;
let data: PdfData;
let pages: readonly string[];
const folder = mkdtempSync(join(tmpdir(), "pdf-test-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
beforeAll(async () => {
  [en, hi] = (await savedReports(birth)) as [SavedReport, SavedReport];
  data = pdfData(en, subjectOf(birth, "en"), template);
  pages = await readPdf(await renderPdf(data, template));
});

/** Rendered, read and compared, as for an order. */
async function check(changed: PdfData) {
  const read = await readPdf(await renderPdf(changed, template));
  return { read, difference: findDifference(changed, read), all: squeeze(read.join("")) };
}

describe("the PDF of a report", () => {
  it("says all that the report says in both languages, and is the same file each time", async () => {
    const maker = createPdfMaker();
    for (const report of [en, hi]) {
      const subject = subjectOf(birth, report.language);
      const first = await maker.make(report, subject, template);
      const second = await maker.make(report, subject, template);
      expect(first.pages).toBeGreaterThan(6);
      expect(first.pages).toBeLessThan(PDF_LIMITS.pages);
      expect(first.bytes.length).toBeLessThan(PDF_LIMITS.bytes / 4);
      expect(second.bytes.equals(first.bytes)).toBe(true);
    }
  });

  it("tags the file for screen readers and names no birth detail in its properties", async () => {
    const text = (await renderPdf(data, template)).toString("latin1");
    expect(text).toMatch(/pdfuaid:part|pdfuaid/);
    expect(text).toMatch(/\/Lang/);
    expect(text).not.toContain("Asha");
    expect(text).not.toMatch(/\/(?:JavaScript|JS|Launch|EmbeddedFile|URI)\b/);
  });

  it("takes a name as words, whatever it looks like", async () => {
    const names = [
      '#panic("x") #import "@preview/x:1.0.0" #sys.inputs',
      "$x^2$ *bold* _it_ `raw` <label> @ref // no /* note */ \\ end",
      "= Heading - list + number / term: x [a](b) {c} ~ --- ...",
      "Wolfeschlegelsteinhausenbergerdorffwelchevoralternwarengewissenhaftschaferswesen",
      "श्री क्षत्रिय ज्ञानेश्वर विद्याभूषण Dr. José O’Brien-Łukasz & Ñ",
    ];
    for (const name of names) {
      const { difference, all } = await check(
        pdfData(en, { ...subjectOf(birth, "en"), name }, template),
      );
      expect([name, difference]).toEqual([name, null]);
      expect(all).toContain(squeeze(name));
    }
  }, 30_000);

  it("stops at a letter that no font has, in plain and in bold", async () => {
    for (const name of ["Asha 😀", "ஆஷா", "আশা", "阿莎", "Asha \uE000", "Asha \u0000"]) {
      const subject = { ...subjectOf(birth, "en"), name };
      await expect(createPdfMaker().make(en, subject, template)).rejects.toThrow(
        code("pdf_letter_missing"),
      );
    }
  });

  it("carries a very long report over many pages", async () => {
    const { view } = data;
    const table = view.chapters.flatMap(({ tables }) => tables)[0]!;
    const long = {
      ...data,
      view: {
        ...view,
        chapters: view.chapters.map((chapter) => ({
          ...chapter,
          tables: chapter.tables.map((own) => ({
            ...own,
            rows: Array.from({ length: 6 }, () => own.rows).flat(),
          })),
          blocks: chapter.blocks.map((block) => ({
            ...block,
            statements: block.statements.map((s) => ({ ...s, text: `${s.text} `.repeat(4) })),
          })),
        })),
      },
    };
    const { read, difference, all } = await check(long);
    expect(difference).toBeNull();
    expect(read.length).toBeGreaterThan(pages.length + 5);
    // The head of a table stands again on each of its pages.
    expect(all.split(squeeze(table.head.join(""))).length).toBeGreaterThanOrEqual(2);
  });

  it("finds every name again, although a reader says joined letters twice", async () => {
    const maker = createPdfMaker();
    const names = ["गुड्डू", "बिट्टू", "सिद्धू", "लड्डू गोपाल", "जगद्गुरु", "छुट्टन लाल", "छुन्नू सिंह"];
    names.push("मच्छू राम", "खट्वांग", "विट्ठल भट्ट", "Sarpol-e Z̄ahāb", "q̣ T̄ Ďď");
    const made = await Promise.all(
      names.map((name) => maker.make(hi, { ...subjectOf(birth, "hi"), name }, template)),
    );
    expect(made).toHaveLength(names.length);
    const letters = [..."कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह"];
    const pairs = letters.flatMap((a) => letters.map((b) => `${a}्${b}`));
    const syllables = letters.flatMap((a) =>
      [..."ािीुूृॅेैॉोौंः"].flatMap((sign) => [`${a}${sign}`, `${a}्र${sign}`, `र्${a}${sign}`]),
    );
    const all = [...pairs, ...syllables];
    const parts = Array.from({ length: 12 }, (_, at) => all.filter((_x, i) => i % 12 === at));
    const found = await Promise.all(
      parts.map((some) =>
        check(pdfData(en, { ...subjectOf(birth, "en"), name: some.join(" ") }, template)),
      ),
    );
    expect(found.map(({ difference }) => difference)).toEqual(parts.map(() => null));
  }, 60_000);

  it("takes only joined letters twice, never other words, and no missing or changed ones", () => {
    const full = (all: string, wanted: string) => endsOf(all, 0, wanted).includes(all.length);
    expect(full("गुड्डूड्डू", "गुड्डू")).toBe(true);
    for (const wrong of ["गुड्ड", "गड्डू", "गुड्डूगोड्डू", "ड्डूगुड्डू", "गुड्डूराम", "डूगुड्डू"]) {
      expect(full(wrong, "गुड्डू"), wrong).toBe(false);
    }
    expect(full("AshaAsha", "Asha")).toBe(false);
    // Many ways to read it, and still quick.
    expect(full("क्क".repeat(40), "क्क".repeat(40))).toBe(true);
    expect(full(`${"क्क".repeat(200)}x`, "क्क".repeat(80))).toBe(false);
  });

  it("looks different with a second version of the template, and says the same", async () => {
    const second = parsePdfTemplate({
      ...template,
      colours: { ...template.colours, accent: "#1f4d3a" },
      sizes: { ...template.sizes, body: template.sizes.body + 1 },
    });
    const maker = createPdfMaker();
    const [one, two] = await Promise.all(
      [template, second].map((t) => maker.make(en, subjectOf(birth, "en"), t)),
    );
    expect(two!.bytes.equals(one!.bytes)).toBe(false);
    expect(two!.pages).toBeGreaterThanOrEqual(one!.pages);
  });

  it("draws nothing when a report has no numbers of the signs", () => {
    const old = {
      ...en,
      chapters: en.chapters.map((chapter) =>
        chapter.state === "left_out"
          ? chapter
          : { ...chapter, chart: chapter.chart.map((row) => ({ ...row, signNumber: undefined })) },
      ),
    };
    expect(chartDrawing(en)?.houses.flat()).toHaveLength(9);
    expect(chartDrawing(old)).toBeNull();
    expect(pdfData(old, subjectOf(birth, "en"), template).chart).toBeNull();
  });

  it("makes a report without a drawing, and one without a known time", async () => {
    const { difference } = await check({ ...data, chart: null });
    expect(difference).toBeNull();
    const subject = { ...subjectOf(birth, "en"), birthTime: null, place: null };
    const { all } = await check(pdfData(en, subject, template));
    expect(all).toContain("BornatNotknown");
  });
});

describe("the check against the report", () => {
  const change = (from: string, to: string) =>
    findDifference(
      data,
      pages.map((page) => page.replace(from, to)),
    );

  it("finds a changed, missing, added and moved piece", () => {
    expect(findDifference(data, pages)).toBeNull();
    const at = pages.findIndex((page, i) => i > 3 && page.length > 800);
    const line = pages[at]!.split(/\r?\n/).find((text) => text.trim().split(" ").length > 6)!;
    expect(change(line, "")).toMatchObject({ kind: "missing" });
    expect(change(line, `${line} not`)).not.toBeNull();
    expect(change(line, line.split(" ").reverse().join(" "))).not.toBeNull();
    expect(change("Asha Sample", "Asha Simple")).toMatchObject({ kind: "missing" });
    expect(findDifference(data, [...pages.slice(0, 4), ...pages.slice(5)])).not.toBeNull();
    const swapped = [...pages];
    [swapped[4], swapped[5]] = [swapped[5]!, swapped[4]!];
    expect(findDifference(data, swapped)).toMatchObject({ kind: "page_number" });
  });

  it("finds one wrong planet, house and row in the chart", () => {
    const houses = data.chart!.houses.map((house) => [...house]);
    houses[0] = [...houses[0]!, ...houses[5]!];
    houses[5] = [];
    const chart = { ...data.chart!, houses };
    expect(findDifference({ ...data, chart }, pages)).not.toBeNull();
    const shifted = { ...data.chart!, firstSign: (data.chart!.firstSign % 12) + 1 };
    expect(findDifference({ ...data, chart: shifted }, pages)).not.toBeNull();
    expect(findDifference({ ...data, chart: null }, pages)).toMatchObject({ kind: "added" });
  });

  it("finds a contents page that sends the reader to a wrong page", () => {
    const { title } = data.view.chapters[3]!;
    const listed = squeeze(pages[1]!);
    const number = new RegExp(`${squeeze(title)}(\\d+)`).exec(listed)![1]!;
    const wrong = listed.replace(
      `${squeeze(title)}${number}`,
      `${squeeze(title)}${pages.length + 1}`,
    );
    expect(findDifference(data, [pages[0]!, wrong, ...pages.slice(2)])).toMatchObject({
      kind: "contents",
    });
  });

  it("covers every word of the view", () => {
    const pieces = new Set(piecesOf(data).map(squeeze));
    const all = [...pieces].join("|");
    // Keys and tones steer the design. Everything else is said.
    const silent = new Set(["key", "id", "tone", "language", "labels"]);
    const missing: string[] = [];
    const walk = (value: unknown, key = "") => {
      if (silent.has(key)) return;
      if (typeof value === "string") {
        if (value && !all.includes(squeeze(value))) missing.push(value);
      } else if (value && typeof value === "object") {
        for (const [name, inner] of Object.entries(value)) {
          walk(inner, Array.isArray(value) ? key : name);
        }
      }
    };
    walk(data.view.chapters);
    expect(missing).toEqual([]);
  });
});

describe("the program at its limits", () => {
  const fake = resolve(import.meta.dirname, "../fixtures/pdf/fake-program.mjs");
  const limits = { timeMs: 20_000, memoryBytes: PDF_LIMITS.memoryBytes, answerBytes: 100_000 };

  it("gives nothing of this computer to the program, least of all keys", async () => {
    process.env.ARTHAVEDA_TEST_SECRET = "secret";
    const { content } = await runProgram(fake, { how: "environment" }, limits);
    delete process.env.ARTHAVEDA_TEST_SECRET;
    const { env } = JSON.parse(content.toString()) as { env: string[] };
    const allowed = /^(?:TZ|(?:https?|all)_proxy|SystemRoot|TEMP|TMP)$/i;
    // Windows adds a few names of its own to every program.
    const fromWindows =
      /^(?:SYSTEMDRIVE|WINDIR|COMSPEC|PATHEXT|PATH|USERPROFILE|HOMEDRIVE|HOMEPATH|LOGONSERVER|USERDOMAIN|USERNAME)$/i;
    expect(env.filter((name) => !allowed.test(name) && !fromWindows.test(name))).toEqual([]);
  });

  it.each([
    ["hang", { timeMs: 700 }, "pdf_too_slow"],
    ["many", { answerBytes: 10_000 }, "pdf_too_large"],
    ["silent", {}, "pdf_stopped"],
    ["crash", {}, "pdf_stopped"],
    ["half", {}, "pdf_stopped"],
    ["says", {}, "pdf_not_made"],
  ])("ends a program that goes wrong: %s", async (how, other, problem) => {
    await expect(
      runProgram(fake, { how, bytes: 200_000 }, { ...limits, ...other }),
    ).rejects.toThrow(code(problem));
  });

  it("stops one that takes too much memory", async () => {
    await expect(runProgram(fake, { how: "hang" }, limits, () => Infinity)).rejects.toThrow(
      code("pdf_too_much_memory"),
    );
  });

  it("refuses a changed font or template, a missing font, and too much data", async () => {
    const assets = join(folder, "assets");
    cpSync(SOURCE_PLACE.assets, assets, { recursive: true });
    const place = { ...SOURCE_PLACE, assets };
    const font = join(assets, "fonts", template.fonts[0]!.file);
    writeFileSync(font, Buffer.concat([readFileSync(font), Buffer.from("x")]));
    await expect(renderPdf(data, template, place)).rejects.toThrow(code("pdf_font_changed"));
    rmSync(font);
    await expect(renderPdf(data, template, place)).rejects.toThrow(code("pdf_not_made"));
    cpSync(join(SOURCE_PLACE.assets, "fonts"), join(assets, "fonts"), { recursive: true });
    const file = join(assets, RENDERERS[template.renderer].file);
    writeFileSync(file, `${readFileSync(file, "utf8")}\nMore`);
    await expect(renderPdf(data, template, place)).rejects.toThrow(code("pdf_font_changed"));
    await expect(
      renderPdf(data, template, SOURCE_PLACE, { ...PDF_LIMITS, dataBytes: 1_000 }),
    ).rejects.toThrow(code("pdf_too_large"));
    await expect(
      createPdfMaker(SOURCE_PLACE, { ...PDF_LIMITS, pages: 3 }).make(
        en,
        subjectOf(birth, "en"),
        template,
      ),
    ).rejects.toThrow(code("pdf_too_large"));
    // Without one of its families the renderer only warns, and the words would be gone.
    const less = { ...template, fonts: template.fonts.filter((f) => !/Serif/.test(f.file)) };
    await expect(renderPdf(data, less)).rejects.toThrow(code("pdf_not_made"));
  });

  it("knows the fonts of the template by their checksums, and finds their letters", () => {
    const fonts = template.fonts.map(({ file, sha256 }) => {
      const bytes = readFileSync(join(SOURCE_PLACE.assets, "fonts", file));
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(sha256);
      return { file, letters: lettersOf(bytes) };
    });
    expect(hasAllLetters("Aé ₹ — ’ अक्षर ज़ १ ।", fonts)).toBe(true);
    for (const letter of ["😀", "ஆ", "阿", "\u0000"]) {
      expect(hasAllLetters(`A${letter}`, fonts)).toBe(false);
    }
    const plain = fonts.filter(({ file }) => file.endsWith("Regular.ttf"));
    expect(hasAllLetters("A", plain)).toBe(false);
  });
});
