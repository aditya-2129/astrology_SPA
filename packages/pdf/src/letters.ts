/** Which letters a font file has, from its own table. A letter that no font has stops the PDF. */

/** Every code point a TrueType font can draw. Tables of the formats 4 and 12 only, as Noto has. */
export function lettersOf(font: Uint8Array): ReadonlySet<number> {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const tables = view.getUint16(4);
  let cmap = -1;
  for (let at = 0; at < tables; at += 1) {
    const record = 12 + at * 16;
    if (view.getUint32(record) === 0x636d6170) cmap = view.getUint32(record + 8);
  }
  if (cmap < 0) throw new RangeError("A font without a table of letters");
  const letters = new Set<number>();
  for (let at = 0; at < view.getUint16(cmap + 2); at += 1) {
    const table = cmap + view.getUint32(cmap + 4 + at * 8 + 4);
    const format = view.getUint16(table);
    if (format === 12) {
      const groups = view.getUint32(table + 12);
      for (let g = 0; g < groups; g += 1) {
        const group = table + 16 + g * 12;
        const last = view.getUint32(group + 4);
        for (let code = view.getUint32(group); code <= last; code += 1) letters.add(code);
      }
    }
    if (format === 4) {
      const half = view.getUint16(table + 6);
      for (let s = 0; s < half; s += 2) {
        const last = view.getUint16(table + 14 + s);
        const first = view.getUint16(table + 16 + half + s);
        const delta = view.getUint16(table + 16 + half * 2 + s);
        const place = table + 16 + half * 3 + s;
        const offset = view.getUint16(place);
        for (let code = first; code <= last && code !== 0xffff; code += 1) {
          const glyph = offset === 0 ? code : view.getUint16(place + offset + (code - first) * 2);
          if (offset === 0 ? ((glyph + delta) & 0xffff) !== 0 : glyph !== 0) letters.add(code);
        }
      }
    }
  }
  return letters;
}

/** Every text within a value, without the keys and signs of JSON. */
export function textsOf(json: string): string {
  const texts: string[] = [];
  JSON.parse(json, (_key, value: unknown) => {
    if (typeof value === "string") texts.push(value);
    return value;
  });
  return texts.join(" ");
}

/** Spaces and joiners are never drawn. */
const SILENT = /[\s\u200b-\u200d\u2060]/u;

/**
 * Whether every letter can be drawn in plain and in bold, because a name stands in both. Headings
 * in another family hold approved words only, and there the renderer itself refuses a gap.
 */
export function hasAllLetters(
  text: string,
  fonts: readonly { readonly file: string; readonly letters: ReadonlySet<number> }[],
): boolean {
  const cuts = ["Regular", "SemiBold"].map((cut) =>
    fonts.filter(({ file }) => file.startsWith("NotoSans") && file.endsWith(`-${cut}.ttf`)),
  );
  return [...new Set(text)].every(
    (letter) =>
      SILENT.test(letter) ||
      // Some fonts have an empty shape for these.
      (!/\p{C}/u.test(letter) &&
        cuts.every((cut) => cut.some(({ letters }) => letters.has(letter.codePointAt(0)!)))),
  );
}
