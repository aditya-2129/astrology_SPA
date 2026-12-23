import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/noto-sans/index.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "ArthaVeda",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-background font-sans text-foreground antialiased">{children}</body>
    </html>
  );
}
