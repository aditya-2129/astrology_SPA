"use client";

/** Reading, approving, publishing and withdrawing the rules and texts of the report. */
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MAX_APPROVALS,
  type ContentCard,
  type ContentOverview,
  type ContentPreview,
  type ContentReleaseEntry,
  type ContentVersion,
} from "@arthaveda/admin/contract";
import type { Problem } from "@/lib/admin-client";
import { formatTime, plural } from "@/lib/admin-text";
import {
  WITHDRAW_NAMES,
  approvalOf,
  cardState,
  chapterName,
  entryName,
  newest,
  nextChapter,
  readable,
  shareText,
  sourceText,
  whenShown,
  waitingCards,
  type CardState,
} from "@/lib/content-text";
import { cn } from "@/lib/utils";
import { ActionDialog, ProblemNotice, useAction } from "./action";
import { PageTitle, useConsole } from "./console";
import { Loaded, byLine, useLoad } from "./load";
import {
  Button,
  Check,
  Field,
  Notice,
  StatusLabel,
  Time,
  buttonClass,
  inputClass,
  type StatusName,
} from "./ui";

const STATE_LABEL: Record<CardState, StatusName> = {
  draft: "draft",
  sent_back: "sent_back",
  ai_checked: "ai_checked",
  approved: "approved",
  live: "content_live",
  withdrawn: "withdrawn",
};
const VERSION_LABEL = (v: ContentVersion): StatusName =>
  v.isLive && v.status === "approved" ? "content_live" : v.status;

export function ContentScreen({
  view,
  chapter,
}: {
  view: "read" | "releases";
  chapter: string | null;
}) {
  const load = useLoad<ContentOverview>("content");
  return (
    <>
      <PageTitle>Content</PageTitle>
      <nav aria-label="Content" className="flex gap-2">
        {(
          [
            ["read", "Read and approve", "/admin/content"],
            ["releases", "Publish", "/admin/content?view=releases"],
          ] as const
        ).map(([id, label, href]) => (
          <Link
            key={id}
            href={href}
            aria-current={view === id ? "page" : undefined}
            className={cn(
              buttonClass(),
              view === id && "border-primary bg-primary-soft text-primary",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
      <Loaded load={load}>
        {(data) =>
          view === "releases" ? (
            <Releases data={data} onDone={() => void load.reload()} />
          ) : (
            <Read data={data} chapter={chapter} reload={load.reload} />
          )
        }
      </Loaded>
    </>
  );
}

function Read({
  data,
  chapter,
  reload,
}: {
  data: ContentOverview;
  chapter: string | null;
  reload: () => Promise<unknown>;
}) {
  const open = data.chapters.find((c) => c.key === chapter);
  const next = nextChapter(data, null);
  if (!data.chapters.length) return <p>No rules or texts have been added yet.</p>;
  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[230px_1fr] lg:items-start">
      <nav
        aria-label="Chapters"
        className={cn("flex-col gap-1 lg:sticky lg:top-4 lg:flex", open ? "hidden" : "flex")}
      >
        {data.chapters.map((c) => {
          const left = waitingCards(c.cards).length;
          const current = c.key === chapter;
          return (
            <Link
              key={c.key}
              href={`/admin/content?chapter=${c.key}`}
              aria-current={current ? "page" : undefined}
              className={cn(
                "flex min-h-12 flex-col justify-center rounded-lg border px-3 py-2",
                current ? "border-primary bg-primary-soft" : "border-border hover:bg-surface",
              )}
            >
              <span className="font-semibold">{chapterName(c.key)}</span>
              <span className="text-sm text-muted-foreground">
                {left ? `${left} of ${c.cards.length} to read` : "Nothing to read"}
              </span>
            </Link>
          );
        })}
      </nav>
      {open ? (
        <Chapter key={open.key} data={data} chapter={open} reload={reload} />
      ) : (
        <section className="flex flex-col items-start gap-3">
          <CheckedByAi />
          {next ? (
            <Link href={`/admin/content?chapter=${next}`} className={buttonClass("main")}>
              Start reading
            </Link>
          ) : (
            <p className="font-semibold">Nothing is waiting for you.</p>
          )}
        </section>
      )}
    </div>
  );
}

const CheckedByAi = () => (
  <p>Written and checked by AI. No astrologer or translator has read these texts.</p>
);

function Chapter({
  data,
  chapter,
  reload,
}: {
  data: ContentOverview;
  chapter: ContentOverview["chapters"][number];
  reload: () => Promise<unknown>;
}) {
  const { can, toast } = useConsole();
  const router = useRouter();
  const [out, setOut] = useState<readonly string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [changed, setChanged] = useState(false);
  const top = useRef<HTMLHeadingElement>(null);
  const warning = useRef<HTMLDivElement>(null);
  useEffect(() => top.current?.focus(), []);
  useEffect(() => {
    if (changed) warning.current?.focus();
  }, [changed]);

  const mayApprove = can("content.approve");
  const waiting = waitingCards(chapter.cards);
  const chosen = waiting.filter((card) => !out.includes(card.key));
  const approval = approvalOf(chosen, MAX_APPROVALS);
  const all = approval.cards === waiting.length;
  const next = nextChapter(data, chapter.key);

  return (
    <section className="flex min-w-0 flex-col gap-5">
      <Link
        href="/admin/content"
        className="inline-flex min-h-11 items-center self-start font-semibold text-primary underline underline-offset-4 lg:hidden"
      >
        All chapters
      </Link>
      <div className="flex flex-col gap-1">
        <h2 ref={top} tabIndex={-1} className="text-xl font-semibold">
          {chapterName(chapter.key)}
        </h2>
        <p>
          {waiting.length
            ? `${waiting.length} of ${chapter.cards.length} to read`
            : "Nothing to read in this chapter."}
        </p>
        <CheckedByAi />
        {chapter.key === "dasha_periods" || chapter.key === "outlook" ? (
          <p>Words in [brackets] are filled in for each customer.</p>
        ) : null}
      </div>
      {changed ? (
        <Notice
          ref={warning}
          type="warning"
          role="alert"
          title="Something changed in the meantime. Nothing was approved."
        >
          The newest versions are shown now. Please read them again.
        </Notice>
      ) : null}
      <ol className="flex flex-col gap-5">
        {chapter.cards.map((card, at) => (
          <li key={card.key}>
            <Card
              card={card}
              place={`${at + 1} of ${chapter.cards.length}`}
              reload={reload}
              pick={
                mayApprove && cardState(card) === "ai_checked" ? (
                  <Check
                    label="Approve with the others"
                    checked={!out.includes(card.key)}
                    onChange={(e) =>
                      setOut((now) =>
                        e.target.checked
                          ? now.filter((key) => key !== card.key)
                          : [...now, card.key],
                      )
                    }
                  />
                ) : null
              }
            />
          </li>
        ))}
      </ol>
      {mayApprove && waiting.length ? (
        <div className="sticky bottom-0 -mx-4 border-t border-border bg-background px-4 py-3 md:static md:mx-0 md:border-0 md:p-0">
          <Button
            kind="main"
            className="min-h-12 w-full md:w-auto"
            disabled={approval.cards === 0}
            onClick={() => setConfirm(true)}
          >
            {all
              ? `Approve all ${approval.cards} in this chapter`
              : approval.cards < chosen.length
                ? `Approve the first ${approval.cards} of ${waiting.length}`
                : `Approve ${approval.cards} of ${waiting.length}`}
          </Button>
        </div>
      ) : next ? (
        <Link
          href={`/admin/content?chapter=${next}`}
          className={cn(buttonClass("main"), "self-start")}
        >
          Next chapter: {chapterName(next)}
        </Link>
      ) : (
        <p className="font-semibold">Nothing is waiting for you.</p>
      )}
      {confirm ? (
        <ActionDialog<{ approved: number }>
          title={`Approve ${plural(approval.cards, "text")}?`}
          confirm={`Approve ${approval.cards}`}
          needsCode
          request={{
            method: "POST",
            path: "content/approve",
            body: { items: approval.items },
            keyed: true,
          }}
          onClose={() => setConfirm(false)}
          onProblem={(problem) => {
            if (!["stale", "invalid_transition", "not_found"].includes(problem.code)) return false;
            setConfirm(false);
            setChanged(true);
            void reload();
            return true;
          }}
          onSuccess={() => {
            setConfirm(false);
            setChanged(false);
            const left = data.chapters.filter(
              (c) =>
                waitingCards(c.cards).length - (c.key === chapter.key ? approval.cards : 0) > 0,
            ).length;
            toast(
              `${approval.cards} approved. ${left ? `${plural(left, "chapter")} left.` : "Everything is read."}`,
            );
            void reload().then(() => {
              if (all && next) router.push(`/admin/content?chapter=${next}`);
            });
          }}
        >
          <p>You confirm that you have read them in both languages. Nothing is published yet.</p>
          {approval.cards < chosen.length ? (
            <p>These are the first ones on the page. The others stay and come next.</p>
          ) : null}
        </ActionDialog>
      ) : null}
    </section>
  );
}

function Words({ version, lang }: { version: ContentVersion; lang: "en" | "hi" }) {
  const words = version.words;
  return (
    <div lang={lang} className={cn("wrap-anywhere", lang === "hi" && "text-lg leading-relaxed")}>
      {words ? (
        <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3">
          {Object.entries(words).map(([key, word]) => (
            <Fragment key={key}>
              <dt lang="en" className="text-sm text-muted-foreground">
                {key}
              </dt>
              <dd>{word}</dd>
            </Fragment>
          ))}
        </dl>
      ) : (
        <p>{readable(version.lines[0]?.text ?? "")}</p>
      )}
    </div>
  );
}

const Line = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt className="text-sm font-semibold text-muted-foreground">{name}</dt>
    <dd className="wrap-anywhere">{children}</dd>
  </div>
);

function Card({
  card,
  place,
  pick,
  reload,
}: {
  card: ContentCard;
  place: string;
  pick: ReactNode;
  reload: () => Promise<unknown>;
}) {
  const { can } = useConsole();
  const [asking, setAsking] = useState<"back" | ContentVersion | null>(null);
  const state = cardState(card);
  const rule = card.rule[0];
  const words = card.en[0];
  const from = rule ?? words;
  const notes = newest(card).filter((v) => v.ownerNote);
  const open = newest(card).filter((v) => v.status === "ai_checked");
  const versions = (
    [
      ["Rule", card.rule],
      ["English", card.en],
      ["Hindi", card.hi],
    ] as const
  ).flatMap(([name, list]) => list.map((version) => ({ name, version })));
  const checks = newest(card).flatMap((v) => (v.check ? [v.check] : []));

  return (
    <article aria-label={place} className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">{place}</h3>
        <StatusLabel status={STATE_LABEL[state]} />
        {rule?.sourcesDiffer ? <span className="text-sm">Sources differ</span> : null}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {words ? <Words version={words} lang="en" /> : <p>English is missing.</p>}
        {card.hi[0] ? <Words version={card.hi[0]} lang="hi" /> : <p>Hindi is missing.</p>}
      </div>
      {newest(card).some((v) => !v.isUsable) ? (
        <p className="rounded-lg bg-warning-soft p-3">
          Today&apos;s checks refuse this. It can only be withdrawn, or replaced by a new version.
        </p>
      ) : null}
      {whenShown(card.key) ? (
        <p className="text-sm text-muted-foreground">Shown: {whenShown(card.key)}</p>
      ) : null}
      {notes.map((v) => (
        <p key={v.id} className="rounded-lg bg-warning-soft p-3">
          <strong>Your note:</strong> {v.ownerNote}
        </p>
      ))}
      <Details>
        <dl className="flex flex-col gap-3">
          {rule ? (
            <Line name="When it is shown">
              <ul>
                {rule.lines.map((line, at) => (
                  <li key={at} style={{ paddingInlineStart: `${line.level}rem` }}>
                    {line.text}
                  </li>
                ))}
              </ul>
            </Line>
          ) : null}
          {rule?.facts.length ? (
            <Line name="Also part of the rule">
              <ul>
                {rule.facts.map((fact) => (
                  <li key={fact}>{fact}</li>
                ))}
              </ul>
            </Line>
          ) : null}
          {from && from.sources.length ? (
            <Line name="Source">{sourceText(from.sources)}</Line>
          ) : null}
          {rule?.check ? <Line name="How often">{shareText(rule.check.share)}</Line> : null}
          {words?.changed ? <Line name="Changed by us">{words.changed}</Line> : null}
          {words?.safety ? <Line name="Safety">{words.safety}</Line> : null}
          {checks.length ? (
            <Line name="What the AI check found">
              {[...new Set(checks.map((check) => check.note))].map((note) => (
                <p key={note}>{note}</p>
              ))}
            </Line>
          ) : null}
          <Line name="Versions">
            <ul className="flex flex-col gap-1">
              {versions.map(({ name, version }) => (
                <li key={version.id} className="flex flex-wrap items-center gap-2">
                  {name} {version.version}
                  <StatusLabel status={VERSION_LABEL(version)} />
                  {version.status === "approved" && can("content.publish") ? (
                    <Button
                      kind="link"
                      aria-label={`Withdraw ${name} ${version.version}, ${place}`}
                      onClick={() => setAsking(version)}
                    >
                      Withdraw
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </Line>
        </dl>
      </Details>
      {can("content.approve") && open.length ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
          {pick ?? <span />}
          <Button aria-label={`Send back ${place}`} onClick={() => setAsking("back")}>
            Send back
          </Button>
        </div>
      ) : null}
      {asking === "back" ? (
        <SendBack card={card} onClose={() => setAsking(null)} onDone={reload} />
      ) : asking ? (
        <Withdraw version={asking} onClose={() => setAsking(null)} onDone={reload} />
      ) : null}
    </article>
  );
}

/** Folded on a phone, open where there is room. */
function Details({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (ref.current && matchMedia("(min-width: 768px)").matches) ref.current.open = true;
  }, []);
  return (
    <details ref={ref}>
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Details</summary>
      {children}
    </details>
  );
}

function SendBack({
  card,
  onClose,
  onDone,
}: {
  card: ContentCard;
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const { toast } = useConsole();
  const parts = (
    [
      ["The English text", card.en[0]],
      ["The Hindi text", card.hi[0]],
      ["When it is shown", card.rule[0]],
    ] as const
  ).flatMap(([name, version]) => (version?.status === "ai_checked" ? [{ name, version }] : []));
  const [id, setId] = useState(parts[0]!.version.id);
  const [note, setNote] = useState("");
  const [refused, setRefused] = useState(false);
  const part = parts.find((p) => p.version.id === id)!;
  return (
    <ActionDialog
      title="What should change?"
      confirm="Send back"
      needsCode={false}
      ready={note.trim().length >= 3}
      request={{
        method: "POST",
        path: `content/items/${id}/send-back`,
        body: { expectedRev: part.version.rev, note: note.trim() },
        keyed: true,
      }}
      onClose={onClose}
      onProblem={(problem) => {
        const isNote = ["invalid_request", "config_invalid"].includes(problem.code);
        setRefused(isNote);
        return isNote;
      }}
      onSuccess={() => {
        toast("Sent back. A new version will follow.");
        onClose();
        void onDone();
      }}
    >
      <fieldset>
        <legend className="font-semibold">Which part?</legend>
        {parts.map(({ name, version }) => (
          <Check
            key={version.id}
            type="radio"
            name="part"
            label={name}
            checked={id === version.id}
            onChange={() => setId(version.id)}
          />
        ))}
      </fieldset>
      <Field
        label="Your note"
        hint="In English or Hindi. No names, dates, long numbers or links. Write a verse number in words."
        multiline
        maxLength={500}
        value={note}
        error={
          refused ? "This note can't be saved. Leave out dates, long numbers and links." : undefined
        }
        onChange={(e) => {
          setRefused(false);
          setNote(e.target.value);
        }}
      />
    </ActionDialog>
  );
}

function Withdraw({
  version,
  onClose,
  onDone,
}: {
  version: ContentVersion;
  onClose: () => void;
  onDone: () => Promise<unknown>;
}) {
  const { toast } = useConsole();
  const use = useLoad<{ orders: number; stopsOrders: boolean }>(`content/items/${version.id}/use`);
  const [reason, setReason] = useState("");
  return (
    <ActionDialog
      title="Withdraw this text?"
      confirm="Withdraw"
      danger
      needsCode
      ready={reason !== "" && (use.data !== null || use.problem !== null)}
      request={{
        method: "POST",
        path: `content/items/${version.id}/withdraw`,
        body: { expectedRev: version.rev, reason },
        keyed: true,
      }}
      onClose={onClose}
      onSuccess={() => {
        toast("Withdrawn");
        onClose();
        void onDone();
      }}
    >
      {use.data === null && use.problem ? (
        <p>
          We could not count the waiting orders. You can withdraw it all the same: it is not used
          again. This cannot be undone. A corrected version can replace it.
        </p>
      ) : (
        <Loaded load={use}>
          {({ orders, stopsOrders }) => (
            <>
              <p>
                {orders
                  ? `It is not used again, also not for ${plural(orders, "waiting order")}.`
                  : "It is not used again. No order is waiting with it."}{" "}
                This cannot be undone. A corrected version can replace it.
              </p>
              {stopsOrders ? (
                <Notice type="warning" title="Every report needs this text">
                  No new order is accepted until a corrected version is published.
                </Notice>
              ) : null}
            </>
          )}
        </Loaded>
      )}
      <label className="flex flex-col gap-1">
        <span className="font-semibold">Why?</span>
        <select className={inputClass()} value={reason} onChange={(e) => setReason(e.target.value)}>
          <option value="">Choose a reason</option>
          {WITHDRAW_NAMES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </ActionDialog>
  );
}

type Candidate = ContentPreview & { readonly toRelease: number | null };

function Releases({ data, onDone }: { data: ContentOverview; onDone: () => void }) {
  const { can, toast } = useConsole();
  const history = useLoad<{ releases: ContentReleaseEntry[] }>("content/releases");
  const action = useAction();
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [refused, setRefused] = useState<Problem | null>(null);
  const result = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (candidate) result.current?.focus();
  }, [candidate]);

  const mayPublish = can("content.publish");
  const check = (toRelease: number | null) => {
    setRefused(null);
    setCandidate(null);
    void action.run<ContentPreview>({
      request: {
        method: "POST",
        path: "content/preview",
        body: toRelease === null ? {} : { toRelease },
      },
      onSuccess: (preview) => setCandidate({ ...preview, toRelease }),
      onProblem: (problem) => {
        if (!["config_invalid", "invalid_transition"].includes(problem.code)) return false;
        setRefused(problem);
        return true;
      },
    });
  };
  const number = candidate ? (candidate.toRelease ?? candidate.expectedActivation + 1) : 0;
  const isBack = candidate?.toRelease != null;
  const changes = candidate
    ? candidate.added.length + candidate.changed.length + candidate.removed.length
    : 0;

  return (
    <div className="flex flex-col gap-6">
      <Notice title="Test only. Real customers cannot get it yet." />
      <section className="flex flex-col items-start gap-2">
        <h2 className="text-lg font-semibold">
          {data.releaseNumber === null
            ? "Nothing has been published yet"
            : `Release ${data.releaseNumber} is in use`}
        </h2>
        {data.isLiveBroken ? (
          <Notice type="warning" title="It can no longer be used">
            It is damaged, or today&apos;s checks refuse something in it. Orders wait until you
            publish a new release.
          </Notice>
        ) : null}
        {data.publishedAt ? (
          <p>
            Since {formatTime(data.publishedAt)}
            {byLine(data.publishedByName)}
          </p>
        ) : null}
        {mayPublish ? (
          <Button
            kind="main"
            busy={action.running}
            busyText="Checking…"
            onClick={() => check(null)}
          >
            Check the next release
          </Button>
        ) : (
          <p>Only the owner publishes content.</p>
        )}
      </section>
      <ProblemNotice action={action} />
      {refused ? (
        <Notice
          type="warning"
          role="alert"
          title={
            refused.code === "stale"
              ? "Someone else published first"
              : refused.code === "invalid_transition"
                ? "That release can't be used again"
                : "Too little is approved for a release"
          }
        >
          {refused.code === "stale"
            ? "Look at the new state and try again."
            : refused.code === "invalid_transition"
              ? "It holds a text that was withdrawn since."
              : "A release needs at least the opening texts and one rule with both languages."}
        </Notice>
      ) : null}
      {candidate ? (
        <section className="flex flex-col items-start gap-3 rounded-lg border border-border p-4">
          <h2 ref={result} tabIndex={-1} className="text-lg font-semibold">
            {isBack ? `Go back to release ${number}` : `Release ${number}`}
          </h2>
          <p>
            {plural(candidate.rules, "rule")} and {plural(candidate.texts, "text")}.{" "}
            {changes ? `${plural(changes, "difference")} from now.` : "No difference from now."}
          </p>
          <Names data={data} title="New" names={candidate.added} />
          <Names data={data} title="Changed" names={candidate.changed} />
          <Names data={data} title="No longer in it" names={candidate.removed} />
          {candidate.waiting.length ? (
            <Notice type="warning" title={`${candidate.waiting.length} approved, but left out`}>
              Something that belongs to them is not approved: {candidate.waiting.join(", ")}.
            </Notice>
          ) : null}
          <Button kind="main" disabled={!changes} onClick={() => setConfirm(true)}>
            {isBack ? `Go back to release ${number}` : `Publish release ${number}`}
          </Button>
        </section>
      ) : null}
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">History</h2>
        <Loaded load={history}>
          {({ releases }) =>
            releases.length ? (
              <ul className="divide-y divide-border">
                {releases.map((entry, at) => (
                  <li
                    key={entry.activation}
                    className="flex flex-col gap-1 py-3 md:flex-row md:items-center md:justify-between"
                  >
                    <div>
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        {entry.kind === "publish"
                          ? `Release ${entry.releaseNumber} published`
                          : `Went back to release ${entry.releaseNumber}`}
                        {at === 0 ? <StatusLabel status="content_live" /> : null}
                      </p>
                      <p className="text-sm">
                        <Time iso={entry.at} />
                        {byLine(entry.actorName)}
                      </p>
                    </div>
                    {mayPublish &&
                    entry.kind === "publish" &&
                    entry.releaseNumber !== data.releaseNumber ? (
                      <Button onClick={() => check(entry.releaseNumber)}>
                        Go back to release {entry.releaseNumber}
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No release yet.</p>
            )
          }
        </Loaded>
      </section>
      {candidate && confirm ? (
        <ActionDialog<{ releaseNumber: number }>
          title={isBack ? `Go back to release ${number}?` : `Publish release ${number}?`}
          confirm={isBack ? `Go back to release ${number}` : `Publish release ${number}`}
          needsCode
          request={{
            method: "POST",
            path: isBack ? "content/rollback" : "content/publish",
            body: {
              ...(isBack ? { toRelease: candidate.toRelease } : {}),
              approvedChecksum: candidate.checksum,
              expectedActivation: candidate.expectedActivation,
            },
            keyed: true,
          }}
          onClose={() => setConfirm(false)}
          onProblem={(problem) => {
            if (!["stale", "invalid_transition"].includes(problem.code)) return false;
            setConfirm(false);
            setCandidate(null);
            setRefused(problem);
            void history.reload();
            onDone();
            return true;
          }}
          onSuccess={({ releaseNumber }) => {
            toast(
              isBack
                ? `Went back to release ${releaseNumber}`
                : `Release ${releaseNumber} published`,
            );
            setConfirm(false);
            setCandidate(null);
            void history.reload();
            onDone();
          }}
        >
          <p>New orders use it at once. Orders placed before keep their release.</p>
          <p>Test only. Real customers cannot get it yet.</p>
        </ActionDialog>
      ) : null}
    </div>
  );
}

function Names({
  data,
  title,
  names,
}: {
  data: ContentOverview;
  title: string;
  names: readonly string[];
}) {
  if (!names.length) return null;
  return (
    <details className="w-full" open={names.length <= 6}>
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
        {title}: {names.length}
      </summary>
      <ul className="list-disc ps-5 wrap-anywhere">
        {names.map((name) => (
          <li key={name}>{entryName(data, name)}</li>
        ))}
      </ul>
    </details>
  );
}
