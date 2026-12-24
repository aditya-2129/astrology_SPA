"use client";

/** Pieces of the page frame shared by the sign-in pages and the console. */
import { useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { FlaskConical } from "lucide-react";
import { adminFetch } from "@/lib/admin-client";
import { Button, buttonClass } from "./ui";

export function SimulatedStrip() {
  return (
    <p className="flex items-center justify-center gap-2 bg-info-soft px-4 py-1.5 text-sm font-semibold text-info">
      <FlaskConical size={14} aria-hidden className="shrink-0" />
      Simulated sign-in. Made-up accounts only.
    </p>
  );
}

export function SkipLink() {
  return (
    <a
      href="#content"
      className="sr-only focus:not-sr-only focus:block focus:p-3 focus:font-semibold"
    >
      Skip to content
    </a>
  );
}

/** Focus goes to the title after moving to another page, not on the first load. */
let moved = false;

export function PageTitle({ children, error }: { children: string; error?: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (moved) ref.current?.focus();
    moved = true;
  }, []);
  useEffect(() => {
    document.title = `${error ? "Error: " : ""}${children} | ArthaVeda admin`;
  }, [children, error]);
  return (
    <h1 ref={ref} tabIndex={-1} className="text-2xl font-semibold wrap-anywhere md:text-[28px]">
      {children}
    </h1>
  );
}

export async function signOut(): Promise<boolean> {
  const answer = await adminFetch("DELETE", "session", {});
  if (!answer.ok && answer.code !== "session_required") return false;
  // A full load, so nothing from the console stays in memory or in history.
  location.replace("/admin/sign-in?reason=signed-out");
  return true;
}

export type BlockedKind = "denied" | "unavailable" | "no-role" | "not-configured" | "not-found";

export function Blocked({ kind, role }: { kind: BlockedKind; role?: string }) {
  const overview = (
    <Link href="/admin" className={buttonClass("main")}>
      Go to overview
    </Link>
  );
  const states = {
    denied: [
      "You don't have access to this page",
      `Your role is ${role ?? "not allowed here"}. If you need this page, ask the owner of this website.`,
      overview,
    ],
    "no-role": [
      "Your account has no role yet",
      "Ask the owner of this website to give you one.",
      <Button key="out" kind="main" onClick={() => void signOut()}>
        Sign out
      </Button>,
    ],
    "not-configured": [
      "Admin is not available",
      "The admin area is not set up on this server. The public website is not affected.",
      null,
    ],
    unavailable: [
      "We can't check your access right now",
      "To keep things safe, nothing is shown until we can. Your saved work is not affected.",
      <Button key="retry" kind="main" onClick={() => location.reload()}>
        Try again
      </Button>,
    ],
    "not-found": [
      "This page doesn't exist",
      "It may have been removed, or the address is wrong.",
      overview,
    ],
  } as const satisfies Record<BlockedKind, readonly [string, string, ReactNode]>;
  const [title, body, action] = states[kind];
  return (
    <div className="flex max-w-prose flex-col items-start gap-4">
      <PageTitle>{title}</PageTitle>
      <p>{body}</p>
      {action}
    </div>
  );
}

/** Sign-in pages: header without a menu, one narrow column. */
export function AuthFrame({ simulated, children }: { simulated: boolean; children: ReactNode }) {
  return (
    <>
      <SkipLink />
      {simulated ? <SimulatedStrip /> : null}
      <header className="flex h-14 items-center border-b border-border px-4 md:px-8">
        <p className="font-semibold">ArthaVeda admin</p>
      </header>
      <main id="content" className="mx-auto flex w-full max-w-110 flex-col gap-4 px-4 py-8">
        {children}
      </main>
    </>
  );
}
