/** The sample in the repository is made from the invented birth and from nothing else. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CONTENT_LANGUAGES,
  PICTURE_KEYS,
  PICTURE_SIZE,
  SAMPLE_TEXTS,
  picturePath,
  samplePath,
} from "@arthaveda/core";
import { readPdf } from "@arthaveda/pdf";
import { describe, expect, it } from "vitest";
import {
  PAGES_FOLDER,
  PUBLIC_FOLDER,
  SAMPLE,
  makeSample,
  textsOfSample,
} from "../../scripts/make-samples.ts";

/** Width and height as a WebP file says them itself. */
function sizeOf(webp: Buffer) {
  const at = webp.indexOf("VP8 ");
  return {
    width: webp.readUInt16LE(at + 14) & 0x3fff,
    height: webp.readUInt16LE(at + 16) & 0x3fff,
  };
}

describe("The sample that everybody may read", () => {
  it("was made from the texts that the reports use now", () => {
    expect(textsOfSample(), "run node scripts/make-samples.ts").toBe(SAMPLE_TEXTS[SAMPLE]);
  });

  it.each(CONTENT_LANGUAGES)("comes out the same when it is made again (%s)", async (language) => {
    const { page, pdf } = await makeSample(language);
    const saved = JSON.parse(readFileSync(join(PAGES_FOLDER, `dhan-yog.${language}.json`), "utf8"));
    expect(JSON.parse(JSON.stringify(page))).toEqual(saved);
    const file = readFileSync(join(PUBLIC_FOLDER, `${samplePath(SAMPLE, "report", language)}.pdf`));
    expect(await readPdf(file)).toEqual(await readPdf(pdf.bytes));
    expect(file.length).toBe(saved.pdf.sizeBytes);
  });

  it("says on every page that it is made up", async () => {
    for (const language of CONTENT_LANGUAGES) {
      const path = join(PUBLIC_FOLDER, `${samplePath(SAMPLE, "report", language)}.pdf`);
      const mark = language === "en" ? "TEST, not a real birth chart" : "असली जन्म कुंडली नहीं";
      const [cover, contents, ...rest] = await readPdf(readFileSync(path));
      expect(cover).toContain(language === "en" ? "The calculation is made up" : "बनावटी");
      expect(contents).toBeDefined();
      for (const page of rest) expect(page.replace(/\s+/g, " ")).toContain(mark);
    }
  });

  it("has every picture that a page can choose, in both languages and small enough", () => {
    for (const language of CONTENT_LANGUAGES) {
      let bytes = 0;
      for (const key of PICTURE_KEYS) {
        const file = join(PUBLIC_FOLDER, picturePath(key, language));
        expect(existsSync(file), file).toBe(true);
        const picture = readFileSync(file);
        expect(sizeOf(picture)).toEqual({ ...PICTURE_SIZE });
        bytes += picture.length;
      }
      expect(bytes).toBeLessThan(250_000);
    }
  });
});
