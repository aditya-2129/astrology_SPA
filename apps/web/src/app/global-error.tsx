"use client";

/** The last resort, when even the frame of a page fails. The language is not known here. */
import { Mark } from "@/components/ui/chart";
import { buttonClass } from "@/components/ui/button-class";
import { LAST_RESORT } from "@/text/last-resort";
import "./globals.css";

export default function GlobalError() {
  return (
    <html lang="en" className="site">
      <body className="bg-background type-body font-sans text-foreground antialiased">
        <title>ArthaVeda</title>
        <main className="mx-auto flex max-w-2xl flex-col gap-8 px-5 py-10">
          <p className="flex items-center gap-2.5 text-primary">
            <Mark />
            <span className="font-heading type-sub">ArthaVeda</span>
          </p>
          {LAST_RESORT.map(({ language, title, text, again }) => (
            <section key={language} lang={language} className="flex flex-col items-start gap-3">
              <h1 className="type-section">{title}</h1>
              <p>{text}</p>
              <a href="" className={buttonClass()}>
                {again}
              </a>
            </section>
          ))}
        </main>
      </body>
    </html>
  );
}
