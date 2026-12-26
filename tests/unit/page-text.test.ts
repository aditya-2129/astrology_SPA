/** The words of the customer pages: complete in both languages, and none left in the code. */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { en, type Texts } from "../../apps/web/src/text/en.ts";
import { hi } from "../../apps/web/src/text/hi.ts";
import { LAST_RESORT, MISSING } from "../../apps/web/src/text/last-resort.ts";
import { fill } from "../../apps/web/src/lib/fill.ts";
import {
  accountProblem,
  clockText,
  dateTime,
  longDate,
  orderProblem,
  waitText,
} from "../../apps/web/src/lib/page-text.ts";

const SRC = resolve(import.meta.dirname, "../../apps/web/src");

const flat = (value: unknown, path = ""): [string, string][] =>
  typeof value === "string"
    ? [[path, value]]
    : Object.entries(value as object).flatMap(([key, inner]) => flat(inner, `${path}.${key}`));

describe("both languages", () => {
  const english = flat(en);
  const hindi = new Map(flat(hi));

  it("have the same entries with the same values in braces", () => {
    expect([...hindi.keys()].sort()).toEqual(english.map(([path]) => path).sort());
    const braces = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
    for (const [path, text] of english) {
      expect(braces(hindi.get(path)!), path).toBe(braces(text));
      expect(hindi.get(path) === "", path).toBe(text === "");
    }
  });

  it("are really two languages", () => {
    // The name of the other language, and names that Hindi writes the same way.
    const same = [".frame.otherLanguage", ".review.whatsapp"];
    for (const [path, text] of english) {
      if (!text || same.includes(path)) continue;
      expect(hindi.get(path), path).toMatch(/\p{Script=Devanagari}/u);
      expect(text, path).not.toMatch(/\p{Script=Devanagari}/u);
    }
  });

  it("stop the build when a Hindi text is missing", () => {
    const { skip, ...frame } = hi.frame;
    // @ts-expect-error Without this error, a page could be shown with a hole in it.
    const broken: Texts = { ...hi, frame };
    expect([typeof skip, "skip" in broken.frame]).toEqual(["string", false]);
  });

  it("say the same on the page of last resort", () => {
    for (const { language, title, text, again } of LAST_RESORT) {
      const { frame } = { en, hi }[language];
      expect([title, text, again]).toEqual([frame.errorTitle, frame.errorBody, frame.again]);
    }
    for (const [language, { title, text, home }] of Object.entries(MISSING)) {
      const { frame } = { en, hi }[language as "en"];
      expect([title, text, home]).toEqual([frame.missingTitle, frame.missingBody, frame.toHome]);
    }
  });
});

describe("the code of the customer pages", () => {
  const files = readdirSync(SRC, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => !/[\\/](admin|design)[\\/]|admin-|content-text/.test(relative(SRC, file)));
  const NAMES = ["ArthaVeda", "GeoNames"];
  const SPOKEN =
    /^(aria-label|title|label|legend|hint|alt|placeholder|busyText|text|error|confirm)$/;

  /** English for the owner stands inside an element that says so. */
  const isMarkedEnglish = (node: ts.Node): boolean => {
    for (let at = node.parent; at; at = at.parent) {
      if (!ts.isJsxElement(at)) continue;
      const { properties } = at.openingElement.attributes;
      if (properties.some((one) => one.getText() === 'lang="en"')) return true;
    }
    return false;
  };
  function wordsIn(name: string, content: string): string[] {
    const source = ts.createSourceFile(
      name,
      content,
      ts.ScriptTarget.ES2023,
      true,
      ts.ScriptKind.TSX,
    );
    const found: string[] = [];
    const visit = (node: ts.Node) => {
      const text = ts.isJsxText(node)
        ? node.text.trim()
        : ts.isStringLiteralLike(node) &&
            ((ts.isJsxAttribute(node.parent) && SPOKEN.test(node.parent.name.getText())) ||
              // Two words or more in a value: a sentence, unless it is a list of classes.
              (ts.isJsxExpression(node.parent) && !ts.isJsxAttribute(node.parent.parent)))
          ? node.text.trim()
          : "";
      if (/\p{L}/u.test(text) && !NAMES.includes(text) && !isMarkedEnglish(node)) {
        found.push(`${name}: ${text}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  }

  it("holds no words of its own", () => {
    expect(files.length).toBeGreaterThan(30);
    expect(files.flatMap((f) => wordsIn(relative(SRC, f), readFileSync(f, "utf8")))).toEqual([]);
  });
  it("would be caught with one", () => {
    expect(wordsIn("a.tsx", `<p>Order now</p>`)).toHaveLength(1);
    expect(wordsIn("a.tsx", `<Field label="Your name" />`)).toHaveLength(1);
    expect(wordsIn("a.tsx", `<p>{"Order now"}</p>`)).toHaveLength(1);
    expect(wordsIn("a.tsx", `<p className="flex gap-2">{t.order.title}</p>`)).toEqual([]);
  });
  it("uses nothing from the admin site", () => {
    const wrong = files.filter((file) =>
      /from "[^"]*(components\/admin|admin-text|admin-client|\.\/admin\/)/.test(
        readFileSync(file, "utf8"),
      ),
    );
    expect(wrong.map((file) => relative(SRC, file))).toEqual([]);
  });
});

describe("texts with values", () => {
  it("write a date the same as the browser would, in both languages", () => {
    for (const month of Array.from({ length: 12 }, (_, at) => at + 1)) {
      const date = `1987-${String(month).padStart(2, "0")}-05`;
      const by = (locale: string) =>
        new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(
          new Date(date),
        );
      expect(longDate(en, date)).toBe(by("en-GB"));
      expect(longDate(hi, date)).toBe(by("hi-IN-u-nu-latn"));
    }
    // Midnight in India is still the day before in UTC.
    expect(dateTime(en, "2026-12-31T18:30:00.000Z")).toBe("1 January 2027, 00:00");
  });

  it("name the clock time, a wait and a problem", () => {
    expect(clockText(en, 19_800)).toBe("5 hours 30 minutes ahead of UTC");
    expect(clockText(en, -3_600)).toBe("1 hour behind UTC");
    expect(clockText(en, 19_270)).toBe("5 hours 21 minutes 10 seconds ahead of UTC");
    expect(clockText(hi, 19_800)).toBe("UTC से 5 घंटे 30 मिनट आगे");
    expect(clockText(hi, 0)).toBe("UTC के बराबर");
    expect(waitText(en, undefined)).toBe("1 minute");
    expect(waitText(en, 86_400)).toBe("24 hours");
    expect(orderProblem(en, { code: "busy", retryAfter: 600 }, "open")[1]).toBe(
      "Your details are still here. Try again in 10 minutes.",
    );
    expect(orderProblem(en, { code: "unavailable" }, "none")[1]).toBe(
      "Try again in a few minutes.",
    );
    expect(orderProblem(en, { code: "bad_origin" }, "none")).toEqual(en.orderProblems.other);
    expect(accountProblem(hi, { code: "toString" as never })).toEqual(hi.accountProblems.other);
    expect(fill("{a} and {b}", { a: "$&" })).toBe("$& and {b}");
  });
});
