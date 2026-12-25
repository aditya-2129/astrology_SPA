"use client";

/** Turning something off works straight away. Turning it on needs a new code. */
import { useState } from "react";
import { Lock } from "lucide-react";
import { FLAGS } from "@/lib/admin-text";
import { ActionDialog } from "./action";
import { PageTitle, ReadOnlyLine, useConsole } from "./console";
import { Loaded, useLoad, type Settings } from "./load";
import { Notice, Switch } from "./ui";

interface Flag {
  readonly flagKey: string;
  readonly scope: string;
  readonly scopeId: string;
  readonly isEnabled: boolean;
  readonly rev: number;
  readonly locked: boolean;
  /** Can be turned off here, never on. */
  readonly fixedOff: boolean;
  readonly inActiveRelease: boolean | null;
}

const only = (flag: Flag) => (flag.scope === "global" ? "" : `Only for ${flag.scopeId}`);

export function Flags() {
  const { can, toast } = useConsole();
  const writable = can("controls.write");
  const load = useLoad<{ flags: Flag[] }>("flags");
  const settings = useLoad<Settings>("settings");
  const [asking, setAsking] = useState<Flag | null>(null);
  const [changed, setChanged] = useState<Flag | null>(null);
  const release = settings.data?.releaseNumber;

  return (
    <>
      <PageTitle>Feature controls</PageTitle>
      <p className="max-w-prose">
        Turning something off works straight away. Turning something on reaches customers with the
        next published release that has it on.
      </p>
      {writable ? null : <ReadOnlyLine />}
      {changed ? (
        <Notice type="warning" role="alert" title="Someone else changed this">
          {FLAGS[changed.flagKey]?.name} is now {changed.isEnabled ? "on" : "off"}. Nothing was
          changed by you.
        </Notice>
      ) : null}
      <Loaded load={load}>
        {({ flags }) => {
          const rows = Object.keys(FLAGS).flatMap((key) =>
            flags.filter((f) => f.flagKey === key).sort((a) => (a.scope === "global" ? -1 : 1)),
          );
          if (!rows.length) {
            return (
              <div>
                <p className="font-semibold">Nothing is set up here yet</p>
                <p>The person who runs the technical setup needs to add the starting data.</p>
              </div>
            );
          }
          return (
            <ul className="divide-y divide-border">
              {rows.map((flag) => {
                const { name, description } = FLAGS[flag.flagKey]!;
                const full = only(flag) ? `${name}, ${only(flag)}` : name;
                const differs =
                  flag.inActiveRelease !== null && flag.inActiveRelease !== flag.isEnabled;
                return (
                  <li
                    key={`${flag.flagKey}|${flag.scopeId}`}
                    className="flex flex-col gap-2 py-4 md:flex-row md:items-center md:justify-between md:gap-6"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold">{name}</p>
                      {only(flag) ? <p className="text-sm">{only(flag)}</p> : null}
                      <p>{description}</p>
                      {differs && release !== null && release !== undefined ? (
                        <p className="text-sm font-semibold text-warning">
                          {flag.isEnabled ? "On" : "Off"} here, but{" "}
                          {flag.inActiveRelease ? "on" : "off"} in release {release}.
                          {flag.isEnabled ? " Customers see it after the next publish." : null}
                        </p>
                      ) : null}
                    </div>
                    {flag.locked ? (
                      <div className="flex max-w-100 flex-col items-start gap-2">
                        <p className="inline-flex items-center gap-1 font-semibold">
                          <Lock size={18} aria-hidden /> Off
                        </p>
                        <Notice type="warning" title="Locked until the technical check is finished">
                          A technical check turned this off and did not finish restoring it. The
                          person who runs the technical setup needs to run the command{" "}
                          <code>restore-config</code>. It can&apos;t be turned on here.
                        </Notice>
                      </div>
                    ) : flag.fixedOff && !flag.isEnabled ? (
                      <p className="inline-flex shrink-0 items-center gap-1 font-semibold">
                        <Lock size={18} aria-hidden /> Off, fixed
                      </p>
                    ) : writable ? (
                      <Switch
                        label={full}
                        checked={flag.isEnabled}
                        onToggle={() => {
                          setChanged(null);
                          setAsking(flag);
                        }}
                      />
                    ) : (
                      <p className="font-semibold">{flag.isEnabled ? "On" : "Off"}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          );
        }}
      </Loaded>
      {asking ? (
        <ActionDialog
          title={`Turn ${asking.isEnabled ? "off" : "on"} ${FLAGS[asking.flagKey]!.name}?`}
          confirm={asking.isEnabled ? "Turn off" : "Turn on"}
          danger={asking.isEnabled}
          needsCode={!asking.isEnabled}
          request={{
            method: "PUT",
            path: "flags",
            body: {
              expectedRev: asking.rev,
              flagKey: asking.flagKey,
              scope: asking.scope,
              scopeId: asking.scopeId,
              isEnabled: !asking.isEnabled,
            },
            keyed: true,
          }}
          onClose={() => setAsking(null)}
          onProblem={(problem) => {
            if (problem.code !== "stale") return false;
            const target = asking;
            setAsking(null);
            void load.reload().then((data) => {
              const now = data?.flags.find(
                (f) => f.flagKey === target.flagKey && f.scopeId === target.scopeId,
              );
              setChanged(now ?? target);
            });
            return true;
          }}
          onSuccess={() => {
            toast(`${FLAGS[asking.flagKey]!.name} is ${asking.isEnabled ? "off" : "on"}`);
            setAsking(null);
            void load.reload();
          }}
        >
          <p>
            {asking.isEnabled
              ? asking.flagKey === "ordering.enabled"
                ? "Customers can't place new orders from now on. Existing orders are not changed. Turning it on again needs a new code."
                : asking.fixedOff
                  ? "This works straight away. It can't be turned on here again."
                  : "This works straight away. Turning it on again needs a new code."
              : asking.inActiveRelease
                ? "Customers see it straight away."
                : "Customers see it after the next published release that has it on."}
          </p>
        </ActionDialog>
      ) : null}
    </>
  );
}
