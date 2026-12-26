/** Like a public page, with a strip that says what it is. It stands under /admin, never outside. */
import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { PublicFrame } from "@/components/public/frame";
import { mainColour } from "@/lib/brand";
import { previewLanguage, previewOf, type PreviewParams } from "@/lib/preview";
import { TEXTS } from "@/text";
import "../../../../../../globals.css";

export const viewport: Viewport = { width: "device-width", initialScale: 1 };
export const metadata: Metadata = {
  title: "Preview | ArthaVeda admin",
  robots: { index: false, follow: false },
};

export default async function PreviewLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<PreviewParams>;
}) {
  const asked = await params;
  const language = previewLanguage(asked.language);
  const preview = await previewOf(asked);
  const other = language === "hi" ? "en" : "hi";
  return (
    <html lang={language} className="site" data-main={mainColour(preview?.frame.colour)}>
      <body className="bg-background type-body font-sans text-foreground antialiased">
        <PublicFrame
          texts={TEXTS[language]}
          language={language}
          frame={preview?.frame ?? null}
          otherHref={`/admin/preview/${other}/${encodeURIComponent(asked.key)}/${encodeURIComponent(asked.version)}`}
          hasAccounts={false}
          strip={TEXTS[language].site.preview}
        >
          {children}
        </PublicFrame>
      </body>
    </html>
  );
}
