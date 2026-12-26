/** Checks for the words of public pages. Words are data: they are shown as text and never run. */
import { invalid, type Parser } from "../config/validate.ts";

const MARKUP = /[<>`]|\$\{|\{\{|\b(javascript|vbscript):/i;
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
/** Links are chosen from a list. An address inside a text could lead anywhere. */
const ADDRESS = /\bhttps?:|\bwww\.|\b[a-z0-9-]+\.(com|in|net|org|io|app|co|info|xyz|shop)\b/i;
const EMAIL = /[^\s@]+@[^\s@]+/;
const PHONE = /(?:\+|\b)\d(?:[\s().-]?\d){8,}/;
/** Prices come from the product, so a text can never show another one. */
const PRICE = /₹|\bRs\.?\s?\d|\b(INR|USD)\b|\$\s?\d|\d\s?(रुपये|रुपए|रुपया|रु\.|rupees?\b)/i;

/** A sentence or a heading of a page. Contact details and prices are kept elsewhere. */
export function pageText(max: number, min = 1): Parser<string> {
  return (value, path) => {
    if (typeof value !== "string") return invalid(path, "expected a string");
    if (value !== value.trim()) return invalid(path, "starts or ends with a space");
    if (value.length < min || value.length > max) return invalid(path, "length out of range");
    if (HIDDEN.test(value) || MARKUP.test(value)) {
      return invalid(path, "markup, templates and control characters are not allowed");
    }
    if (ADDRESS.test(value)) return invalid(path, "an internet address belongs into a link");
    if (EMAIL.test(value) || PHONE.test(value)) {
      return invalid(path, "contact details belong into the setting site.contact");
    }
    if (PRICE.test(value)) return invalid(path, "a price belongs to the product");
    return value;
  };
}

/** Missing information, written in [brackets]. */
export const hasGap = (text: string) => /\[[^\]]*\]/.test(text);
