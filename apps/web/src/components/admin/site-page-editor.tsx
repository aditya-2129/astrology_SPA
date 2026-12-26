"use client";

/** One page of the website: writing a draft in both languages, handing it in, approving it. */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SitePageDetail, SitePageList } from "@arthaveda/admin/contract";
import type { Problem } from "@/lib/admin-client";
import { pageName, plural } from "@/lib/admin-text";
import {
  LANGS,
  LANG_NAMES,
  SECTION_NAMES,
  addEntry,
  changedTexts,
  choicesOf,
  choiceName,
  emptyPage,
  emptySection,
  linkOptions,
  mistakesIn,
  moveEntry,
  placeName,
  removeEntry,
  textsOf,
  wordsOfPage,
  wordsToSend,
  type LinkOption,
  type SiteForms,
  type Words,
} from "@/lib/site-form";
import { ActionDialog, ProblemNotice, useAction } from "./action";
import { PageTitle, useConsole } from "./console";
import { Loaded, useLoad } from "./load";
import { EntryButtons, FieldGroup, type Editing } from "./site-fields";
import { versionLabel } from "./site-pages";
import { Button, Check, Notice, StatusLabel, Time, buttonClass, inputClass } from "./ui";

/** Words that were typed and not saved, kept while the browser moves between the screens. */
const left = new Map<string, Words>();

type Shown = NonNullable<SitePageDetail["shown"]>;
type Section = { readonly type: string; readonly role?: string; readonly heading?: string };

export function SitePageEditor({
  pageKey,
  version,
  forms,
}: {
  pageKey: string;
  version: string | null;
  forms: SiteForms;
}) {
  const load = useLoad<SitePageDetail>(`pages/${pageKey}${version ? `?version=${version}` : ""}`);
  const all = useLoad<SitePageList>("pages");
  const both = load.data && all.data ? { detail: load.data, list: all.data } : null;
  return (
    <>
      <Link href="/admin/pages" className={`${buttonClass("link")} self-start`}>
        Back to pages
      </Link>
      <PageTitle>{pageName(pageKey)}</PageTitle>
      <Loaded
        load={{
          data: both,
          problem: load.problem ?? all.problem,
          reload: () => Promise.all([load.reload(), all.reload()]),
        }}
      >
        {({ detail, list }) => (
          <Page
            key={`${detail.shown?.version ?? 0}|${detail.shown?.status ?? ""}`}
            detail={detail}
            list={list}
            forms={forms}
            reload={load.reload}
          />
        )}
      </Loaded>
    </>
  );
}

function Page({
  detail,
  list,
  forms,
  reload,
}: {
  detail: SitePageDetail;
  list: SitePageList;
  forms: SiteForms;
  reload: () => Promise<SitePageDetail | null>;
}) {
  const { shown, may } = detail;
  /** Words of a version that is not saved yet. */
  const [fresh, setFresh] = useState<Words | null>(null);
  const entry = list.pages.find((page) => page.key === detail.key);
  const links = linkOptions(list.pages, list.topics, pageName);
  const live = detail.versions.find((v) => v.isLive);
  const isDraft = shown?.status === "draft" && may.write;

  return (
    <>
      {live ? null : <p>Visitors don&apos;t see this page yet.</p>}
      {may.write ? null : (
        <p className="text-muted-foreground">You can read this page. Someone else writes it.</p>
      )}
      {fresh || isDraft ? (
        <Editor
          pageKey={detail.key}
          forms={forms}
          links={links}
          start={fresh ?? wordsOfPage(shown!.words)}
          saved={fresh ? null : shown}
          reload={reload}
          onCancel={fresh ? () => setFresh(null) : null}
        />
      ) : shown ? (
        <Finished
          detail={detail}
          shown={shown}
          forms={forms}
          liveVersion={live?.version ?? null}
          onCopy={() => setFresh(wordsOfPage(shown.words))}
          reload={reload}
        />
      ) : may.write ? (
        <Start
          pageKey={detail.key}
          list={list}
          onStart={(words) =>
            setFresh(words ?? emptyPage(forms, detail.type, entry?.isNotice ?? false))
          }
        />
      ) : null}
      <Versions detail={detail} reload={reload} />
    </>
  );
}

/** The first version: empty, or with the words of another page about a report. */
function Start({
  pageKey,
  list,
  onStart,
}: {
  pageKey: string;
  list: SitePageList;
  onStart: (words: Words | null) => void;
}) {
  const action = useAction();
  const others = pageKey.startsWith("report-")
    ? list.pages.filter((p) => p.type === "landing" && p.key !== pageKey && p.newest)
    : [];
  return (
    <div className="flex flex-col items-start gap-3">
      <p>This page has not been written yet.</p>
      <ProblemNotice action={action} />
      <div className="flex flex-wrap gap-2">
        <Button kind="main" onClick={() => onStart(null)}>
          Start with empty fields
        </Button>
        {others.map((other) => (
          <Button
            key={other.key}
            busy={action.running}
            onClick={() =>
              void action.run<SitePageDetail>({
                request: { method: "GET", path: `pages/${other.key}` },
                onSuccess: ({ shown }) => shown && onStart(wordsOfPage(shown.words)),
              })
            }
          >
            Start with the words of {pageName(other.key).replace("Report page: ", "")}
          </Button>
        ))}
      </div>
    </div>
  );
}

const PreviewLinks = ({ pageKey, version }: { pageKey: string; version: number }) => (
  <p className="flex flex-wrap gap-2">
    {LANGS.map((language) => (
      <a
        key={language}
        href={`/admin/preview/${language}/${pageKey}/${version}`}
        target="_blank"
        rel="noreferrer"
        className={buttonClass()}
      >
        Preview in {LANG_NAMES[language]} (new tab)
      </a>
    ))}
  </p>
);

function Editor({
  pageKey,
  forms,
  links,
  start,
  saved: first,
  reload,
  onCancel,
}: {
  pageKey: string;
  forms: SiteForms;
  links: readonly LinkOption[];
  start: Words;
  saved: Shown | null;
  reload: () => Promise<unknown>;
  onCancel: (() => void) | null;
}) {
  const { toast, setUnsaved } = useConsole();
  const router = useRouter();
  const action = useAction();
  const { me } = useConsole();
  const [saved, setSaved] = useState(first ? { version: first.version, rev: first.rev } : null);
  const place = `${me.userId}|${pageKey}|${saved?.version ?? "new"}|${saved?.rev ?? 0}`;
  const [isBack, setBack] = useState(() => left.has(place));
  const [words, setWords] = useState(() => left.get(place) ?? start);
  const [base, setBase] = useState(() => (first ? JSON.stringify(start) : ""));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(0);
  const [isStale, setStale] = useState(false);
  const [saveFirst, setSaveFirst] = useState(false);
  const [cancels, setCancels] = useState(false);
  const [adding, setAdding] = useState("text");
  const summary = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(words) !== base;
  const name = pageName(pageKey);
  const issues = Object.entries(errors);

  useEffect(() => {
    setUnsaved("page", dirty ? name : null);
    return () => setUnsaved("page", null);
  }, [dirty, name, setUnsaved]);
  useEffect(() => {
    if (dirty && base) left.set(place, words);
    else left.delete(place);
  }, [base, dirty, place, words]);
  useEffect(() => {
    if (failed) summary.current?.focus();
  }, [failed]);

  const show = (id: string) => {
    const field = document.getElementById(id);
    // A field can be inside a part that is folded.
    field?.closest("details")?.setAttribute("open", "");
    field?.focus();
  };
  const change = (next: Words) => {
    setWords(next);
    setSaveFirst(false);
    if (issues.length) setErrors(mistakesIn(forms, next));
  };
  const fail = (wrong: Record<string, string>) => {
    setErrors(wrong);
    setFailed((n) => n + 1);
  };
  const onProblem = (text: string) => (problem: Problem) => {
    if (problem.code === "stale") {
      setStale(true);
      return true;
    }
    const place = problem.fields?.[0];
    if (problem.code !== "config_invalid" || !place) return false;
    fail({ [`f-${place}`]: text });
    return true;
  };

  const save = (asNew = false) => {
    const wrong = mistakesIn(forms, words);
    if (Object.keys(wrong).length) return fail(wrong);
    setErrors({});
    const over = asNew ? null : saved;
    const sent = wordsToSend(forms, words);
    void action.run<{ version: number; rev?: number }>({
      request: over
        ? {
            method: "PATCH",
            path: `pages/${pageKey}`,
            body: { version: over.version, expectedRev: over.rev, words: sent },
            keyed: true,
          }
        : { method: "POST", path: "pages", body: { key: pageKey, words: sent }, keyed: true },
      onSuccess: (answer) => {
        setWords(sent);
        setBase(JSON.stringify(sent));
        setBack(false);
        setStale(false);
        setUnsaved("page", null);
        if (over) {
          toast("Draft saved");
          setSaved({ version: over.version, rev: answer.rev! });
          return;
        }
        toast(`Version ${answer.version} started`);
        router.push(`/admin/pages/${pageKey}?version=${answer.version}`);
        void reload();
      },
      onProblem: onProblem(
        "This can't be saved. Leave out internet addresses, email, phone numbers, prices and signs like < >.",
      ),
    });
  };
  const handIn = () => {
    if (dirty || !saved) return setSaveFirst(true);
    void action.run({
      request: {
        method: "POST",
        path: `pages/${pageKey}/submit`,
        body: { version: saved.version, expectedRev: saved.rev },
        keyed: true,
      },
      onSuccess: () => {
        toast("Handed in");
        void reload();
      },
      onProblem: onProblem(
        "This says something the website may not say, such as a promise, praise or a false hurry.",
      ),
    });
  };

  const editing: Editing = { words, change, errors, links };
  const isNotice = words.en.kind === "notice";
  const sections = (isNotice ? [] : words.en.sections) as readonly Section[];
  return (
    <form
      method="post"
      noValidate
      className="flex min-w-0 flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (action.locked) action.retry();
        else save();
      }}
    >
      {isBack && dirty ? (
        <Notice
          title="Your words are still here"
          action={<Button onClick={() => setWords(start)}>Go back to the saved words</Button>}
        >
          You left this page without saving. These are the words you had typed.
        </Notice>
      ) : null}
      <p>
        Write <strong>[in square brackets]</strong> what is still missing. A version with such a gap
        can be tested, and never published for real customers.
      </p>
      {issues.length ? (
        <div
          ref={summary}
          tabIndex={-1}
          role="alert"
          className="rounded-lg border border-danger bg-danger-soft p-3"
        >
          <p className="font-semibold">
            {plural(issues.length, "text needs", "texts need")} fixing
          </p>
          <ul>
            {issues.slice(0, 12).map(([id, message]) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="inline-flex min-h-11 items-center underline"
                  onClick={(e) => {
                    e.preventDefault();
                    show(id);
                  }}
                >
                  {LANG_NAMES[id.slice(2, 4) as "en" | "hi"] ?? "Page"}, {placeName(id.slice(5))}:{" "}
                  {message}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <fieldset disabled={action.locked} className="flex min-w-0 flex-col gap-5">
        <legend className="sr-only">Texts of the page</legend>
        <FieldGroup editing={editing} path={[]} fields={isNotice ? forms.notice : forms.page} />
        {words.en.report ? (
          <details className="rounded-lg border border-border px-3">
            <summary className="flex min-h-12 cursor-pointer items-center font-semibold">
              Name, picture and facts of the report
            </summary>
            <div className="flex flex-col gap-4 pb-4">
              <FieldGroup editing={editing} path={["report"]} fields={forms.report} />
            </div>
          </details>
        ) : null}
        {isNotice ? null : (
          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">Parts of the page</h2>
            {sections.map((section, at) => (
              <details key={at} className="rounded-lg border border-border px-3">
                <summary className="flex min-h-12 cursor-pointer items-center gap-2 py-2">
                  <span className="min-w-0 wrap-anywhere">
                    <strong>
                      {at + 1}. {section.heading || "No heading yet"}
                    </strong>
                    <span className="block text-sm text-muted-foreground">
                      {SECTION_NAMES[section.type] ?? section.type}
                      {section.role ? `. ${choiceName(section.role)}` : null}
                    </span>
                  </span>
                </summary>
                <div className="flex flex-col gap-4 pb-4">
                  <FieldGroup
                    editing={editing}
                    path={["sections", at]}
                    fields={forms.sections[section.type]!}
                  />
                  <EntryButtons
                    name={`part ${at + 1}`}
                    at={at}
                    count={sections.length}
                    least={1}
                    onMove={(to) => change(moveEntry(words, ["sections"], at, to))}
                    onRemove={() => change(removeEntry(words, ["sections"], at))}
                  />
                </div>
              </details>
            ))}
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1">
                <span className="font-semibold">New part</span>
                <select
                  className={inputClass()}
                  value={adding}
                  onChange={(e) => setAdding(e.target.value)}
                >
                  {Object.keys(forms.sections).map((type) => (
                    <option key={type} value={type}>
                      {SECTION_NAMES[type] ?? type}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                onClick={() => change(addEntry(words, ["sections"], emptySection(forms, adding)))}
              >
                Add part
              </Button>
            </div>
          </section>
        )}
      </fieldset>
      {isStale ? (
        <Notice
          type="warning"
          role="alert"
          title="Someone else changed this version"
          action={
            <div className="flex flex-wrap gap-2">
              <Button kind="main" busy={action.running} onClick={() => save(true)}>
                Save mine as a new version
              </Button>
            </div>
          }
        >
          Your texts have not been saved, and they are still here.
        </Notice>
      ) : null}
      <ProblemNotice action={action} />
      {saveFirst ? <Notice type="warning" role="alert" title="Save your draft first." /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          kind="main"
          busy={action.running}
          busyText="Saving…"
          onMouseDown={(e) => e.preventDefault()}
        >
          Save draft
        </Button>
        {saved ? <Button onClick={handIn}>Hand in for approval</Button> : null}
        {onCancel && !cancels ? <Button onClick={() => setCancels(true)}>Cancel</Button> : null}
        {onCancel && cancels ? (
          <>
            <Button kind="danger" onClick={onCancel}>
              Yes, throw it away
            </Button>
            <Button autoFocus onClick={() => setCancels(false)}>
              Keep writing
            </Button>
          </>
        ) : null}
        {dirty ? <span className="text-sm font-semibold">Not saved</span> : null}
      </div>
      {saved ? (
        <>
          <PreviewLinks pageKey={pageKey} version={saved.version} />
          {dirty ? (
            <p className="text-sm">
              The preview shows what you saved last, not what you typed since.
            </p>
          ) : null}
        </>
      ) : null}
    </form>
  );
}

/** A version whose words can't change any more. */
function Finished({
  detail,
  shown,
  forms,
  liveVersion,
  onCopy,
  reload,
}: {
  detail: SitePageDetail;
  shown: Shown;
  forms: SiteForms;
  liveVersion: number | null;
  onCopy: () => void;
  reload: () => Promise<unknown>;
}) {
  const { can, toast } = useConsole();
  const [approving, setApproving] = useState(false);
  const [hasRead, setRead] = useState(false);
  const words = wordsOfPage(shown.words);
  const approve = shown.status === "in_review" && detail.may.approve;
  return (
    <>
      <PreviewLinks pageKey={detail.key} version={shown.version} />
      {shown.status === "in_review" ? (
        <p>
          The words of this version are fixed.{" "}
          {approve ? "Read them, then approve them." : "The owner reads and approves them."}
        </p>
      ) : null}
      {shown.status === "published" && shown.version !== liveVersion ? (
        <p>The owner approved these words. They are waiting to be published.</p>
      ) : null}
      {liveVersion !== null && liveVersion !== shown.version ? (
        <Differences
          pageKey={detail.key}
          liveVersion={liveVersion}
          version={shown.version}
          words={words}
          forms={forms}
        />
      ) : null}
      <section aria-labelledby="all-words" className="flex flex-col gap-2">
        <h2 id="all-words" className="text-lg font-semibold">
          All words of version {shown.version}
        </h2>
        <ul className="divide-y divide-border">
          {textsOf(forms, words)
            .filter((leaf) => leaf.en)
            .map((leaf) => (
              <li key={leaf.path.join(".")} className="grid gap-1 py-2 md:grid-cols-2 md:gap-4">
                <p lang="en" className="min-w-0 wrap-anywhere">
                  {leaf.en}
                </p>
                <p lang="hi" className="min-w-0 wrap-anywhere">
                  {leaf.hi}
                </p>
              </li>
            ))}
        </ul>
        <Choices forms={forms} words={words} />
      </section>
      <div className="flex flex-wrap gap-2">
        {approve ? (
          <Button kind="main" onClick={() => setApproving(true)}>
            Approve these words
          </Button>
        ) : null}
        {shown.status === "published" && shown.version !== liveVersion && can("config.publish") ? (
          <Link href="/admin/releases" className={buttonClass("main")}>
            Go to Releases
          </Link>
        ) : null}
        {detail.may.write ? <Button onClick={onCopy}>Start a new version from this</Button> : null}
      </div>
      {approving ? (
        <ActionDialog
          title={`Approve version ${shown.version} of ${pageName(detail.key)}?`}
          confirm="Approve"
          needsCode
          ready={hasRead}
          request={{
            method: "POST",
            path: `pages/${detail.key}/approve`,
            body: { version: shown.version, expectedRev: shown.rev, checksums: shown.checksums },
            keyed: true,
          }}
          onClose={() => setApproving(false)}
          onSuccess={() => {
            setApproving(false);
            toast(`Version ${shown.version} approved`);
            void reload();
          }}
        >
          <p>
            You approve exactly the words on this page, in English and in Hindi. Visitors see them
            after the next release.
          </p>
          <Check
            label="I have read the words"
            checked={hasRead}
            onChange={(e) => setRead(e.target.checked)}
          />
        </ActionDialog>
      ) : null}
    </>
  );
}

const choiceLines = (forms: SiteForms, words: Words) =>
  choicesOf(forms, words)
    .map(({ name, value }) => `${name}: ${value}`)
    .join("\n");

function Differences({
  pageKey,
  liveVersion,
  version,
  words,
  forms,
}: {
  pageKey: string;
  liveVersion: number;
  version: number;
  words: Words;
  forms: SiteForms;
}) {
  const live = useLoad<SitePageDetail>(`pages/${pageKey}?version=${liveVersion}`);
  if (!live.data?.shown) return null;
  const before = wordsOfPage(live.data.shown.words);
  const chosen = (page: Words) => choiceLines(forms, page);
  const inOrder = (page: Words, language: "en" | "hi") =>
    JSON.stringify(textsOf(forms, page).map((leaf) => leaf[language]));
  const isSame = (language: "en" | "hi") => inOrder(before, language) === inOrder(words, language);
  const only = isSame("en") === isSame("hi") ? null : isSame("hi") ? "en" : "hi";
  return (
    <section aria-labelledby="differences" className="flex flex-col gap-2">
      <h2 id="differences" className="text-lg font-semibold">
        Different from version {liveVersion}, which visitors see now
      </h2>
      {only ? (
        <Notice type="warning" title={`Only the ${LANG_NAMES[only]} words changed`}>
          Is the {LANG_NAMES[only === "en" ? "hi" : "en"]} still right?
        </Notice>
      ) : null}
      {LANGS.map((language) => {
        const { added, gone } = changedTexts(forms, before, words, language);
        const texts = (title: string, list: string[]) =>
          list.length ? (
            <div>
              <h4 className="text-sm font-semibold text-muted-foreground">{title}</h4>
              <ul lang={language} className="list-disc pl-5">
                {list.map((text) => (
                  <li key={text} className="wrap-anywhere">
                    {text}
                  </li>
                ))}
              </ul>
            </div>
          ) : null;
        return (
          <div key={language} className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <h3 className="font-semibold">{LANG_NAMES[language]}</h3>
            {added.length || gone.length ? null : (
              <p>
                {isSame(language)
                  ? "No words are different."
                  : "The same words stand in another order."}
              </p>
            )}
            {texts(`Only in version ${version}`, added)}
            {texts(`Only in version ${liveVersion}`, gone)}
          </div>
        );
      })}
      {chosen(before) === chosen(words) ? null : (
        <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
          <h3 className="font-semibold">Links, pictures and choices</h3>
          <p className="text-sm text-muted-foreground">
            Version {liveVersion}, visitors see it now
          </p>
          <ChoiceList choices={chosen(before)} />
          <p className="text-sm text-muted-foreground">Version {version}</p>
          <ChoiceList choices={chosen(words)} />
        </div>
      )}
    </section>
  );
}

function ChoiceList({ choices }: { choices: string }) {
  return (
    <ul className="list-disc pl-5">
      {choices.split("\n").map((choice, at) => (
        <li key={at} className="wrap-anywhere">
          {choice}
        </li>
      ))}
    </ul>
  );
}
/** What is chosen and not written. It belongs to what the owner approves. */
function Choices({ forms, words }: { forms: SiteForms; words: Words }) {
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-2.5 font-semibold">
        Links, pictures and choices
      </summary>
      <ChoiceList choices={choiceLines(forms, words)} />
    </details>
  );
}

function Versions({ detail, reload }: { detail: SitePageDetail; reload: () => Promise<unknown> }) {
  const { toast } = useConsole();
  const [retiring, setRetiring] = useState<SitePageDetail["versions"][number] | null>(null);
  if (!detail.versions.length) return null;
  return (
    <section className="flex flex-col gap-2 border-t border-border pt-4">
      <h2 className="text-lg font-semibold">Versions</h2>
      <ul className="divide-y divide-border">
        {detail.versions.map((version) => (
          <li
            key={version.version}
            className="flex flex-wrap items-center justify-between gap-2 py-3"
          >
            <div>
              <p className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/admin/pages/${detail.key}?version=${version.version}`}
                  aria-current={version.version === detail.shown?.version ? "page" : undefined}
                  className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4"
                >
                  Version {version.version}
                </Link>
                <StatusLabel status={versionLabel(version)} />
              </p>
              <p className="text-sm">
                {version.authorName}
                {version.authorName && version.updatedAt ? ", " : null}
                {version.updatedAt ? <Time iso={version.updatedAt} /> : null}
              </p>
            </div>
            {detail.may.approve && !version.isLive && version.status !== "retired" ? (
              <Button
                aria-label={`Retire, version ${version.version}`}
                onClick={() => setRetiring(version)}
              >
                Retire
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {retiring ? (
        <ActionDialog
          title={`Retire version ${retiring.version}?`}
          confirm={`Retire version ${retiring.version}`}
          danger
          needsCode={false}
          request={{
            method: "POST",
            path: `pages/${detail.key}/retire`,
            body: { version: retiring.version, expectedRev: retiring.rev },
            keyed: true,
          }}
          onClose={() => setRetiring(null)}
          onSuccess={() => {
            toast(`Version ${retiring.version} retired`);
            setRetiring(null);
            void reload();
          }}
        >
          <p>It can&apos;t be edited or published any more. It stays in this list.</p>
        </ActionDialog>
      ) : null}
    </section>
  );
}
