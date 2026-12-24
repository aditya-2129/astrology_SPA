"use client";

/** Owner only. Adding a member is an operator command, not a button here. */
import { useState } from "react";
import { ROLE_HELP, ROLE_NAMES, SERVICE_SESSIONS_OPEN, roleNames } from "@/lib/admin-text";
import { ActionDialog, type Request } from "./action";
import { PageTitle, useConsole } from "./console";
import { Loaded, useLoad } from "./load";
import { Button, Check, Notice, Time } from "./ui";

interface Member {
  readonly id: string;
  readonly userId: string;
  readonly displayName: string;
  readonly roles: readonly string[];
  readonly confirmed: boolean;
  readonly mfa: boolean;
  readonly self: boolean;
}

interface Difference {
  readonly userId: string;
  readonly code: string;
  readonly auditedRoles: readonly string[];
  readonly liveRoles: readonly string[];
}

interface List {
  readonly members: readonly Member[];
  readonly differences: readonly Difference[];
  readonly unfinished: readonly { userId: string; occurredAt: string }[];
}

type Ask =
  | { kind: "role" | "remove" | "signout"; member: Member }
  | { kind: "accept"; id: string; name: string; roles: readonly string[] };

type Result = { recorded: boolean; serviceSessionsOpen?: true };

export function Members() {
  const { toast } = useConsole();
  const load = useLoad<List>("members");
  const [ask, setAsk] = useState<Ask | null>(null);
  const [role, setRole] = useState("");
  const [notice, setNotice] = useState<"unrecorded" | { role: string } | "gone" | null>(null);
  const [sessionsOpen, setSessionsOpen] = useState(false);

  const done = (message: string, result: Result) => {
    setAsk(null);
    toast(message);
    setNotice(result.recorded ? null : "unrecorded");
    setSessionsOpen(result.serviceSessionsOpen === true);
    void load.reload();
    // The row or its button may be gone.
    setTimeout(() => document.querySelector<HTMLElement>("h1")?.focus(), 100);
  };

  const onStale = (problem: { code: string }) => {
    if (problem.code !== "stale" || !ask || ask.kind === "accept") return false;
    const userId = ask.member.userId;
    setAsk(null);
    void load.reload().then((data) => {
      const now = data?.members.find((m) => m.userId === userId);
      setNotice(now ? { role: roleNames(now.roles) } : "gone");
    });
    return true;
  };

  const name = (list: readonly Member[], m: Member) =>
    list.filter((x) => x.displayName === m.displayName).length > 1
      ? `${m.displayName} (${m.userId.slice(-6)})`
      : m.displayName;

  return (
    <>
      <PageTitle>Members</PageTitle>
      <p>New members are added by the person who runs the technical setup, not here.</p>
      {notice === "unrecorded" ? (
        <Notice
          type="warning"
          role="alert"
          title="The change was made, but Activity could not record it"
        >
          It is listed on Overview as unfinished.
        </Notice>
      ) : notice ? (
        <Notice
          type="warning"
          role="alert"
          title="This member was changed by someone else"
          action={<Button onClick={() => location.reload()}>Reload page</Button>}
        >
          {notice === "gone" ? "They are no longer a member." : `The role is now ${notice.role}.`}{" "}
          Nothing was changed by you.
        </Notice>
      ) : null}
      {sessionsOpen ? (
        <Notice type="warning" role="alert" title={SERVICE_SESSIONS_OPEN.title}>
          {SERVICE_SESSIONS_OPEN.body}
        </Notice>
      ) : null}
      <Loaded load={load}>
        {({ members, differences, unfinished }) => {
          const owners = members.filter((m) => m.roles.includes("owner") && m.confirmed && m.mfa);
          const missing = differences.filter((d) => !members.some((m) => m.userId === d.userId));
          return (
            <>
              <ul className="divide-y divide-border">
                {members.map((m) => {
                  const label = name(members, m);
                  const lastOwner = owners.length === 1 && owners[0]!.id === m.id;
                  const difference = differences.find((d) => d.userId === m.userId);
                  const open = unfinished.find((u) => u.userId === m.userId);
                  const buttons = (
                    <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap">
                      <Button
                        aria-label={`Change role, ${label}`}
                        onClick={() => {
                          setRole("");
                          setNotice(null);
                          setAsk({ kind: "role", member: m });
                        }}
                      >
                        Change role
                      </Button>
                      <Button
                        aria-label={`Sign out everywhere, ${label}`}
                        onClick={() => setAsk({ kind: "signout", member: m })}
                      >
                        Sign out everywhere
                      </Button>
                      <Button
                        aria-label={`Remove, ${label}`}
                        onClick={() => setAsk({ kind: "remove", member: m })}
                      >
                        Remove
                      </Button>
                    </div>
                  );
                  return (
                    <li key={m.id} className="flex flex-col gap-2 py-4">
                      {difference ? (
                        <Notice
                          type="warning"
                          title="Changed outside this app"
                          action={
                            m.self || m.roles.includes("owner") ? null : (
                              <Button
                                aria-label={`Accept this change, ${label}`}
                                onClick={() =>
                                  setAsk({ kind: "accept", id: m.id, name: label, roles: m.roles })
                                }
                              >
                                Accept this change
                              </Button>
                            )
                          }
                        >
                          Last recorded:{" "}
                          {difference.auditedRoles.length
                            ? roleNames(difference.auditedRoles)
                            : "no access"}
                          . Now: {roleNames(difference.liveRoles)}. If you did not expect this,
                          remove the person or change the role.
                        </Notice>
                      ) : null}
                      {open ? (
                        <Notice type="warning" title="No recorded result">
                          A change to this member started on <Time iso={open.occurredAt} />, but its
                          result was not saved. The role shown here is the current one.
                        </Notice>
                      ) : null}
                      <p className="wrap-anywhere">
                        <strong>{label}</strong>
                        {m.self ? " (You)" : null}
                      </p>
                      <p>
                        {roleNames(m.roles)}. Authenticator app: {m.mfa ? "set up" : "not set up"}.
                      </p>
                      {m.confirmed ? null : (
                        <p>Not confirmed yet. This person can&apos;t sign in.</p>
                      )}
                      {m.self ? (
                        <p className="text-sm">
                          You can&apos;t change your own membership. Use My account to sign out
                          other devices.
                        </p>
                      ) : lastOwner ? (
                        <p className="text-sm">The only owner can&apos;t be changed or removed.</p>
                      ) : (
                        <>
                          <details className="lg:hidden">
                            <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
                              Manage {label}
                            </summary>
                            {buttons}
                          </details>
                          <div className="hidden lg:block">{buttons}</div>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
              {members.length === 1 ? <p>You are the only member.</p> : null}
              {missing.map((d) => (
                <Notice
                  key={d.userId}
                  type="warning"
                  title="Changed outside this app"
                  action={
                    <Button
                      onClick={() =>
                        setAsk({
                          kind: "accept",
                          id: d.userId,
                          name: `the member ending ${d.userId.slice(-6)}`,
                          roles: [],
                        })
                      }
                    >
                      Accept this change
                    </Button>
                  }
                >
                  A member ending {d.userId.slice(-6)} was removed. Last recorded:{" "}
                  {roleNames(d.auditedRoles)}. Now: no access.
                </Notice>
              ))}
            </>
          );
        }}
      </Loaded>

      {ask?.kind === "role" ? (
        <ActionDialog<Result>
          title={
            role
              ? `Change ${ask.member.displayName} from ${roleNames(ask.member.roles)} to ${ROLE_NAMES[role]}?`
              : `Change role of ${ask.member.displayName}`
          }
          confirm={role ? `Change to ${ROLE_NAMES[role]}` : "Choose a role"}
          needsCode
          ready={role !== ""}
          request={patch("PATCH", ask.member, { role })}
          onClose={() => setAsk(null)}
          onProblem={onStale}
          onSuccess={(r) => done(`Role changed to ${ROLE_NAMES[role]}`, r)}
        >
          <fieldset>
            <legend className="font-semibold">New role</legend>
            {Object.entries(ROLE_HELP).map(([value, help]) => (
              <Check
                key={value}
                type="radio"
                name="role"
                label={`${ROLE_NAMES[value]}: ${help}`}
                checked={role === value}
                onChange={() => setRole(value)}
              />
            ))}
          </fieldset>
          <p className="text-sm">
            The owner role is given by the person who runs the technical setup, not here.
          </p>
          {role ? (
            <p>
              This works straight away. {ask.member.displayName} has to sign in again, and work they
              have not saved may be lost.
            </p>
          ) : null}
        </ActionDialog>
      ) : null}
      {ask?.kind === "remove" ? (
        <ActionDialog<Result>
          title={`Remove ${ask.member.displayName}?`}
          confirm={`Remove ${ask.member.displayName}`}
          danger
          needsCode
          request={patch("DELETE", ask.member, {})}
          onClose={() => setAsk(null)}
          onProblem={onStale}
          onSuccess={(r) => done(`${ask.member.displayName} removed`, r)}
        >
          <p>
            {ask.member.displayName} loses all admin access straight away. Drafts and activity stay.
            To come back, they have to be added again by the person who runs the technical setup.
          </p>
        </ActionDialog>
      ) : null}
      {ask?.kind === "signout" ? (
        <ActionDialog<Result>
          title={`Sign ${ask.member.displayName} out everywhere?`}
          confirm="Sign out everywhere"
          needsCode
          request={{
            method: "POST",
            path: `members/${ask.member.id}/sign-out`,
            body: {},
            keyed: true,
          }}
          onClose={() => setAsk(null)}
          onSuccess={(r) => done(`${ask.member.displayName} signed out everywhere`, r)}
        >
          <p>
            All their devices are signed out straight away, and work they have not saved may be
            lost. They can sign in again.
          </p>
        </ActionDialog>
      ) : null}
      {ask?.kind === "accept" ? (
        <ActionDialog<Result>
          title="Accept this change?"
          confirm="Accept change"
          needsCode
          request={{
            method: "POST",
            path: `members/${ask.id}/reconcile`,
            body: { expectedRoles: ask.roles },
            keyed: true,
          }}
          onClose={() => setAsk(null)}
          onSuccess={(r) => done("Outside change accepted", r)}
        >
          <p>
            {ask.roles.length
              ? `${ask.name} keeps the role ${roleNames(ask.roles)}.`
              : `${ask.name} stays without access.`}{" "}
            Activity will show that you accepted it.
          </p>
        </ActionDialog>
      ) : null}
    </>
  );
}

function patch(method: "PATCH" | "DELETE", member: Member, extra: object): Request {
  return {
    method,
    path: `members/${member.id}`,
    body: { ...extra, expectedRoles: member.roles },
    keyed: true,
  };
}
