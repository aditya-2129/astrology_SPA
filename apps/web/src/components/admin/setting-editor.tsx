"use client";

/**
 * One setting: live value, draft, review and versions. The person's edits are kept through a
 * failed save, a conflict and an ended session.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { PencilLine } from "lucide-react";
import { formatTime, settingName, summarize } from "@/lib/admin-text";
import { ActionDialog, ProblemNotice, useAction } from "./action";
import { PageTitle, useConsole } from "./console";
import { Blocked } from "./frame";
import { Loaded, byLine, useLoad, type Language, type Revision, type Settings } from "./load";
import { SettingControls, readForm, toForm, type Errors, type Form } from "./setting-form";
import { Button, Check, Compare, Dialog, Notice, StatusLabel, Time, buttonClass } from "./ui";

const FIXED_ROWS: Record<string, string[]> = {
  "spend.policy": [
    "Paid AI: off",
    "Paid messages: off",
    "Paid sign-in codes: off",
    "Automatic upgrades: off",
    "Spending limit: ₹0",
  ],
  "privacy.policy": [
    "Birth details in AI requests: never",
    "Contact details in AI requests: never",
    "Personal data in logs: never",
    "Customer email required: no",
  ],
};

interface Edit {
  readonly revision: Revision | null;
  readonly form: Form;
  readonly isPublic: boolean;
  /** What was saved, to tell whether anything differs. */
  readonly base: string;
}

const snapshot = (form: Form, isPublic: boolean) => JSON.stringify([form, isPublic]);

export function SettingEditor({
  settingKey,
  scope,
  scopeId,
}: {
  settingKey: string;
  scope: string;
  scopeId: string;
}) {
  const load = useLoad<Settings>("settings");
  const languages = useLoad<{ languages: Language[] }>("languages");
  const needsLanguages = settingKey === "language.policy";
  return (
    <>
      <Link href="/admin/settings" className={`${buttonClass("link")} self-start`}>
        Back to settings
      </Link>
      <Loaded load={load}>
        {(data) =>
          data.settings.some((s) => s.key === settingKey) ? (
            needsLanguages && !languages.data ? (
              <Loaded load={languages}>{() => null}</Loaded>
            ) : (
              <Editor
                data={data}
                reload={load.reload}
                settingKey={settingKey}
                scope={scope}
                scopeId={scopeId}
                languages={languages.data?.languages ?? []}
              />
            )
          ) : (
            <Blocked kind="not-found" />
          )
        }
      </Loaded>
    </>
  );
}

function Editor({
  data,
  reload,
  settingKey,
  scope,
  scopeId,
  languages,
}: {
  data: Settings;
  reload: () => Promise<Settings | null>;
  settingKey: string;
  scope: string;
  scopeId: string;
  languages: readonly Language[];
}) {
  const console = useConsole();
  const { can, toast, setUnsaved } = console;
  const setting = data.settings.find((s) => s.key === settingKey)!;
  const name = settingName(settingKey);
  const inScope = (r: { scope: string; scopeId: string }) =>
    r.scope === scope && r.scopeId === scopeId;
  const versions = setting.revisions.filter(inScope).reverse();
  const source = setting.liveSources.find(inScope);
  const liveValue = source ? source.value : setting.live;

  const start = (revision: Revision | null): Edit => {
    const value = revision ? revision.value : liveValue;
    const isPublic = revision ? revision.isPublic : (source?.isPublic ?? false);
    const form = toForm(settingKey, value);
    return { revision, form, isPublic, base: snapshot(form, isPublic) };
  };
  const openVersion = (list: readonly Revision[]) =>
    list.find((r) => r.status === "draft" || r.status === "in_review") ?? null;

  const [edit, setEdit] = useState<Edit>(() => start(openVersion(versions)));
  const [errors, setErrors] = useState<Errors>({});
  const [summary, setSummary] = useState(0);
  const [conflict, setConflict] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [retiring, setRetiring] = useState<Revision | null>(null);
  const [saveFirst, setSaveFirst] = useState(false);
  const action = useAction();
  const summaryRef = useRef<HTMLDivElement>(null);
  const warningRef = useRef<HTMLDivElement>(null);

  // Made to be shown, so there is nothing to choose.
  const isAlwaysShown = /^(look\.|site\.(banner|contact)$)/.test(settingKey);
  const editable = setting.canDraft && settingKey !== "report.renderer";
  const inReview = edit.revision?.status === "in_review";
  const dirty = editable && !inReview && snapshot(edit.form, edit.isPublic) !== edit.base;

  useEffect(() => {
    setUnsaved("setting", dirty ? name : null);
    return () => setUnsaved("setting", null);
  }, [dirty, name, setUnsaved]);
  useEffect(() => {
    if (!summary) return;
    const ids = Object.keys(errors);
    if (ids.length > 1) summaryRef.current?.focus();
    else document.getElementById(ids[0] ?? "")?.focus();
    // Only when a submit fails.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary]);
  useEffect(() => {
    if (conflict) warningRef.current?.focus();
  }, [conflict]);

  const change = (patch: Partial<Edit>) => {
    setEdit((now) => ({ ...now, ...patch }));
    setSaveFirst(false);
    // Once a field has an error it is checked as the person corrects it.
    if (patch.form !== undefined && Object.keys(errors).length) {
      setErrors(readForm(settingKey, patch.form).errors);
    }
  };
  const checkOnLeave = () => {
    if (snapshot(edit.form, edit.isPublic) !== edit.base) {
      setErrors(readForm(settingKey, edit.form).errors);
    }
  };

  const adopt = (revision: Revision, message: string) => {
    setEdit(start(revision));
    setErrors({});
    setConflict(false);
    setUnsaved("setting", null);
    toast(message);
    void reload();
  };

  const onProblem = (problem: { code: string; fields?: readonly string[] | undefined }) => {
    if (problem.code === "stale") {
      void reload().then(() => setConflict(true));
      return true;
    }
    if (problem.code === "config_invalid") {
      setErrors({
        "f-value":
          "This can't be saved. Use plain text only, with no links, contact details or code.",
      });
      setSummary((n) => n + 1);
      return true;
    }
    return false;
  };

  /** Saves over `over` when it is a draft, otherwise starts a new version. */
  const save = (over: Revision | null, message = "Draft saved") => {
    const { value, errors: wrong } = readForm(settingKey, edit.form);
    setErrors(wrong);
    if (Object.keys(wrong).length) return setSummary((n) => n + 1);
    const common = {
      value,
      isPublic: isAlwaysShown || (setting.publicAllowed && edit.isPublic),
    };
    void action.run<{ revision: Revision }>({
      request:
        over?.status === "draft"
          ? {
              method: "PATCH",
              path: `settings/drafts/${over.id}`,
              body: { expectedRev: over.rev, ...common },
              keyed: true,
            }
          : {
              method: "POST",
              path: "settings/drafts",
              body: { scope, scopeId, key: settingKey, ...common },
              keyed: true,
            },
      onSuccess: ({ revision }) => adopt(revision, message),
      onProblem,
    });
  };

  const submit = () => {
    if (dirty) return setSaveFirst(true);
    const revision = edit.revision!;
    void action.run<{ revision: Revision }>({
      request: {
        method: "POST",
        path: `settings/drafts/${revision.id}/submit`,
        body: { expectedRev: revision.rev },
        keyed: true,
      },
      onSuccess: (answer) => adopt(answer.revision, "Sent for review"),
      onProblem,
    });
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (action.locked) return action.retry();
    save(edit.revision);
  };

  const label = (r: Revision) =>
    r.status === "published"
      ? setting.liveSources.some((s) => s.id === r.id)
        ? "live"
        : "published"
      : r.status;

  if (setting.locked) {
    return (
      <>
        <PageTitle>{name}</PageTitle>
        <StatusLabel status="fixed" />
        <p>These protections are built in and can&apos;t be changed here.</p>
        <ul className="divide-y divide-border">
          {(FIXED_ROWS[settingKey] ?? []).map((row) => (
            <li key={row} className="py-3">
              {row}
            </li>
          ))}
        </ul>
      </>
    );
  }

  const latest = setting.revisions.find((r) => r.id === edit.revision?.id);
  const issues = Object.entries(errors);

  return (
    <>
      <PageTitle error={issues.length > 0}>{name}</PageTitle>
      {edit.revision ? (
        <p className="flex flex-wrap items-center gap-2">
          <StatusLabel status={edit.revision.status as "draft" | "in_review"} />
          <span>
            Version {edit.revision.version}
            {edit.revision.updatedByName ? `, last saved by ${edit.revision.updatedByName}` : null}
            {edit.revision.updatedAt ? `, ${formatTime(edit.revision.updatedAt)}` : null}
          </span>
        </p>
      ) : null}
      <section aria-labelledby="live-now">
        <h2 id="live-now" className="text-sm font-semibold text-muted-foreground">
          Live now
        </h2>
        <p className="wrap-anywhere whitespace-pre-line">
          {source
            ? summarize(settingKey, liveValue)
            : `Built-in default: ${summarize(settingKey, liveValue)}`}
        </p>
      </section>

      {settingKey === "report.renderer" ? (
        <p className="flex flex-wrap items-center gap-2">
          Simulated report maker <StatusLabel status="simulated" />
        </p>
      ) : null}

      {setting.canDraft ? null : (
        <p className="text-muted-foreground">
          You can look at this page. An owner or administrator can change it.
        </p>
      )}

      {conflict && latest ? (
        <Notice
          ref={warningRef}
          role="alert"
          type="warning"
          title={
            latest.status === "draft"
              ? "Someone else changed this"
              : "This version can't be edited any more"
          }
        >
          {latest.status === "draft"
            ? "Your text has not been saved, and it is still here. Compare the two, then choose."
            : "It was sent for review or retired. Your text is still here."}
        </Notice>
      ) : null}
      {conflict && latest ? (
        <>
          <Compare
            firstTitle={`Latest saved${byLine(latest.updatedByName)}${latest.updatedAt ? ` at ${formatTime(latest.updatedAt)}` : ""}`}
            first={summarize(settingKey, latest.value)}
            secondTitle="Yours, not saved"
            second={summarize(settingKey, readForm(settingKey, edit.form).value)}
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            {latest.status === "draft" ? (
              <>
                <Button kind="main" busy={action.running} onClick={() => save(latest)}>
                  Save mine
                </Button>
                <Button onClick={() => setDiscard(true)}>Use latest</Button>
              </>
            ) : (
              <Button kind="main" busy={action.running} onClick={() => save(null)}>
                Start a new version with my text
              </Button>
            )}
          </div>
        </>
      ) : null}

      {issues.length > 1 ? (
        <div
          ref={summaryRef}
          tabIndex={-1}
          role="alert"
          className="rounded-lg border border-danger bg-danger-soft p-3"
        >
          <p className="font-semibold">{issues.length} things need fixing</p>
          <ul>
            {issues.map(([id, message]) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="inline-flex min-h-11 items-center underline"
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById(id)?.focus();
                  }}
                >
                  {message}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {editable && !inReview ? (
        <form
          method="post"
          noValidate
          onSubmit={onSubmit}
          className="flex max-w-150 flex-col gap-4"
        >
          {edit.revision && !edit.revision.mine ? (
            <Notice
              type="warning"
              title={`${edit.revision.updatedByName ?? "Someone else"} saved this draft last`}
            >
              If you save it, you become its author, and only you can send it for review.
            </Notice>
          ) : null}
          <p>
            Where it applies:{" "}
            <strong>
              {scope === "global"
                ? "Everywhere"
                : scope === "product"
                  ? "One product"
                  : "One product version"}
            </strong>
          </p>
          <SettingControls
            settingKey={settingKey}
            form={edit.form}
            onChange={(form) => change({ form })}
            onBlur={checkOnLeave}
            errors={errors}
            languages={languages}
            disabled={action.locked}
          />
          {setting.publicAllowed && !isAlwaysShown ? (
            <Check
              label="Visitors may see this value"
              hint="Without this, the value is used by the system only."
              checked={edit.isPublic}
              disabled={action.locked}
              onChange={(e) => change({ isPublic: e.target.checked })}
            />
          ) : null}
          <ProblemNotice action={action} />
          {saveFirst ? <Notice type="warning" role="alert" title="Save your draft first." /> : null}
          <div className="flex flex-wrap items-center gap-2">
            {conflict ? null : (
              <Button
                type="submit"
                kind="main"
                busy={action.running}
                // Keeps the field focused, so a message appearing under it cannot move this
                // button out from under the finger.
                onMouseDown={(e) => e.preventDefault()}
                busyText="Saving…"
              >
                Save draft
              </Button>
            )}
            {!conflict && edit.revision?.mine ? (
              <Button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => !action.running && !action.locked && submit()}
              >
                Send for review
              </Button>
            ) : null}
            {dirty ? (
              <span className="inline-flex items-center gap-1 text-sm font-semibold">
                <PencilLine size={14} aria-hidden />
                Not saved
              </span>
            ) : null}
          </div>
        </form>
      ) : settingKey === "report.renderer" ? null : (
        <>
          <section aria-labelledby="this-value">
            <h2 id="this-value" className="text-sm font-semibold text-muted-foreground">
              {edit.revision ? `Version ${edit.revision.version}` : "Value"}
            </h2>
            <p className="wrap-anywhere whitespace-pre-line">
              {summarize(settingKey, edit.revision ? edit.revision.value : liveValue)}
            </p>
          </section>
          {inReview ? (
            <>
              <p>
                This version is waiting to be published and can&apos;t be edited. To change it,
                start a new version.
              </p>
              <ProblemNotice action={action} />
              <div className="flex flex-wrap gap-2">
                {setting.canDraft ? (
                  <Button busy={action.running} onClick={() => save(null, "New version started")}>
                    Start a new version
                  </Button>
                ) : null}
                {can("config.publish") ? (
                  <Link href="/admin/releases" className={buttonClass("main")}>
                    Review and publish
                  </Link>
                ) : null}
              </div>
            </>
          ) : null}
        </>
      )}

      <section className="flex flex-col gap-2 border-t border-border pt-4">
        <h2 className="text-lg font-semibold">Versions</h2>
        {versions.length ? (
          <ul className="divide-y divide-border">
            {versions.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <p className="flex flex-wrap items-center gap-2">
                    <strong>Version {r.version}</strong>
                    <StatusLabel status={label(r)} />
                  </p>
                  <p className="text-sm">
                    {r.updatedByName}
                    {r.updatedByName && r.updatedAt ? ", " : null}
                    {r.updatedAt ? <Time iso={r.updatedAt} /> : null}
                  </p>
                </div>
                {can("config.publish") && r.status !== "retired" ? (
                  label(r) === "live" ? (
                    <p className="text-sm text-muted-foreground">
                      This version is live, so it can&apos;t be retired.
                    </p>
                  ) : (
                    <Button
                      aria-label={`Retire, version ${r.version}`}
                      onClick={() => setRetiring(r)}
                    >
                      Retire
                    </Button>
                  )
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p>No versions yet. The website uses the built-in default.</p>
        )}
      </section>

      {discard && latest ? (
        <Dialog
          title="Discard your text?"
          onClose={() => setDiscard(false)}
          buttons={
            <>
              <Button
                kind="danger"
                onClick={() => {
                  setDiscard(false);
                  setConflict(false);
                  setErrors({});
                  action.clear();
                  setEdit(start(latest));
                }}
              >
                Discard my text
              </Button>
              <Button onClick={() => setDiscard(false)}>Keep my text</Button>
            </>
          }
        >
          <p>The latest saved version replaces it.</p>
        </Dialog>
      ) : null}
      {retiring ? (
        <ActionDialog
          title={`Retire version ${retiring.version} of ${name}?`}
          confirm={`Retire version ${retiring.version}`}
          danger
          needsCode
          request={{
            method: "POST",
            path: `settings/revisions/${retiring.id}/retire`,
            body: { expectedRev: retiring.rev, expectedActivation: data.activation },
            keyed: true,
          }}
          onClose={() => setRetiring(null)}
          onSuccess={() => {
            toast(`Version ${retiring.version} retired`);
            if (edit.revision?.id === retiring.id) {
              setEdit(start(openVersion(versions.filter((r) => r.id !== retiring.id))));
            }
            setRetiring(null);
            void reload();
          }}
        >
          <p>
            It can never be published again. Older releases that contain it can&apos;t be used again
            either. This can&apos;t be undone. The website does not change.
          </p>
        </ActionDialog>
      ) : null}
    </>
  );
}
