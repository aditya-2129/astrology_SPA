/** One simple form for typed and stored names, so accents and capitals do not matter. */
export function foldName(text: string): string {
  return (
    text
      .normalize("NFD")
      // Accents on Latin letters only. The vowel signs of Hindi are part of the word.
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[\u093c\u200c\u200d]/g, "")
      .normalize("NFC")
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
      .trim()
  );
}

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });
export const countryName = (code: string) => countryNames.of(code) ?? code;

/** "Aurangabad, Bihar, India" with the district where it says more. */
export function townLabel(town: {
  readonly name: string;
  readonly district: string;
  readonly state: string;
  readonly country: string;
  readonly near?: string;
}): string {
  const parts = [town.near ? `${town.name} (near ${town.near})` : town.name];
  if (town.district) {
    // "Bangalore Urban" and "Paris" need no word behind them, a repeated name does.
    const same = foldName(town.district) === foldName(town.name);
    parts.push(same ? `${town.district} district` : town.district);
  }
  if (town.state && foldName(town.state) !== foldName(parts.at(-1)!)) parts.push(town.state);
  parts.push(countryName(town.country));
  return parts.join(", ");
}
