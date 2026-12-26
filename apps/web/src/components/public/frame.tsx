/**
 * What stands around every public page: strips, header, menu and footer. It needs no script. The
 * language comes from the address, so the other language is an ordinary link.
 */
import type { ReactNode } from "react";
import { FlaskConical } from "lucide-react";
import type { PageLanguage, SiteFrameView } from "@arthaveda/core";
import { Mark } from "@/components/ui/chart";
import type { Texts } from "@/text/en";

export const textLink =
  "inline-flex min-h-11 min-w-11 items-center font-semibold text-primary underline underline-offset-4 wrap-anywhere";
export const wide = "mx-auto w-full max-w-5xl px-5";

interface Link {
  readonly href: string;
  readonly text: string;
}
const Strip = ({ children }: { children: string }) => (
  <p className="type-small flex items-center justify-center gap-2 bg-info-soft px-4 py-1.5 font-semibold text-info">
    <FlaskConical size={16} aria-hidden className="shrink-0" />
    {children}
  </p>
);

export function PublicFrame({
  texts: t,
  language,
  frame,
  otherHref,
  hasAccounts,
  strip,
  children,
}: {
  texts: Texts;
  language: PageLanguage;
  /** Null: the published website cannot be read, and only the frame itself is left. */
  frame: SiteFrameView | null;
  /** The same page in the other language. */
  otherHref: string;
  hasAccounts: boolean;
  /** In the place of the test strip, for a page that is not published. */
  strip?: string | undefined;
  children: ReactNode;
}) {
  const other = language === "hi" ? "en" : "hi";
  const home = language === "hi" ? "/hi" : "/";
  const link = (key: SiteFrameView["pages"][number]["key"]): Link[] =>
    (frame?.pages ?? [])
      .filter((page) => page.key === key)
      .map(({ href }) => ({ href, text: t.pages[key] }));
  const account = hasAccounts ? [{ href: `/go/${language}/account`, text: t.frame.account }] : [];
  const topics = (frame?.topics ?? []).map(({ name, href }) => ({ href, text: name }));
  const menu = [...link("reports"), ...link("questions"), ...link("contact"), ...account];
  const reports = frame?.reports ?? [];
  const groups: readonly (readonly [string, readonly Link[]])[] = [
    [
      t.site.reports,
      [
        ...reports.map(({ name, href }) => ({ href, text: name })),
        ...(reports.length === 1
          ? [{ href: reports[0]!.sampleHref, text: t.site.readSample }]
          : []),
        ...topics,
      ],
    ],
    [
      t.site.help,
      [
        ...link("questions"),
        ...link("delivery"),
        ...link("how-reports-are-made"),
        ...link("contact"),
      ],
    ],
    [t.site.rules, [...link("privacy"), ...link("consent"), ...link("terms"), ...link("refunds")]],
  ];
  const note = strip ?? (frame?.isTest ? t.site.test : null);
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#content"
        className="sr-only z-20 bg-primary px-5 font-semibold text-primary-foreground focus:not-sr-only focus:absolute focus:flex focus:min-h-11 focus:items-center focus:px-5"
      >
        {t.frame.skip}
      </a>
      {note || frame?.banner ? (
        <aside>
          {note ? <Strip>{note}</Strip> : null}
          {frame?.banner ? (
            <p className="border-b border-border bg-surface px-5 py-2 text-center wrap-anywhere">
              {frame.banner}
            </p>
          ) : null}
        </aside>
      ) : null}
      <header className="relative border-b border-border print:hidden">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 px-5 py-2">
          <a href={home} className="mr-auto inline-flex min-h-11 items-center gap-2.5 text-primary">
            <Mark />
            <span lang="en" className="font-heading type-sub">
              ArthaVeda
            </span>
          </a>
          {menu.length > 0 ? (
            <nav aria-label={t.frame.navigation} className="flex gap-6 max-sm:hidden">
              {menu.map(({ href, text }) => (
                <a key={href} href={href} className={textLink}>
                  {text}
                </a>
              ))}
            </nav>
          ) : null}
          <a
            href={otherHref}
            lang={other}
            hrefLang={other}
            className={`${textLink} justify-end ${other === "hi" ? "font-hindi-word" : ""}`}
          >
            {t.frame.otherLanguage}
          </a>
          {menu.length > 0 ? (
            <details className="sm:hidden">
              <summary className="inline-flex min-h-11 min-w-11 cursor-pointer items-center font-semibold text-primary">
                {t.frame.menu}
              </summary>
              <nav
                aria-label={t.frame.navigation}
                className="absolute inset-x-0 top-full z-10 border-y border-border bg-background px-5"
              >
                <ul>
                  {menu.map(({ href, text }) => (
                    <li key={href} className="border-b border-border last:border-b-0">
                      <a
                        href={href}
                        className="flex min-h-13 items-center font-semibold text-primary"
                      >
                        {text}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            </details>
          ) : null}
        </div>
      </header>
      <main id="content" tabIndex={-1} className="grow">
        {children}
      </main>
      <footer className="border-t border-border print:hidden">
        <div className={`${wide} flex flex-col gap-6 py-8`}>
          {frame ? (
            <div className="grid gap-6 sm:grid-cols-3">
              {groups
                .filter(([, links]) => links.length > 0)
                .map(([title, links]) => (
                  <nav key={title} aria-label={title}>
                    <h2 className="type-sub">{title}</h2>
                    <ul>
                      {links.map(({ href, text }) => (
                        <li key={href}>
                          <a href={href} className={textLink}>
                            {text}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </nav>
                ))}
            </div>
          ) : null}
          <p className="type-small text-muted-foreground">{t.frame.footer}</p>
        </div>
      </footer>
    </div>
  );
}
