import type { ReactNode } from "react";
import type { Viewport } from "next";
import { headers } from "next/headers";
import { readAccountSettings } from "@arthaveda/accounts";
import { SiteProvider } from "@/components/site/texts";
import { pageTexts } from "@/text";
import "../globals.css";

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

/** Every customer page. The admin site has a layout of its own, always in English. */
export default async function SiteLayout({ children }: { children: ReactNode }) {
  const { language, texts } = await pageTexts();
  const hasAccounts = readAccountSettings(process.env, await headers()).mode !== "off";
  return (
    <html lang={language} className="site">
      <body className="bg-background type-body font-sans text-foreground antialiased">
        <SiteProvider language={language} texts={texts} hasAccounts={hasAccounts}>
          {children}
        </SiteProvider>
      </body>
    </html>
  );
}
