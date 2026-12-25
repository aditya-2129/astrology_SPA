/** The content in the repository: every word has the check that belongs to it. */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CHECK_POINTS } from "@arthaveda/core";
import { DHAN_YOG_FILES, readContentFiles } from "@arthaveda/infrastructure";

describe("the content files", () => {
  it("hold a passed AI check for the exact words of every rule and text", () => {
    const items = readContentFiles();
    expect(items).toHaveLength(567);
    for (const item of items) {
      expect(item.check, item.key).toMatchObject({ by: "ai", passed: [...CHECK_POINTS] });
    }
  });

  it("make a changed text a draft again", () => {
    const dir = mkdtempSync(join(tmpdir(), "content-"));
    try {
      cpSync(DHAN_YOG_FILES, dir, { recursive: true });
      const file = join(dir, "texts.en.json");
      writeFileSync(file, readFileSync(file, "utf8").replace("It is rare.", "It is very rare."));
      const unchecked = readContentFiles(dir).filter((item) => !item.check);
      expect(unchecked.map((item) => item.key)).toEqual(["dhan.five_eleven"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
