/**
 * The letters a name may have so that the PDF can show it: English with its accents, and Hindi.
 * A test holds this list against the real font files. Without it, an order would only stop after
 * it was paid for.
 */
const PRINTABLE =
  /^[\u0020-\u007e\u00a0-\u00ac\u00ae-\u024f\u0300-\u0304\u0306-\u030c\u0323-\u0328\u0900-\u097f\u1e00-\u1eff\u200c\u200d\u2010-\u2015\u2018-\u201d]*$/u;

export const isPrintable = (text: string) => PRINTABLE.test(text.normalize("NFC"));
