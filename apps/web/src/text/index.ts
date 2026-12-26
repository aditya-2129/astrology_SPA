/** The words of the customer pages, chosen on the server. Only one language reaches the browser. */
import type { Metadata } from "next";
import { headers } from "next/headers";
import { pageLanguage, type PageLanguage } from "@arthaveda/core";
import { en, type Texts } from "./en";
import { hi } from "./hi";

export const TEXTS: Readonly<Record<PageLanguage, Texts>> = { en, hi };

export async function pageTexts() {
  const language = pageLanguage(await headers());
  return { language, texts: TEXTS[language] };
}

export async function pageTitle(page: keyof Texts["titles"]): Promise<Metadata> {
  const { texts } = await pageTexts();
  return { title: `${texts.titles[page]} | ArthaVeda` };
}
