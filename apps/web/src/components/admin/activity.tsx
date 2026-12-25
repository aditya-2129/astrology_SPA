"use client";

/** Newest first, 50 per page. Filters live in the address, as IDs only. */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleX } from "lucide-react";
import {
  activityDetails,
  activityPerson,
  activityText,
  type ActivityRecord,
} from "@/lib/admin-text";
import { ProblemNotice, useAction } from "./action";
import { PageTitle } from "./console";
import { Loaded, useLoad } from "./load";
import { Button, Time, inputClass } from "./ui";

interface Page {
  readonly records: readonly ActivityRecord[];
  readonly nextCursor: string | null;
}

const GROUPS = [
  ["", "All"],
  ["signin", "Sign-in"],
  ["mfa", "Authenticator"],
  ["access", "Access"],
  ["members", "Members"],
  ["configuration", "Settings and controls"],
  ["content", "Rules and texts"],
  ["orders", "Orders and deletion"],
  ["accounts", "Customer accounts"],
  ["reports", "Saved reports"],
];

export function Activity({ group, actor }: { group: string; actor: string }) {
  const router = useRouter();
  const query = new URLSearchParams({
    ...(group ? { group } : {}),
    ...(actor ? { actor } : {}),
  }).toString();
  const filtered = Boolean(group || actor);
  const members = useLoad<{ members: { userId: string; displayName: string }[] }>("members");

  const apply = (nextGroup: string, nextActor: string) => {
    const next = new URLSearchParams({
      ...(nextGroup ? { group: nextGroup } : {}),
      ...(nextActor ? { actor: nextActor } : {}),
    }).toString();
    router.push(next ? `/admin/activity?${next}` : "/admin/activity");
  };

  const filters = (
    <div className="grid gap-3 md:grid-cols-2">
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Type</span>
        <select
          className={inputClass()}
          value={group}
          onChange={(e) => apply(e.target.value, actor)}
        >
          {GROUPS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Person</span>
        <select
          className={inputClass()}
          value={actor}
          onChange={(e) => apply(group, e.target.value)}
        >
          <option value="">Everyone</option>
          {members.data?.members.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.displayName}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  return (
    <>
      <PageTitle>Activity</PageTitle>
      <details className="md:hidden" open={filtered || undefined}>
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
          Filter
        </summary>
        {filters}
      </details>
      <div className="hidden md:block">{filters}</div>
      {filtered ? (
        <Button className="self-start" onClick={() => apply("", "")}>
          Clear filters
        </Button>
      ) : null}
      <Records key={query} query={query} filtered={filtered} />
      <p className="text-sm text-muted-foreground">
        Activity can&apos;t be edited or deleted here.
      </p>
    </>
  );
}

function Records({ query, filtered }: { query: string; filtered: boolean }) {
  const load = useLoad<Page>(query ? `audit?${query}` : "audit");
  const [older, setOlder] = useState<ActivityRecord[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const [added, setAdded] = useState<{ count: number; first: string } | null>(null);
  const more = useAction();
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (added) list.current?.querySelector<HTMLElement>(`[data-id="${added.first}"]`)?.focus();
  }, [added]);

  return (
    <Loaded load={load}>
      {(page) => {
        const records = [...page.records, ...older];
        const next = cursor === undefined ? page.nextCursor : cursor;
        if (!records.length) {
          return <p>{filtered ? "Nothing matches these filters." : "No activity yet."}</p>;
        }
        return (
          <>
            <ul ref={list} className="divide-y divide-border">
              {records.map((record) => {
                const details = activityDetails(record);
                return (
                  <li
                    key={record.id}
                    data-id={record.id}
                    tabIndex={-1}
                    className="flex flex-col gap-1 py-4"
                  >
                    <p className="font-semibold">{activityText(record)}</p>
                    <p className="text-sm">
                      {activityPerson(record)}, <Time iso={record.occurredAt} />
                    </p>
                    {record.outcome !== "success" ? (
                      <p className="inline-flex items-center gap-1 text-sm font-semibold text-danger">
                        <CircleX size={14} aria-hidden />
                        {record.outcome === "denied" ? "Refused" : "Failed"}
                      </p>
                    ) : null}
                    {details.length ? (
                      <details>
                        <summary className="flex min-h-11 cursor-pointer items-center text-sm text-primary">
                          Details
                        </summary>
                        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 text-sm">
                          {details.map(([label, value]) => (
                            <div key={label} className="contents">
                              <dt className="text-muted-foreground">{label}</dt>
                              <dd className="min-w-0 wrap-anywhere">{value}</dd>
                            </div>
                          ))}
                        </dl>
                      </details>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <p role="status" className="sr-only">
              {added ? `${added.count} more shown` : ""}
            </p>
            <ProblemNotice action={more} />
            {next ? (
              <Button
                className="self-start"
                busy={more.running}
                onClick={() =>
                  void more.run<Page>({
                    request: {
                      method: "GET",
                      path: `audit?${query}${query ? "&" : ""}cursor=${next}`,
                    },
                    onSuccess: (answer) => {
                      setOlder((now) => [...now, ...answer.records]);
                      setCursor(answer.nextCursor);
                      if (answer.records[0]) {
                        setAdded({ count: answer.records.length, first: answer.records[0].id });
                      }
                    },
                  })
                }
              >
                Show older
              </Button>
            ) : null}
          </>
        );
      }}
    </Loaded>
  );
}
