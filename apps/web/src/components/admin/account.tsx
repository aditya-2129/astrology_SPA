"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { handOver } from "@/lib/admin-memory";
import { SERVICE_SESSIONS_OPEN, formatTime, roleNames } from "@/lib/admin-text";
import { ActionDialog } from "./action";
import { PageTitle, useConsole } from "./console";
import { signOut } from "./frame";
import { Button, Notice } from "./ui";

type Ask = "others" | "codes" | "authenticator";

const NO_PHONE =
  "No phone? Sign out, then sign in with a recovery code and come straight back here.";

export function Account() {
  const { me, toast, setRecoveryCodesMissing } = useConsole();
  const router = useRouter();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [failed, setFailed] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const section = "flex flex-col items-start gap-2 border-t border-border pt-4";
  return (
    <>
      <PageTitle>My account</PageTitle>
      <section className={section}>
        <h2 className="text-lg font-semibold">Your role</h2>
        <p className="wrap-anywhere">
          {me.displayName}, {roleNames(me.roles)}
        </p>
      </section>
      <section className={section}>
        <h2 className="text-lg font-semibold">This session</h2>
        <p>
          Ends after 30 minutes without activity, and at {formatTime(me.absoluteExpiresAt)} at the
          latest.
        </p>
        {failed ? (
          <Notice type="error" role="alert" title="We couldn't reach the server">
            You may still be signed in on this device. Try again before you leave it.
          </Notice>
        ) : null}
        {sessionsOpen ? (
          <Notice type="warning" role="alert" title={SERVICE_SESSIONS_OPEN.title}>
            {SERVICE_SESSIONS_OPEN.body}
          </Notice>
        ) : null}
        <div className="flex flex-col gap-2 self-stretch sm:flex-row">
          <Button onClick={async () => setFailed(!(await signOut()))}>Sign out</Button>
          <Button onClick={() => setAsk("others")}>Sign out other devices</Button>
        </div>
      </section>
      <section id="authenticator" className={section}>
        <h2 className="text-lg font-semibold">Authenticator app</h2>
        <p>Set up.</p>
        <Button onClick={() => setAsk("authenticator")}>Replace authenticator app</Button>
      </section>
      <section className={section}>
        <h2 className="text-lg font-semibold">Recovery codes</h2>
        <p>
          {me.recoveryCodesMissing
            ? "You have no recovery codes."
            : "Created. They can't be shown again."}
        </p>
        <Button onClick={() => setAsk("codes")}>
          {me.recoveryCodesMissing ? "Create recovery codes" : "Replace recovery codes"}
        </Button>
      </section>

      {ask === "others" ? (
        <ActionDialog<{ serviceSessionsOpen?: true }>
          title="Sign out your other devices?"
          confirm="Sign out other devices"
          needsCode={false}
          request={{ method: "POST", path: "session/others/sign-out", body: {} }}
          onClose={() => setAsk(null)}
          onSuccess={(r) => {
            setAsk(null);
            setSessionsOpen(r.serviceSessionsOpen === true);
            toast("Other devices signed out");
          }}
        >
          <p>You stay signed in here. Work you have not saved on other devices is lost.</p>
        </ActionDialog>
      ) : null}
      {ask === "codes" ? (
        <ActionDialog<{ codes: string[] }>
          title={
            me.recoveryCodesMissing ? "Create your recovery codes?" : "Replace your recovery codes?"
          }
          confirm="Create new codes"
          needsCode
          recoveryCounts
          extraCodeHint={NO_PHONE}
          request={{ method: "POST", path: "recovery-codes", body: {} }}
          onClose={() => setAsk(null)}
          onSuccess={({ codes }) => {
            handOver({ enrolment: false, codes });
            setRecoveryCodesMissing(false);
            router.push("/admin/recovery-codes");
          }}
        >
          <p>
            {me.recoveryCodesMissing
              ? "Have a place ready to save the codes."
              : "Your current codes stop working straight away. Have a place ready to save the new ones."}
          </p>
        </ActionDialog>
      ) : null}
      {ask === "authenticator" ? (
        <ActionDialog
          title="Replace your authenticator app?"
          confirm="Remove and set up again"
          danger
          needsCode
          recoveryCounts
          extraCodeHint={NO_PHONE}
          request={{ method: "POST", path: "authenticator/remove", body: {} }}
          onClose={() => setAsk(null)}
          // A full load: this session has ended, and setup starts from a new sign-in.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          onSuccess={() => location.assign("/admin/sign-in?reason=replace")}
        >
          <p>
            Your current app stops working straight away and you are signed out. The admin area
            stays closed to you until the new one is set up. Sign in again with your password to do
            that, within 60 minutes.
          </p>
        </ActionDialog>
      ) : null}
    </>
  );
}
