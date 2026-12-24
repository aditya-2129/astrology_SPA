"use client";

import Link from "next/link";
import { SETTING_GROUPS, settingName, summarize } from "@/lib/admin-text";
import { PageTitle, ReadOnlyLine, useConsole } from "./console";
import { Loaded, useLoad, type Setting, type Settings } from "./load";
import { StatusLabel } from "./ui";

interface Row {
  readonly href: string;
  readonly name: string;
  readonly sub?: string;
  readonly value: string;
  readonly open: "draft" | "in_review" | undefined;
}

const short = (id: string) => (id.length > 8 ? `…${id.slice(-6)}` : id);

function rows(setting: Setting): Row[] {
  const base = `/admin/settings/${setting.key}`;
  const global = setting.liveSources.some((s) => s.scope === "global");
  const openIn = (scope: string, scopeId: string) => {
    const found = setting.revisions.filter(
      (r) =>
        r.scope === scope &&
        r.scopeId === scopeId &&
        (r.status === "draft" || r.status === "in_review"),
    );
    return found[found.length - 1]?.status as Row["open"];
  };
  const summary = summarize(setting.key, setting.live);
  const out: Row[] = [
    {
      href: base,
      name: settingName(setting.key),
      value: global || setting.locked ? summary : `Built-in default: ${summary}`,
      open: openIn("global", "*"),
    },
  ];
  const others = new Map(
    [...setting.liveSources, ...setting.revisions.filter((r) => r.status !== "retired")]
      .filter((s) => s.scope !== "global")
      .map((s) => [`${s.scope}|${s.scopeId}`, s] as const),
  );
  for (const other of others.values()) {
    const live = setting.liveSources.find(
      (s) => s.scope === other.scope && s.scopeId === other.scopeId,
    );
    out.push({
      href: `${base}?scope=${other.scope}&id=${encodeURIComponent(other.scopeId)}`,
      name: settingName(setting.key),
      sub: `${other.scope === "product" ? "One product" : "One product version"}: ${short(other.scopeId)}`,
      value: live ? summarize(setting.key, live.value) : "Nothing published",
      open: openIn(other.scope, other.scopeId),
    });
  }
  return out;
}

export function SettingsList() {
  const { can } = useConsole();
  const load = useLoad<Settings>("settings");
  return (
    <>
      <PageTitle>Settings</PageTitle>
      <p className="max-w-prose">
        Changes go through three steps: draft, review, publish. Nothing changes on the website until
        it is published.
      </p>
      {can("content.draft") ? null : <ReadOnlyLine />}
      <Loaded load={load}>
        {(data) =>
          SETTING_GROUPS.map((group) => (
            <section key={group.title}>
              <h2 className="text-lg font-semibold">{group.title}</h2>
              <ul className="divide-y divide-border">
                {group.keys
                  .flatMap((key) => data.settings.filter((s) => s.key === key))
                  .flatMap(rows)
                  .map((row) => (
                    <li
                      key={row.href}
                      className="grid gap-1 py-4 lg:grid-cols-[240px_1fr_180px] lg:items-center lg:gap-4"
                    >
                      <div>
                        <Link
                          href={row.href}
                          className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4"
                        >
                          {row.name}
                        </Link>
                        {row.sub ? <p className="text-sm">{row.sub}</p> : null}
                      </div>
                      <p className="line-clamp-2 min-w-0 wrap-anywhere">{row.value}</p>
                      <div>{row.open ? <StatusLabel status={row.open} /> : null}</div>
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
