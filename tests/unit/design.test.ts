/** Colours come from globals.css only, and every pair of them can be read. */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MAIN_COLOURS,
  contrast,
  mainColour,
  mainColourProblems,
} from "../../apps/web/src/lib/brand.ts";

const SRC = resolve(import.meta.dirname, "../../apps/web/src");
const CSS = readFileSync(join(SRC, "app/globals.css"), "utf8");

/** The values of the first block that starts with this selector. */
function block(selector: string): Record<string, string> {
  const from = CSS.indexOf(`\n${selector} {`);
  if (from < 0) throw new Error(`No block for ${selector}`);
  const text = CSS.slice(from, CSS.indexOf("}", from));
  return Object.fromEntries([...text.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
}
const linked = {
  primary: "var(--main)",
  "primary-hover": "var(--main-deep)",
  chosen: "var(--main-light)",
};
/** The colours a customer page has with this main colour, on white or on the main colour. */
function colours(main: string, onMain: boolean) {
  const values: Record<string, string> = {
    ...block(":root"),
    ...linked,
    background: "#ffffff",
    ...(main === "plum" ? {} : block(`[data-main="${main}"]`)),
    ...block(".site"),
    ...(onMain ? block(".on-main") : {}),
  };
  const read = (name: string): string => {
    const value = values[name];
    if (!value) throw new Error(`No colour ${name}`);
    const inner = /^var\(--([\w-]+)\)$/.exec(value)?.[1];
    return inner ? read(inner) : value;
  };
  return read;
}
/** Text needs 4.5, edges and signs 3. Ours have a little more. */
const PAIRS: readonly (readonly [string, string, number])[] = [
  ["foreground", "background", 7],
  ["foreground", "surface", 7],
  ["foreground", "chosen", 7],
  ["muted-foreground", "background", 4.5],
  ["muted-foreground", "surface", 4.5],
  ["primary", "background", 4.5],
  ["primary", "surface", 4.5],
  ["primary", "chosen", 4.5],
  ["primary-foreground", "primary", 4.5],
  ["primary-foreground", "primary-hover", 4.5],
  ["input", "background", 3],
];
const MESSAGES: readonly (readonly [string, string, number])[] = [
  ...["success", "warning", "danger", "info", "neutral"].flatMap((name) => [
    [name, `${name}-soft`, 4.5] as const,
    [name, "background", 4.5] as const,
    ["foreground", `${name}-soft`, 7] as const,
  ]),
];

describe("colours", () => {
  it.each(MAIN_COLOURS)("can be read with %s as the main colour", (main) => {
    for (const onMain of [false, true]) {
      const read = colours(main, onMain);
      for (const [first, second, least] of PAIRS) {
        const found = contrast(read(first), read(second));
        expect(found, `${first} on ${second}${onMain ? ", inverted" : ""}`).toBeGreaterThanOrEqual(
          least,
        );
      }
    }
    const read = colours(main, false);
    for (const [first, second, least] of MESSAGES) {
      expect(contrast(read(first), read(second)), `${first} on ${second}`).toBeGreaterThanOrEqual(
        least,
      );
    }
    const base = { white: "#ffffff", ink: read("foreground"), danger: read("danger") };
    const values = { main: read("main"), deep: read("main-deep"), light: read("main-light") };
    expect(mainColourProblems(values, base)).toEqual([]);
  });

  it("refuse a main colour that cannot be read, and any that is not on the list", () => {
    const base = { white: "#ffffff", ink: "#1f1b22", danger: "#a3191b" };
    const plum = { main: "#5b2a4e", deep: "#451e3b", light: "#f5e1ec" };
    expect(mainColourProblems({ ...plum, main: "#c98bb8" }, base)).not.toEqual([]);
    expect(mainColourProblems({ ...plum, main: "#a3191b" }, base)).not.toEqual([]);
    expect(() => mainColourProblems({ ...plum, main: "red;}" }, base)).toThrow(RangeError);
    expect(mainColour("teal")).toBe("teal");
    for (const odd of ["", "red", "#fff", null, 'x"onload="']) expect(mainColour(odd)).toBe("plum");
  });

  it("of the logo are those of the website", () => {
    const icon = readFileSync(join(SRC, "app/icon.svg"), "utf8");
    expect(icon).toContain(`fill="${block(":root").main}"`);
  });

  it("stand in no page and no part", () => {
    const LOOSE =
      /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b(?!-)|\b(?:rgba?|hsla?|oklch)\(|\b(?:bg|text|border|fill|stroke|outline|ring|from|to|accent|decoration)-(?:white|black|\[#|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d)/i;
    expect(LOOSE.test('className="bg-white"')).toBe(true);
    expect(LOOSE.test('className="text-red-600"')).toBe(true);
    expect(LOOSE.test('className="bg-surface text-neutral"')).toBe(false);
    const found = readdirSync(SRC, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
      .map((entry) => relative(SRC, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
      // A camera needs black on white, whatever the look.
      .filter((file) => file !== "components/ui/qr-code.tsx")
      .filter((file) => LOOSE.test(readFileSync(join(SRC, file), "utf8")));
    expect(found).toEqual([]);
  });
});
