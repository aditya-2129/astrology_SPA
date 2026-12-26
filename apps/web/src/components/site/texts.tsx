"use client";

/**
 * The words of the page for every part below it. The server chooses the language and sends only
 * that one. When the visitor changes it, the page gets new words and keeps what was typed.
 */
import { Fragment, createContext, use, type ReactNode } from "react";
import { cut } from "@/lib/fill";
import type { Texts } from "@/text/en";

interface Site {
  readonly language: "en" | "hi";
  readonly t: Texts;
  /** Whether customers can sign in here at all. */
  readonly hasAccounts: boolean;
}
const SiteContext = createContext<Site | null>(null);

export function SiteProvider({
  language,
  texts,
  hasAccounts,
  children,
}: {
  language: "en" | "hi";
  texts: Texts;
  hasAccounts: boolean;
  children: ReactNode;
}) {
  return <SiteContext value={{ language, t: texts, hasAccounts }}>{children}</SiteContext>;
}

export function useSite(): Site {
  const site = use(SiteContext);
  if (!site) throw new Error("This part belongs inside the customer pages");
  return site;
}

/** A text with elements in the place of its `{braces}`. */
export function Rich({
  text,
  values,
}: {
  text: string;
  values: Readonly<Record<string, ReactNode>>;
}) {
  return cut(text).map((part, at) => (
    <Fragment key={at}>{part.name ? (values[part.name] ?? part.text) : part.text}</Fragment>
  ));
}
