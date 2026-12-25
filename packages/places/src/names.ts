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

/**
 * How a folded name sounds, for spellings that people mix up: Tiruwannamalai and Tiruvannamalai,
 * Kanpoor and Kanpur. Only for suggestions, because different names can get the same form. Hindi stays.
 */
export function soundOf(folded: string): string {
  return folded
    .replace(/w/g, "v")
    .replace(/ph/g, "f")
    .replace(/sh/g, "s")
    .replace(/c(?!h)|q/g, "k")
    .replace(/([bdgjkt])h/g, "$1")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/z/g, "j")
    .replace(/([a-z])\1+/g, "$1");
}

/** One letter more, less or different, or two neighbours swapped. */
export function isOneApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start += 1;
  const restA = a.slice(start);
  const restB = b.slice(start);
  return (
    restA.slice(1) === restB.slice(1) ||
    restA.slice(1) === restB ||
    restA === restB.slice(1) ||
    (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2))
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
