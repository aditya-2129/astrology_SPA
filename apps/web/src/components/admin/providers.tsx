"use client";

/** Every provider is simulated. Only the name of a key is ever shown. */
import { useState } from "react";
import { PROVIDERS, providerName } from "@/lib/admin-text";
import { ActionDialog } from "./action";
import { PageTitle, ReadOnlyLine, useConsole } from "./console";
import { Loaded, useLoad } from "./load";
import { Button, Field, Notice, StatusLabel, Switch } from "./ui";

interface Provider {
  readonly providerKey: string;
  readonly kind: string;
  readonly adapterKey: string;
  readonly mode: string;
  readonly config: Record<string, unknown>;
  readonly currency: string;
  readonly rev: number;
  readonly secretName: string | null;
}

const body = (p: Provider, mode: string, config: Record<string, unknown>) => ({
  expectedRev: p.rev,
  providerKey: p.providerKey,
  kind: p.kind,
  adapterKey: p.adapterKey,
  mode,
  config,
  currency: p.currency,
});

export function Providers() {
  const { can, toast } = useConsole();
  const writable = can("controls.write");
  const load = useLoad<{ providers: Provider[] }>("providers");
  const [switching, setSwitching] = useState<Provider | null>(null);
  const [editing, setEditing] = useState<Provider | null>(null);
  const [changed, setChanged] = useState<string | null>(null);

  const stale = (provider: Provider) => {
    void load.reload().then((data) => {
      const now = data?.providers.find((p) => p.providerKey === provider.providerKey);
      if (now) {
        setChanged(
          `${providerName(now.providerKey)} now has simulation ${now.mode === "mock" ? "on" : "off"}.`,
        );
      }
    });
  };

  return (
    <>
      <PageTitle>Providers</PageTitle>
      <Notice title="Every provider here is simulated">
        Nothing on this page contacts a real service or spends money.
      </Notice>
      {writable ? null : <ReadOnlyLine />}
      {changed ? (
        <Notice type="warning" role="alert" title="Someone else changed this">
          {changed} Nothing was changed by you.
        </Notice>
      ) : null}
      <Loaded load={load}>
        {({ providers }) =>
          providers.length ? (
            <ul className="divide-y divide-border">
              {providers.map((p) => {
                const name = providerName(p.providerKey);
                const on = p.mode === "mock";
                return (
                  <li key={p.providerKey} className="flex flex-col items-start gap-2 py-4">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      {name}
                      <StatusLabel status="simulated" />
                      {on ? null : <StatusLabel status="disabled" />}
                    </p>
                    <p>{PROVIDERS[p.providerKey]?.kind}</p>
                    {p.secretName ? (
                      <p className="text-sm wrap-anywhere">
                        Key name <code>{p.secretName}</code>. The value is never shown here.
                      </p>
                    ) : null}
                    {writable ? (
                      <div className="flex flex-wrap items-center gap-4">
                        <Switch
                          label={`Simulation, ${name}`}
                          checked={on}
                          onText="Simulation on"
                          offText="Simulation off"
                          onToggle={() => {
                            setChanged(null);
                            setSwitching(p);
                          }}
                        />
                        <Button
                          aria-label={`Edit limits, ${name}`}
                          onClick={() => {
                            setChanged(null);
                            setEditing(p);
                          }}
                        >
                          Edit limits
                        </Button>
                      </div>
                    ) : (
                      <p className="font-semibold">Simulation {on ? "on" : "off"}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div>
              <p className="font-semibold">Nothing is set up here yet</p>
              <p>The person who runs the technical setup needs to add the starting data.</p>
            </div>
          )
        }
      </Loaded>
      {switching ? (
        <ActionDialog
          title={`Turn ${switching.mode === "mock" ? "off" : "on"} simulation for ${providerName(switching.providerKey)}?`}
          confirm={switching.mode === "mock" ? "Turn off" : "Turn on"}
          danger={switching.mode === "mock"}
          needsCode={switching.mode !== "mock"}
          request={{
            method: "PUT",
            path: "providers",
            body: body(
              switching,
              switching.mode === "mock" ? "disabled" : "mock",
              switching.config,
            ),
            keyed: true,
          }}
          onClose={() => setSwitching(null)}
          onProblem={(problem) => {
            if (problem.code !== "stale") return false;
            setSwitching(null);
            stale(switching);
            return true;
          }}
          onSuccess={() => {
            toast(
              `${providerName(switching.providerKey)} is ${switching.mode === "mock" ? "off" : "on"}`,
            );
            setSwitching(null);
            void load.reload();
          }}
        >
          <p>
            {switching.mode === "mock"
              ? "This works straight away. Turning it on again needs a new code."
              : "Customers get it with the next published release."}
          </p>
        </ActionDialog>
      ) : null}
      {editing ? (
        <LimitsDialog
          provider={editing}
          onClose={() => setEditing(null)}
          onStale={() => {
            setEditing(null);
            stale(editing);
          }}
          onDone={() => {
            toast(`${providerName(editing.providerKey)} limits saved`);
            setEditing(null);
            void load.reload();
          }}
        />
      ) : null}
    </>
  );
}

function LimitsDialog({
  provider,
  onClose,
  onStale,
  onDone,
}: {
  provider: Provider;
  onClose: () => void;
  onStale: () => void;
  onDone: () => void;
}) {
  const [wait, setWait] = useState(String(provider.config.timeoutMs ?? ""));
  const [repeat, setRepeat] = useState(String(provider.config.maxRetries ?? ""));
  const [model, setModel] = useState(String(provider.config.modelLabel ?? ""));
  const whole = (v: string, min: number, max: number) =>
    /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max;
  const waitError = whole(wait, 100, 60_000)
    ? undefined
    : "Enter a whole number from 100 to 60,000.";
  const repeatError = whole(repeat, 0, 5) ? undefined : "Enter a whole number from 0 to 5.";
  return (
    <ActionDialog
      title={`Edit limits for ${providerName(provider.providerKey)}`}
      confirm="Save limits"
      needsCode={false}
      ready={!waitError && !repeatError}
      request={{
        method: "PUT",
        path: "providers",
        body: body(provider, provider.mode, {
          ...provider.config,
          timeoutMs: Number(wait),
          maxRetries: Number(repeat),
          ...(model.trim() ? { modelLabel: model.trim() } : {}),
        }),
        keyed: true,
      }}
      onClose={onClose}
      onProblem={(problem) => {
        if (problem.code !== "stale") return false;
        onStale();
        return true;
      }}
      onSuccess={onDone}
    >
      <Field
        label="Longest wait, in milliseconds"
        inputMode="numeric"
        value={wait}
        error={waitError}
        onChange={(e) => setWait(e.target.value)}
      />
      <Field
        label="Repeat attempts"
        inputMode="numeric"
        value={repeat}
        error={repeatError}
        onChange={(e) => setRepeat(e.target.value)}
      />
      {provider.kind === "ai" ? (
        <Field label="Model name" value={model} onChange={(e) => setModel(e.target.value)} />
      ) : null}
      <p className="flex flex-wrap items-center gap-2">
        Spending limit: ₹0 <StatusLabel status="fixed" />
      </p>
      <p className="text-sm text-muted-foreground">
        Customers get new limits with the next published release.
      </p>
    </ActionDialog>
  );
}
