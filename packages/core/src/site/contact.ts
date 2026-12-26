/**
 * How customers reach the business. Unlike other settings it may hold an email address and a
 * phone number, because it is made to be shown. Nothing here is ever invented: an empty field is
 * shown as a gap, and a release for customers cannot have one.
 */
import { invalid, object, type Parser } from "../config/validate.ts";

const BAD = /[<>`\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]|\$\{|\{\{/;
const line =
  (max: number): Parser<string> =>
  (value, path) =>
    typeof value === "string" && value.length <= max && value === value.trim() && !BAD.test(value)
      ? value
      : invalid(path, "expected plain text without spaces at the ends");
const either =
  (pattern: RegExp, what: string): Parser<string> =>
  (value, path) =>
    value === "" || (typeof value === "string" && value.length <= 120 && pattern.test(value))
      ? value
      : invalid(path, `expected ${what} or nothing`);
const email = either(/^[a-z0-9][a-z0-9._+-]*@[a-z0-9-]+(\.[a-z0-9-]+)+$/i, "an email address");
const phone = either(/^\+?\d[\d ]{6,18}\d$/, "a phone number");

export interface SiteContact {
  readonly legalName: string;
  readonly address: string;
  readonly email: string;
  readonly phone: string;
  readonly hours: string;
  readonly officerName: string;
  readonly officerTitle: string;
  readonly officerEmail: string;
  readonly officerPhone: string;
}
export const siteContact: Parser<SiteContact> = object({
  legalName: line(120),
  address: line(300),
  email,
  phone,
  hours: line(120),
  officerName: line(120),
  officerTitle: line(120),
  officerEmail: email,
  officerPhone: phone,
});
export const NO_CONTACT: SiteContact = Object.freeze({
  legalName: "",
  address: "",
  email: "",
  phone: "",
  hours: "",
  officerName: "",
  officerTitle: "",
  officerEmail: "",
  officerPhone: "",
});
export const contactGaps = (contact: SiteContact) =>
  (Object.keys(NO_CONTACT) as (keyof SiteContact)[]).filter((key) => contact[key] === "");
