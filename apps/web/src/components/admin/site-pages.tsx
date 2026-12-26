"use client";

/** The list of all pages of the website, and of the notices that people agree to. */
import Link from "next/link";
import type { SitePageEntry, SitePageList } from "@arthaveda/admin/contract";
import { pageName } from "@/lib/admin-text";
import { PageTitle } from "./console";
import { Loaded, byLine, useLoad } from "./load";
import { StatusLabel, Time, type StatusName } from "./ui";

const GROUPS: readonly { title: string; holds: (page: SitePageEntry) => boolean }[] = [
  { title: "Start page and reports", holds: (p) => p.type === "home" || p.type === "landing" },
  { title: "Help", holds: (p) => p.type === "support" },
  { title: "Rules", holds: (p) => p.type === "policy" && !p.isNotice },
  { title: "Notices that people agree to", holds: (p) => p.isNotice },
];

export const versionLabel = (version: {
  readonly status: string;
  readonly isLive: boolean;
}): StatusName =>
  version.isLive
    ? "live"
    : version.status === "in_review"
      ? "handed_in"
      : version.status === "published"
        ? "approved"
        : (version.status as "draft" | "retired");

export function SitePages() {
  const load = useLoad<SitePageList>("pages");
  return (
    <>
      <PageTitle>Pages</PageTitle>
      <p className="max-w-prose">
        Write a draft, look at it, hand it in, and the owner approves the words. Visitors see it
        only after it is published on Releases.
      </p>
      <Loaded load={load}>
        {({ pages }) =>
          GROUPS.map((group) => (
            <section key={group.title}>
              <h2 className="text-lg font-semibold">{group.title}</h2>
              <ul className="divide-y divide-border">
                {pages.filter(group.holds).map((page) => (
                  <li
                    key={page.key}
                    className="grid gap-1 py-4 lg:grid-cols-[260px_1fr_auto] lg:items-center lg:gap-4"
                  >
                    <div>
                      <Link
                        href={`/admin/pages/${page.key}`}
                        className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4"
                      >
                        {pageName(page.key)}
                      </Link>
                    </div>
                    <p className="text-sm">
                      {page.isDamaged ? (
                        "A saved version was changed from outside and can't be read."
                      ) : page.newest ? (
                        <>
                          Version {page.newest.version}
                          {byLine(page.newest.authorName)}
                          {page.newest.updatedAt ? (
                            <>
                              , <Time iso={page.newest.updatedAt} />
                            </>
                          ) : null}
                          {page.liveVersion && !page.newest.isLive
                            ? `. Visitors see version ${page.liveVersion}.`
                            : null}
                        </>
                      ) : (
                        "Not written yet"
                      )}
                    </p>
                    <div>
                      {page.newest ? <StatusLabel status={versionLabel(page.newest)} /> : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))
        }
      </Loaded>
    </>
  );
}
