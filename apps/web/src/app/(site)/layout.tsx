import type { ReactNode } from "react";
import type { Viewport } from "next";
import { headers } from "next/headers";
import { readAccountSettings } from "@arthaveda/accounts";
import { siteFrame } from "@arthaveda/checkout/site";
import { SiteProvider } from "@/components/site/texts";
import { mainColour } from "@/lib/brand";
import { pageTexts } from "@/text";
import "../globals.css";

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

/** Every customer page. The admin site has a layout of its own, always in English. */
export default async function SiteLayout({ children }: { children: ReactNode }) {
  const { language, texts } = await pageTexts();
  const asked = await headers();
  const hasAccounts = readAccountSettings(process.env, asked).mode !== "off";
  // An order or a report opens also when the public pages cannot be read.
  const frame = await siteFrame({ headers: asked }, language).catch(() => null);
  const links = (["contact", "privacy", "terms", "refunds"] as const).flatMap((key) =>
    (frame?.pages ?? [])
      .filter((page) => page.key === key)
      .map(({ href }) => ({ href, text: texts.pages[key] })),
  );
  return (
    <html lang={language} className="site" data-main={mainColour(frame?.colour)}>
      <body className="bg-background type-body font-sans text-foreground antialiased">
        <SiteProvider
          language={language}
          texts={texts}
          hasAccounts={hasAccounts}
          links={links}
          isTest={frame?.isTest ?? false}
        >
          {children}
        </SiteProvider>
      </body>
    </html>
  );
}
