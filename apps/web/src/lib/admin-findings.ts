/** What the check before publishing found, in words. */
import type { OwnerPart, SiteFinding } from "@arthaveda/admin/contract";
import { CONTACT_NAMES, pageName } from "./admin-text";
import { LANG_NAMES, placeName } from "./site-form";

const TEXTS: Record<SiteFinding["problem"], string> = {
  page_damaged: "This page was changed from outside or can't be read",
  language_missing: "One language is missing",
  languages_differ: "English and Hindi don't have the same parts",
  link_broken: "A link leads to something that is not on the website",
  claim: "A text says something the website may not say",
  gap: "Something in [brackets] or a note about a draft is still there",
  not_approved: "The owner has not approved these words",
  page_retired: "This version was retired",
  product_missing: "There is no product for this page",
  product_unsupported: "This kind of product can't be sold yet",
  definition_missing: "The form, calculation, report or PDF is missing",
  definition_waiting: "The form, calculation, report or PDF is still in review",
  report_language: "The report doesn't exist in this language",
  needs_differ: "The page and the order form don't agree about the birth time",
  sample_missing: "There is no sample of this report",
  sample_old: "The sample was made from older report texts",
  picture_foreign: "This picture shows another report",
  product_without_page: "This product has no page, so visitors can't find it",
  price_missing: "No price has been decided",
  contact_missing: "Contact details are missing",
  page_missing: "This page is not on the website",
  notice_missing: "This notice is not published",
  notice_removed: "A notice can't be taken off the website",
};
/** These name a product by its address. The others name a page. */
const ABOUT_PRODUCTS: readonly SiteFinding["problem"][] = [
  "product_unsupported",
  "definition_missing",
  "definition_waiting",
  "price_missing",
  "product_without_page",
];

function placeOf({ problem, where, language, path, detail }: SiteFinding): string {
  if (where === "site.banner") return `Line at the top (${LANG_NAMES[language!]})`;
  if (path?.startsWith("category.")) return `Category ${where} (${LANG_NAMES[language!]})`;
  if (path?.startsWith("contact.")) return CONTACT_NAMES[path.slice(8)] ?? "Contact details";
  if (problem === "contact_missing") return CONTACT_NAMES[path ?? ""] ?? "Contact details";
  const name =
    ABOUT_PRODUCTS.includes(problem) ||
    (problem === "report_language" && !where.includes("report-"))
      ? `Product ${where}`
      : pageName(where);
  const more = [
    ...(language ? [LANG_NAMES[language]] : []),
    ...(path ? [placeName(path)] : []),
    ...(problem === "link_broken" && detail ? [detail] : []),
    ...(problem === "report_language" && detail ? [detail] : []),
  ];
  return more.length ? `${name} (${more.join(", ")})` : name;
}

/** One entry for each kind of problem, with every place where it was found. */
export function findingGroups(findings: readonly SiteFinding[]) {
  const groups = new Map<string, Set<string>>();
  for (const finding of findings) {
    const text = TEXTS[finding.problem] ?? "Something else is wrong";
    const places = groups.get(text) ?? new Set<string>();
    groups.set(text, places.add(placeOf(finding)));
  }
  return [...groups].map(([text, places]) => ({ text, places: [...places] }));
}

export const OWNER_PART_NAMES: Record<OwnerPart, string> = {
  policies: "the rules",
  notices: "the notices",
  contact: "the contact details",
  prices: "prices",
  categories: "the name of a category",
  no_pages: "a website without pages",
};
