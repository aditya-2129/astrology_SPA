"use client";

/** What stands around every customer page: test strip, header, menu, content and footer. */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, Menu, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Mark } from "@/components/ui/chart";
import { Dialog } from "@/components/ui/dialog";
import { useSite } from "./texts";

/** The page can be seen before its code has loaded. A press would be lost until then. */
export function useReady(): boolean {
  const [ready, setReady] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setReady(true), []);
  return ready;
}

const headerLink =
  "inline-flex min-h-11 min-w-11 items-center justify-end font-semibold text-primary underline underline-offset-4";

function LanguageLink() {
  const { language, t } = useSite();
  const router = useRouter();
  const ready = useReady();
  const [state, setState] = useState<"" | "busy" | "failed">("");
  const other = language === "hi" ? "en" : "hi";
  async function change() {
    if (state === "busy") return;
    setState("busy");
    try {
      const response = await fetch("/api/language", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        signal: AbortSignal.timeout(10_000),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ language: other }),
      });
      if (!response.ok) throw new Error("refused");
      setState("");
      // Brings new words and keeps everything that was typed, unlike a reload.
      router.refresh();
    } catch {
      setState("failed");
    }
  }
  return (
    <>
      <button
        type="button"
        lang={other}
        disabled={!ready}
        aria-disabled={state === "busy" || undefined}
        className={`${headerLink} ${other === "hi" ? "font-hindi-word" : ""}`}
        onClick={() => void change()}
      >
        {t.frame.otherLanguage}
      </button>
      <p role="status" className={state === "failed" ? "order-last w-full text-danger" : "sr-only"}>
        {state === "failed" ? t.frame.languageFailed : ""}
      </p>
    </>
  );
}

/**
 * What the header leaves out, because a press would lose something. "links": the menu, where
 * details are typed. "all": the language too, where a recovery code is shown only once.
 */
type Closed = "links" | "all";

function Header({ closed }: { closed: Closed | undefined }) {
  const { t, hasAccounts, home } = useSite();
  const ready = useReady();
  const [open, setOpen] = useState(false);
  const links = [
    { href: home, text: t.frame.home },
    ...(hasAccounts ? [{ href: "/account", text: t.frame.account }] : []),
  ];
  const hasMenu = !closed && links.length > 1;
  const brand = (
    <>
      <Mark />
      <span lang="en" className="font-heading type-sub">
        ArthaVeda
      </span>
    </>
  );
  const brandClass = "mr-auto inline-flex min-h-11 items-center gap-2.5 text-primary";
  return (
    <header className="border-b border-border print:hidden">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 px-5 py-2">
        {closed ? (
          <p className={brandClass}>{brand}</p>
        ) : (
          <a href={home} className={brandClass}>
            {brand}
          </a>
        )}
        {hasMenu ? (
          <nav aria-label={t.frame.navigation} className="flex gap-6 max-sm:hidden">
            {links.map(({ href, text }) => (
              <a key={href} href={href} className={headerLink}>
                {text}
              </a>
            ))}
          </nav>
        ) : null}
        {closed === "all" ? null : <LanguageLink />}
        {hasMenu ? (
          <button
            type="button"
            disabled={!ready}
            aria-haspopup="dialog"
            className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-primary sm:hidden"
            onClick={() => setOpen(true)}
          >
            <Menu size={20} aria-hidden />
            {t.frame.menu}
          </button>
        ) : null}
      </div>
      {open ? (
        <Dialog side title={t.frame.menu} onClose={() => setOpen(false)}>
          <nav aria-label={t.frame.navigation}>
            <ul className="border-t border-border">
              {links.map(({ href, text }) => (
                <li key={href} className="border-b border-border">
                  <a href={href} className="flex min-h-13 items-center font-semibold text-primary">
                    {text}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <Button onClick={() => setOpen(false)}>{t.frame.closeMenu}</Button>
        </Dialog>
      ) : null}
    </header>
  );
}

const watchConnection = (changed: () => void) => {
  addEventListener("online", changed);
  addEventListener("offline", changed);
  return () => {
    removeEventListener("online", changed);
    removeEventListener("offline", changed);
  };
};
function OfflineNote() {
  const { t } = useSite();
  const online = useSyncExternalStore(
    watchConnection,
    () => navigator.onLine,
    () => true,
  );
  return (
    <div role="status" className="sticky top-0 z-10 print:hidden">
      {online ? null : (
        <p className="type-small flex items-center justify-center gap-2 bg-warning-soft px-4 py-2 font-semibold text-warning">
          <WifiOff size={16} aria-hidden className="shrink-0" />
          {t.frame.offline}
        </p>
      )}
    </div>
  );
}

export type Strip = "orders" | "signIn" | null;

export function Frame({
  strip = null,
  wide,
  closed,
  children,
}: {
  /** Says that nothing here is real. */
  strip?: Strip;
  wide?: boolean | undefined;
  closed?: Closed | undefined;
  children: ReactNode;
}) {
  const { t, links, isTest } = useSite();
  const ready = useReady();
  const note =
    strip === "orders"
      ? t.frame.simulatedOrders
      : strip === "signIn"
        ? t.frame.simulatedSignIn
        : isTest
          ? t.site.test
          : null;
  return (
    <div className="flex min-h-dvh flex-col print:block">
      <a
        href="#content"
        className="sr-only z-20 bg-primary px-5 font-semibold text-primary-foreground focus:not-sr-only focus:absolute focus:flex focus:min-h-11 focus:items-center focus:px-5"
      >
        {t.frame.skip}
      </a>
      {note ? (
        <p className="type-small flex items-center justify-center gap-2 bg-info-soft px-4 py-1.5 font-semibold text-info print:hidden">
          <FlaskConical size={16} aria-hidden className="shrink-0" />
          {note}
        </p>
      ) : null}
      <Header closed={closed} />
      <OfflineNote />
      <main
        id="content"
        tabIndex={-1}
        className={`mx-auto flex w-full grow flex-col gap-6 px-5 pt-8 pb-16 print:max-w-none print:p-0 ${wide ? "max-w-5xl" : "max-w-2xl"}`}
      >
        <fieldset role="presentation" disabled={!ready} className="contents">
          {children}
        </fieldset>
      </main>
      <footer className="border-t border-border print:hidden">
        <div className="mx-auto max-w-5xl px-5 py-6">
          {links.length > 0 ? (
            <ul className="mb-3 flex flex-wrap gap-x-6">
              {links.map(({ href, text }) => (
                <li key={href}>
                  {/* A new tab, because a half-filled form would be lost. */}
                  <a href={href} target="_blank" rel="noopener" className={headerLink}>
                    {text}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="type-small text-muted-foreground">{t.frame.footer}</p>
        </div>
      </footer>
    </div>
  );
}

/** Focus moves here when another step opens, not on the first load. */
export function StepTitle({ children, focus }: { children: string; focus?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  // Every time, because a change of language also brings the first title of the page again.
  useEffect(() => {
    document.title = `${children} | ArthaVeda`;
  });
  return (
    <h1 ref={ref} tabIndex={-1} className="type-title wrap-break-word">
      {children}
    </h1>
  );
}

/** A page that says one thing and offers at most one way on. */
export function PlainPage({
  title,
  text,
  strip,
  children,
}: {
  title: string;
  text?: string;
  strip?: Strip;
  children?: ReactNode;
}) {
  return (
    <Frame strip={strip ?? null}>
      <StepTitle>{title}</StepTitle>
      {text ? <p>{text}</p> : null}
      {children}
    </Frame>
  );
}

/** Shown while the server still works. The code of the page itself comes with its answer. */
export function LoadingPage() {
  const { t } = useSite();
  return (
    <Frame>
      <p role="status" className="type-sub font-semibold">
        {t.frame.loading}
      </p>
      <noscript>
        <p>{t.frame.loadingNeedsScript}</p>
      </noscript>
      <div aria-hidden className="flex min-h-dvh flex-col gap-4">
        {["w-2/3", "w-full", "w-full", "w-5/6"].map((width, at) => (
          <span key={at} className={`h-6 bg-surface ${width}`} />
        ))}
      </div>
    </Frame>
  );
}
