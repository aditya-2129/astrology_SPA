"use client";

import { useState } from "react";
import { LANGUAGE_STATES } from "@/lib/admin-text";
import { adminFetch } from "@/lib/admin-client";
import { ActionDialog } from "./action";
import { PageTitle, ReadOnlyLine, useConsole } from "./console";
import { Loaded, useLoad, type Language, type Settings } from "./load";
import { Button, Check, FieldError, Notice, StatusLabel, inputClass } from "./ui";

const LEVEL: Record<string, number> = { disabled: 0, in_review: 1, enabled: 2 };

export function Languages() {
  const { can, toast } = useConsole();
  const writable = can("controls.write");
  const load = useLoad<{ languages: Language[] }>("languages");
  const settings = useLoad<Settings>("settings");
  const [editing, setEditing] = useState<Language | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const offeredLive = (code: string) =>
    (
      settings.data?.settings.find((s) => s.key === "language.policy")?.live as
        { offered?: string[] } | undefined
    )?.offered?.includes(code) ?? false;

  return (
    <>
      <PageTitle>Languages</PageTitle>
      {writable ? null : <ReadOnlyLine />}
      {note ? <Notice title={note} role="status" /> : null}
      <Loaded load={load}>
        {({ languages }) =>
          languages.length ? (
            <ul className="divide-y divide-border">
              {languages.map((l) => (
                <li
                  key={l.code}
                  className="grid gap-2 py-4 lg:grid-cols-[1fr_160px_200px_140px] lg:items-center lg:gap-4"
                >
                  <p className="min-w-0 wrap-anywhere">
                    <span lang={l.code} dir={l.direction} className="block font-semibold">
                      {l.nativeName}
                    </span>
                    {l.englishName}
                  </p>
                  <div>
                    <StatusLabel status={l.status as "enabled" | "in_review" | "disabled"} />
                  </div>
                  <p>
                    Fallback:{" "}
                    {languages.find((x) => x.code === l.fallbackCode)?.englishName ?? "Nothing"}
                  </p>
                  {writable ? (
                    <Button
                      aria-label={`Change, ${l.englishName}`}
                      onClick={() => {
                        setNote(null);
                        setEditing(l);
                      }}
                    >
                      Change
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <div>
              <p className="font-semibold">Nothing is set up here yet</p>
              <p>The person who runs the technical setup needs to add the starting data.</p>
            </div>
          )
        }
      </Loaded>
      {editing && load.data ? (
        <LanguageDialog
          language={editing}
          all={load.data.languages}
          offeredLive={offeredLive(editing.code)}
          onClose={() => setEditing(null)}
          onStale={async () => {
            const answer = await adminFetch<{ languages: Language[] }>("GET", "languages");
            const now = answer.ok
              ? answer.data.languages.find((l) => l.code === editing.code)
              : undefined;
            await load.reload();
            return now;
          }}
          onDone={(next) => {
            toast(`${editing.englishName} saved`);
            setNote(
              next === "enabled" && editing.status !== "enabled"
                ? `Customers can choose ${editing.englishName} after two more steps: add it to Languages offered, then publish.`
                : null,
            );
            setEditing(null);
            void load.reload();
          }}
        />
      ) : null}
    </>
  );
}

function LanguageDialog({
  language,
  all,
  offeredLive,
  onClose,
  onStale,
  onDone,
}: {
  language: Language;
  all: readonly Language[];
  offeredLive: boolean;
  onClose: () => void;
  onStale: () => Promise<Language | undefined>;
  onDone: (status: string) => void;
}) {
  const [status, setStatus] = useState(language.status);
  const [fallback, setFallback] = useState(language.fallbackCode ?? "");
  const [rev, setRev] = useState(language.rev);
  const [current, setCurrent] = useState<Language | null>(null);
  const other = all.find((l) => l.code === fallback);
  const loop = other?.fallbackCode === language.code;
  const raising = (LEVEL[status] ?? 0) > (LEVEL[language.status] ?? 0);
  const { fallbackCode: _old, inActiveRelease: _live, rev: _rev, ...record } = language;
  void _old;
  void _live;
  void _rev;
  return (
    <ActionDialog
      key={rev}
      title={`Change ${language.englishName}`}
      confirm="Save"
      needsCode={raising}
      ready={!loop}
      request={{
        method: "PUT",
        path: "languages",
        body: {
          ...record,
          status,
          ...(fallback ? { fallbackCode: fallback } : {}),
          expectedRev: rev,
        },
        keyed: true,
      }}
      onClose={onClose}
      onProblem={(problem) => {
        if (problem.code !== "stale") return false;
        void onStale().then((now) => {
          if (!now) return onClose();
          setCurrent(now);
          setRev(now.rev);
        });
        return true;
      }}
      onSuccess={() => onDone(status)}
    >
      {current ? (
        <Notice type="warning" role="alert" title="Someone else changed this">
          It is now {LANGUAGE_STATES[current.status]?.toLowerCase()}, with fallback{" "}
          {all.find((l) => l.code === current.fallbackCode)?.englishName ?? "Nothing"}. Nothing was
          changed by you. Your choices are still here.
        </Notice>
      ) : null}
      <fieldset>
        <legend className="font-semibold">State</legend>
        {[
          ["disabled", "Disabled"],
          ["in_review", "In review: not shown to customers"],
          ["enabled", "On"],
        ].map(([value, label]) => (
          <Check
            key={value}
            type="radio"
            name="status"
            label={label}
            checked={status === value}
            onChange={() => setStatus(value!)}
          />
        ))}
      </fieldset>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">If text is missing, use</span>
        <select
          className={inputClass(loop)}
          value={fallback}
          onChange={(e) => setFallback(e.target.value)}
        >
          <option value="">Nothing</option>
          {all
            .filter((l) => l.code !== language.code)
            .map((l) => (
              <option key={l.code} value={l.code}>
                {l.englishName}
              </option>
            ))}
        </select>
      </label>
      {loop ? (
        <FieldError id="loop">
          {language.englishName} and {other!.englishName} would point at each other. Choose another
          language.
        </FieldError>
      ) : null}
      {status !== "enabled" && language.status === "enabled" && offeredLive ? (
        <Notice type="warning" title="The live website offers this language">
          Customers can&apos;t choose {language.englishName} from now on. Remove it from Languages
          offered before the next publish, or that publish will be refused.
        </Notice>
      ) : null}
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center">Technical details</summary>
        <p className="text-sm">
          Script {language.script}, direction {language.direction}, font {language.fontKey}, order{" "}
          {language.sortOrder}
        </p>
      </details>
    </ActionDialog>
  );
}
