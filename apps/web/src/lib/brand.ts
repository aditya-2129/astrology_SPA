/**
 * What an admin may change about the look, and the check that refuses the rest. The values stand
 * in globals.css. Fonts, sizes, spacing, corners and the colours of messages are fixed.
 * Phase 14 connects the setting. See docs/phase-13/implementation-plan.md section 7.
 */
export const MAIN_COLOURS = ["plum", "indigo", "teal", "slate"] as const;
export type MainColour = (typeof MAIN_COLOURS)[number];

/** Anything that is not a name of the list counts as plum, so no text can carry a style. */
export const mainColour = (value: unknown): MainColour =>
  MAIN_COLOURS.find((name) => name === value) ?? "plum";

function luminance(colour: string): number {
  const digits = /^#([0-9a-f]{6})$/i.exec(colour)?.[1];
  if (!digits) throw new RangeError("A colour is written as # and six digits");
  const [r, g, b] = [0, 2, 4].map((at) => {
    const part = parseInt(digits.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** From 1 to 21. Text needs 4.5, edges of fields and signs need 3 (WCAG 2.2, level AA). */
export function contrast(first: string, second: string): number {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a) as [
    number,
    number,
  ];
  return (light + 0.05) / (dark + 0.05);
}

export interface MainColourValues {
  readonly main: string;
  readonly deep: string;
  readonly light: string;
}
/** Why a main colour cannot be used. An empty list: it can. */
export function mainColourProblems(
  { main, deep, light }: MainColourValues,
  { white, ink, danger }: { readonly white: string; readonly ink: string; readonly danger: string },
): readonly string[] {
  const pairs: readonly (readonly [string, string, string, number])[] = [
    ["white on the main colour", white, main, 7],
    ["white on the pressed colour", white, deep, 7],
    ["text on what is chosen", ink, light, 7],
    ["the main colour on what is chosen", main, light, 4.5],
    ["the light colour on the main colour", light, main, 4.5],
    // A button that deletes must not look like the main button.
    ["the main colour beside the colour for danger", main, danger, 1.2],
  ];
  return pairs.filter(([, a, b, least]) => contrast(a, b) < least).map(([name]) => name);
}
