/**
 * The frame of the public pages. The language comes from the address and never from a cookie, so
 * an address shows the same words to everybody. Order, account and sign-in have another frame.
 */
import type { ReactNode } from "react";
import type { Viewport } from "next";
import { headers } from "next/headers";
import { readAccountSettings } from "@arthaveda/accounts";
import { siteFrame } from "@arthaveda/checkout/site";
import { addressOf, targetAt } from "@arthaveda/core";
import { PublicFrame } from "@/components/public/frame";
import { mainColour } from "@/lib/brand";
import { TEXTS } from "@/text";
import "../../globals.css";

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function PublicLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ path?: string[] }>;
}) {
  const { language, target } = targetAt((await params).path ?? []);
  const asked = await headers();
  // The page itself reports the failure. The frame then has no menu, and still a way home.
  const frame = await siteFrame({ headers: asked }, language).catch(() => null);
  const hasAccounts = readAccountSettings(process.env, asked).mode !== "off";
  const other = language === "hi" ? "en" : "hi";
  return (
    <html lang={language} className="site" data-main={mainColour(frame?.colour)}>
      <body className="bg-background type-body font-sans text-foreground antialiased">
        <PublicFrame
          texts={TEXTS[language]}
          language={language}
          frame={frame}
          otherHref={addressOf(target ?? "page:home", other)}
          hasAccounts={hasAccounts}
        >
          {children}
        </PublicFrame>
      </body>
    </html>
  );
}
