/** Mobile numbers in one form: `+` and digits. A valid shape is not proof of ownership. */

/** Countries accepted now. Adding one means adding a line and its tests. */
const COUNTRIES = [{ code: "91", national: /^[6-9]\d{9}$/ }] as const;
const HOME = COUNTRIES[0];

export type PhoneResult =
  | { readonly ok: true; readonly e164: string }
  | { readonly ok: false; readonly reason: "phone_invalid" | "phone_country" };

/** Devanagari digits become 0-9, as full-width ones do through NFKC. */
const plainDigits = (value: string) =>
  value.normalize("NFKC").replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - 0x0966));

export function normalizePhone(input: string): PhoneResult {
  const invalid = { ok: false, reason: "phone_invalid" } as const;
  if (input.length > 40) return invalid;
  // Spaces, brackets, dots, every kind of hyphen and invisible direction marks.
  const value = plainDigits(input).replace(
    /[\s().\-\u2010-\u2015\u2212\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
    "",
  );
  if (!/^\+?\d+$/.test(value)) return invalid;

  const international = value.startsWith("+")
    ? value.slice(1)
    : value.startsWith("00")
      ? value.slice(2)
      : null;
  if (international !== null) {
    const country = COUNTRIES.find((c) => international.startsWith(c.code));
    if (!country) return { ok: false, reason: "phone_country" };
    return country.national.test(international.slice(country.code.length))
      ? { ok: true, e164: `+${international}` }
      : invalid;
  }

  // Length decides: ten digits starting 91 are a national number, twelve hold the country code.
  const national =
    value.length === 11 && value.startsWith("0")
      ? value.slice(1)
      : value.length === 12 && value.startsWith(HOME.code)
        ? value.slice(HOME.code.length)
        : value;
  return HOME.national.test(national) ? { ok: true, e164: `+${HOME.code}${national}` } : invalid;
}
