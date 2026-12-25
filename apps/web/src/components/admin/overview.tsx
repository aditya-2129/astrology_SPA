"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { FLAGS, flagName, plural, roleNames } from "@/lib/admin-text";
import { PageTitle, useConsole } from "./console";
import { Loaded, byLine, useLoad } from "./load";
import { Button, Compare, Notice, Time, buttonClass } from "./ui";

interface Overview {
  readonly recoveryCodesMissing: boolean;
  readonly recoveryCodesOld: boolean | null;
  readonly configuration?: {
    readonly releaseNumber: number | null;
    readonly publishedAt: string | null;
    readonly publishedByName: string | null;
    readonly inReview: number;
    readonly drafts: number;
    readonly orderingRecoveryHold: boolean;
    readonly flags: readonly { flagKey: string; scope: string; isEnabled: boolean }[];
    readonly languages: readonly { code: string; englishName: string; status: string }[];
    readonly providers: readonly { providerKey: string; mode: string }[];
  } | null;
  readonly members?: {
    readonly count: number;
    readonly withoutMfa: number;
    readonly differences: number;
    readonly unfinished: number;
  } | null;
}

const LATER: Record<string, string> = {
  support: "Looking up orders and sending reports again will appear here in a later version.",
  reviewer: "Reports to review will appear here in a later version.",
  analyst: "Figures will appear here in a later version.",
};

function Section({ title, href, children }: { title: string; href?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col items-start gap-3 border-t border-border pt-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
      {href ? (
        <Link href={href} className={buttonClass("link")}>
          Open {title.toLowerCase()}
        </Link>
      ) : null}
    </section>
  );
}

const NotLoaded = ({ retry }: { retry: () => void }) => (
  <Notice
    type="error"
    title="This part could not be loaded."
    action={<Button onClick={retry}>Try again</Button>}
  />
);

export function OverviewScreen() {
  const { me, can } = useConsole();
  const load = useLoad<Overview>("overview");
  const open = (href: string, label: string) => (
    <Link href={href} className={buttonClass()}>
      {label}
    </Link>
  );
  return (
    <>
      <PageTitle>Overview</PageTitle>
      <Loaded load={load}>
        {(data) => {
          const config = data.configuration;
          const members = data.members;
          const retry = () => void load.reload();
          const global = config?.flags.filter((f) => f.scope === "global") ?? [];
          const byState = (status: string) =>
            config?.languages.filter((l) => l.status === status) ?? [];
          const names = (status: string) =>
            byState(status)
              .map((l) => l.englishName)
              .join(", ") || "none";
          const later = me.roles.filter((r) => r in LATER);
          return (
            <>
              {members?.unfinished ? (
                <Notice
                  type="warning"
                  title={`${plural(members.unfinished, "member change has", "member changes have")} no recorded result`}
                  action={open("/admin/members", "Open members")}
                >
                  Check Members to see what really happened.
                </Notice>
              ) : null}
              {members?.differences ? (
                <Notice
                  type="warning"
                  title="Members were changed outside this app"
                  action={open("/admin/members", "Open members")}
                >
                  {plural(members.differences, "difference needs", "differences need")} your
                  attention.
                </Notice>
              ) : null}
              {config?.orderingRecoveryHold ? (
                <Notice
                  type="warning"
                  title="Taking orders is locked off"
                  action={open("/admin/flags", "Open feature controls")}
                >
                  A technical check did not finish restoring it.
                </Notice>
              ) : null}
              {data.recoveryCodesMissing ? (
                <Notice
                  type="warning"
                  title="You have no recovery codes"
                  action={open("/admin/account#authenticator", "Create recovery codes")}
                >
                  If you lose your phone, you could be locked out.
                </Notice>
              ) : null}
              {data.recoveryCodesOld ? (
                <Notice
                  type="warning"
                  title="Replace your recovery codes"
                  action={open("/admin/account#authenticator", "Replace recovery codes")}
                >
                  You set up a new authenticator app, but the codes from before may still work.
                </Notice>
              ) : null}

              {can("config.read") ? (
                <>
                  <Section title="Settings on the website" href="/admin/settings">
                    {config ? (
                      <div className="w-full">
                        <Compare
                          secondTitle="Waiting"
                          first={
                            config.releaseNumber === null || !config.publishedAt ? (
                              "Nothing is published yet. New orders are refused until the first release is published."
                            ) : (
                              <>
                                <span className="block font-semibold">
                                  Release {config.releaseNumber}
                                </span>
                                Published <Time iso={config.publishedAt} />
                                {byLine(config.publishedByName)}
                              </>
                            )
                          }
                          second={
                            config.inReview || config.drafts ? (
                              <>
                                {config.inReview ? (
                                  <span className="block">
                                    {plural(config.inReview, "change")} in review
                                  </span>
                                ) : null}
                                {config.drafts ? (
                                  <span className="block">
                                    {plural(config.drafts, "draft is", "drafts are")} still being
                                    written
                                  </span>
                                ) : null}
                                <Link href="/admin/releases" className={buttonClass("link")}>
                                  Review changes
                                </Link>
                              </>
                            ) : (
                              "No changes are waiting."
                            )
                          }
                        />
                      </div>
                    ) : (
                      <NotLoaded retry={retry} />
                    )}
                  </Section>
                  <Section title="Feature controls" href="/admin/flags">
                    {config ? (
                      global.length ? (
                        <ul>
                          {Object.keys(FLAGS)
                            .filter((key) => global.some((f) => f.flagKey === key))
                            .map((key) => (
                              <li key={key}>
                                {flagName(key)}:{" "}
                                <strong>
                                  {global.find((f) => f.flagKey === key)!.isEnabled ? "On" : "Off"}
                                </strong>
                              </li>
                            ))}
                        </ul>
                      ) : (
                        <p>Nothing is set up here yet.</p>
                      )
                    ) : (
                      <NotLoaded retry={retry} />
                    )}
                  </Section>
                  <Section title="Languages" href="/admin/languages">
                    {config ? (
                      <p>
                        On: {names("enabled")}. In review: {names("in_review")}. Disabled:{" "}
                        {byState("disabled").length}.
                      </p>
                    ) : (
                      <NotLoaded retry={retry} />
                    )}
                  </Section>
                  <Section title="Providers" href="/admin/providers">
                    {config ? (
                      <p>
                        {config.providers.filter((p) => p.mode === "mock").length} simulated,{" "}
                        {config.providers.filter((p) => p.mode !== "mock").length} disabled. No real
                        service is connected.
                      </p>
                    ) : (
                      <NotLoaded retry={retry} />
                    )}
                  </Section>
                </>
              ) : null}
              {can("members.read") ? (
                <Section title="Members" href="/admin/members">
                  {members ? (
                    <p>
                      {plural(members.count, "member")}, {members.withoutMfa} without an
                      authenticator app.
                    </p>
                  ) : (
                    <NotLoaded retry={retry} />
                  )}
                </Section>
              ) : null}

              {!can("config.read") ? (
                later.length ? (
                  later.map((role) => (
                    <Notice key={role} title="Your tools are not ready yet">
                      {LATER[role]}
                    </Notice>
                  ))
                ) : (
                  <p>Your role is {roleNames(me.roles)}.</p>
                )
              ) : null}

              <p className="text-sm text-muted-foreground">
                Orders, customers and sales are not shown because this admin does not handle them
                yet.
              </p>
            </>
          );
        }}
      </Loaded>
    </>
  );
}
