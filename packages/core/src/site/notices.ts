/**
 * The names under which consents are saved. They are older than this phase and never change:
 * `order-notice.v1` is English, `order-notice.hi.v1` is Hindi.
 */
import type { PageLanguage } from "../page-language.ts";
import { NOTICE_KEYS, type NoticeKey } from "./addresses.ts";
import type { NoticeDefinition } from "./pages.ts";

/** One notice as a page shows it. */
export interface ShownNotice {
  readonly version: string;
  readonly language: PageLanguage;
  /** Empty: the text is final. */
  readonly draft: string;
  readonly title: string;
  readonly sections: readonly { readonly heading: string; readonly text: string }[];
  readonly agreement: string;
}

export const noticeName = (key: NoticeKey, language: PageLanguage, version: number) =>
  `${key}${language === "en" ? "" : `.${language}`}.v${version}`;

/** Null for anything that this program never gave out. */
export function noticeOf(
  name: string,
): { readonly key: NoticeKey; readonly language: PageLanguage; readonly version: number } | null {
  const [, key, hindi, digits] = /^([a-z-]+?)(\.hi)?\.v([1-9]\d{0,5})$/.exec(name) ?? [];
  const known = NOTICE_KEYS.find((candidate) => candidate === key);
  return known ? { key: known, language: hindi ? "hi" : "en", version: Number(digits) } : null;
}

export const shownNotice = (
  key: NoticeKey,
  language: PageLanguage,
  version: number,
  { draft, title, sections, agreement }: NoticeDefinition,
): ShownNotice => ({
  version: noticeName(key, language, version),
  language,
  draft: draft ?? "",
  title,
  sections,
  agreement,
});
