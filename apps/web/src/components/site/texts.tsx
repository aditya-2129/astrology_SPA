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
  /** The start page in the language of this page. */
  readonly home: "/" | "/hi";
  /** Published pages that someone may want to read here, such as the contact. */
  readonly links: readonly { readonly href: string; readonly text: string }[];
  /** The published settings are a test and not for customers. */
  readonly isTest: boolean;
}
const SiteContext = createContext<Site | null>(null);

export function SiteProvider({
  language,
  texts,
  hasAccounts,
  links = [],
  isTest = false,
  children,
}: {
  language: "en" | "hi";
  texts: Texts;
  hasAccounts: boolean;
  links?: Site["links"];
  isTest?: boolean;
  children: ReactNode;
}) {
  const home = language === "hi" ? ("/hi" as const) : ("/" as const);
  return (
    <SiteContext value={{ language, t: texts, hasAccounts, home, links, isTest }}>
      {children}
    </SiteContext>
  );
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
