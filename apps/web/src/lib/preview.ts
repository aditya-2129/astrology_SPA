/** The version of a page that an admin asked to see. Shared by the page and what is around it. */
import { cache } from "react";
import { headers } from "next/headers";
import { previewSitePage, type SitePreview } from "@arthaveda/admin";
import type { PageLanguage } from "@arthaveda/core";

export interface PreviewParams {
  readonly language: string;
  readonly key: string;
  readonly version: string;
}
export const previewLanguage = (language: string): PageLanguage =>
  language === "hi" ? "hi" : "en";

const load = cache(async (language: PageLanguage, key: string, version: string) =>
  /^[1-9]\d{0,5}$/.test(version)
    ? previewSitePage(await headers(), { key, version: Number(version), language })
    : null,
);
/** Null: it cannot be shown, for whatever reason. The page itself has asked who is there. */
export const previewOf = ({ language, key, version }: PreviewParams): Promise<SitePreview | null> =>
  load(previewLanguage(language), key, version).catch(() => null);
