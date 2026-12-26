"use client";

/** Review and publish, history and going back. See docs/phase-04/design.md 6.4 and 6.5. */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  OwnerPart,
  ReleaseDifference,
  SelfApproval,
  SiteFinding,
} from "@arthaveda/admin/contract";
import type { Problem } from "@/lib/admin-client";
import {
  LANGUAGE_STATES,
  flagName,
  pageName,
  plural,
  priceText,
  providerName,
  settingName,
  summarize,
} from "@/lib/admin-text";
import { LANG_NAMES } from "@/lib/site-form";
import { OWNER_PART_NAMES } from "@/lib/admin-findings";
import { cn } from "@/lib/utils";
import { ActionDialog, ProblemNotice, useAction } from "./action";
import { PageTitle, useConsole } from "./console";
import { Loaded, byLine, useLoad, type Settings } from "./load";
import { Findings, SiteChoices, siteSelection, type SiteChoice } from "./release-site";
import { Button, Check, Compare, Notice, StatusLabel, Time, buttonClass } from "./ui";

interface Preview {
  readonly checksum: string;
  readonly expectedActivation: number;
  readonly changes: readonly ReleaseDifference[];
  readonly selfApproval: SelfApproval;
  readonly anotherPublisher: boolean;
  readonly findings: readonly SiteFinding[];
  /** What only the owner may change. */
  readonly ownerParts: readonly OwnerPart[];
  readonly isOwner: boolean;
}

interface Selection {
  readonly include: string[];
  readonly remove: { scope: string; scopeId: string; key: string }[];
  /** Pages, products and categories, each under the name the server knows. */
  readonly [part: string]: unknown[];
}
/** What is ticked. It stays while the person looks at the result. */
interface Kept {
  readonly versions: readonly string[];
  readonly removals: readonly string[];
  readonly site: readonly SiteChoice[];
}
const NOTHING: Kept = { versions: [], removals: [], site: [] };

/** What is being published or gone back to. */
type Checked = Preview &
  (
    | { kind: "publish"; selection: Selection; names: string[]; own: string[]; others: boolean }
    | { kind: "rollback"; toActivation: number; release: number }
  );

interface Entry {
  readonly activation: number;
  readonly kind: "publish" | "rollback" | "retire";
  readonly releaseNumber: number | null;
  readonly actorName: string | null;
  readonly at: string;
  readonly retiredKey: string | null;
  readonly retiredVersion: number | null;
}

const scoped = (name: string, scope?: string) =>
  scope === "product"
    ? `${name} (one product)`
    : scope === "product_version"
      ? `${name} (one product version)`
      : scope === "language"
        ? `${name} (one language)`
        : name;

const NO_PRICES: ReadonlyMap<string, string> = new Map();

/** `priced` holds the changed versions of products in words, by their ID. */
function describe(change: ReleaseDifference, value: unknown, priced = NO_PRICES): string {
  if (value === null || value === undefined) return "Not in the release";
  if (change.kind === "setting") return summarize(change.ref, (value as { value: unknown }).value);
  if (change.kind === "flag") return value ? "On" : "Off";
  if (change.kind === "page") return `Version ${(value as { version: number }).version}`;
  if (change.kind === "productVersion") {
    const v = value as { priceMinor: number; currency: string; languageCodes: string[] };
    const languages = v.languageCodes.map((code) => LANG_NAMES[code as "en" | "hi"] ?? code);
    return `Price: ${priceText(v)}. Languages: ${languages.join(", ")}`;
  }
  if (change.kind === "category") {
    const { labels } = value as { labels: { en: string; hi: string } };
    return `${labels.en}, ${labels.hi}`;
  }
  if (change.kind === "product") {
    const { publishedVersionId } = value as { publishedVersionId?: string };
    if (!publishedVersionId) return "Not on the website";
    const version = priced.get(publishedVersionId);
    return version ? `On the website. ${version}` : "On the website";
  }
  if (change.kind === "language") {
    const l = value as { status: string; fallbackCode?: string };
    return `${LANGUAGE_STATES[l.status] ?? l.status}, fallback ${l.fallbackCode ?? "none"}`;
  }
  if (change.kind === "provider") {
    const p = value as { mode: string; config: Record<string, unknown> };
    return `Simulation ${p.mode === "mock" ? "on" : "off"}, longest wait ${String(p.config.timeoutMs ?? "not set")} ms, ${String(p.config.maxRetries ?? 0)} repeat attempts`;
  }
  return "Changed";
}

const changeName = (c: ReleaseDifference) =>
  c.kind === "setting"
    ? scoped(settingName(c.ref), c.scope)
    : c.kind === "flag"
      ? scoped(flagName(c.ref), c.scope)
      : c.kind === "language"
        ? `Language ${c.ref}`
        : c.kind === "provider"
          ? providerName(c.ref)
          : c.kind === "page"
            ? `${pageName(c.ref)}, ${LANG_NAMES[c.scopeId as "en" | "hi"]}`
            : c.kind === "category"
              ? "Category"
              : c.kind === "product"
                ? `Product ${((c.after ?? c.before) as { slug?: string }).slug ?? ""}`
                : "Price and languages of a product";

function ChangeList({
  changes,
  afterTitle,
}: {
  changes: readonly ReleaseDifference[];
  afterTitle: string;
}) {
  const versions = changes.filter((c) => c.kind === "productVersion");
  const priced = new Map(versions.map((c) => [c.ref, describe(c, c.after ?? c.before)]));
  // A version is told with its product, and alone only when the product names no other one.
  const told = new Set(
    changes.flatMap((c) =>
      c.kind === "product"
        ? [c.before, c.after].map((v) => (v as { publishedVersionId?: string })?.publishedVersionId)
        : [],
    ),
  );
  return (
    <>
      {changes.map((c) =>
        c.kind === "productVersion" && told.has(c.ref) ? null : (
          <section
            key={`${c.kind}|${c.ref}|${c.scope}|${c.scopeId}`}
            className="flex flex-col gap-2"
          >
            <h3 className="font-semibold">{changeName(c)}</h3>
            <Compare
              secondTitle={afterTitle}
              first={describe(c, c.before, priced)}
              second={describe(c, c.after, priced)}
            />
            {c.kind === "page" && c.after ? (
              <a
                href={`/admin/pages/${c.ref}?version=${(c.after as { version: number }).version}`}
                target="_blank"
                rel="noreferrer"
                className={`${buttonClass("link")} self-start`}
                aria-label={`See the words, ${changeName(c)} (new tab)`}
              >
                See the words (new tab)
              </a>
            ) : null}
          </section>
        ),
      )}
    </>
  );
}

export function Releases({ view }: { view: "waiting" | "history" }) {
  const settings = useLoad<Settings>("settings");
  const [checked, setChecked] = useState<Checked | null>(null);
  const [kept, setKept] = useState<Kept>(NOTHING);
  return (
    <>
      {checked ? (
        <CheckPage
          key={checked.checksum + checked.expectedActivation}
          checked={checked}
          current={settings.data?.releaseNumber ?? null}
          onChange={() => setChecked(null)}
          onChecked={setChecked}
          onDone={() => {
            setChecked(null);
            setKept(NOTHING);
            void settings.reload();
          }}
        />
      ) : (
        <>
          <PageTitle>Releases</PageTitle>
          <nav aria-label="Releases" className="flex gap-2">
            {(
              [
                ["waiting", "Waiting", "/admin/releases"],
                ["history", "History", "/admin/releases?view=history"],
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
          <Loaded load={settings}>
            {(data) =>
              view === "waiting" ? (
                <Waiting data={data} kept={kept} onKeep={setKept} onChecked={setChecked} />
              ) : (
                <History current={data.releaseNumber} onChecked={setChecked} />
              )
            }
          </Loaded>
        </>
      )}
    </>
  );
}

function Waiting({
  data,
  kept,
  onKeep,
  onChecked,
}: {
  data: Settings;
  kept: Kept;
  onKeep: (kept: Kept) => void;
  onChecked: (checked: Checked) => void;
}) {
  const { can } = useConsole();
  const publisher = can("config.publish");
  const action = useAction();
  const [announce, setAnnounce] = useState("");
  const [nothing, setNothing] = useState(false);
  const waiting = data.settings.flatMap((s) =>
    s.revisions.filter((r) => r.status === "in_review").map((r) => ({ setting: s, revision: r })),
  );
  const published = data.settings.flatMap((s) =>
    s.locked ? [] : s.liveSources.map((source) => ({ setting: s, source })),
  );
  // What was ticked before and is still there.
  const versions = kept.versions.filter((id) => waiting.some((w) => w.revision.id === id));
  const removals = kept.removals.filter((id) => published.some((p) => p.source.id === id));
  const { site } = kept;
  const count = versions.length + removals.length + site.length;

  const tick = (id: string, on: boolean) => {
    setNothing(false);
    const chosen = waiting.find((w) => w.revision.id === id)!.revision;
    const rivals = waiting
      .map((w) => w.revision)
      .filter(
        (r) =>
          r.id !== id &&
          r.key === chosen.key &&
          r.scope === chosen.scope &&
          r.scopeId === chosen.scopeId &&
          versions.includes(r.id),
      );
    if (on && rivals.length) {
      setAnnounce(`Version ${rivals[0]!.version} was unticked. Only one version can be published.`);
    }
    const rest = versions.filter((v) => v !== id && !(on && rivals.some((r) => r.id === v)));
    onKeep({ site, removals, versions: on ? [...rest, id] : rest });
  };

  const check = () => {
    if (!count) return setNothing(true);
    const selection: Selection = {
      include: versions,
      remove: published
        .filter((p) => removals.includes(p.source.id))
        .map((p) => ({ scope: p.source.scope, scopeId: p.source.scopeId, key: p.setting.key })),
      ...siteSelection(site),
    };
    const chosen = waiting.filter((w) => versions.includes(w.revision.id));
    const names = [
      ...chosen.map((w) => settingName(w.setting.key)),
      ...selection.remove.map((r) => `${settingName(r.key)} (built-in default)`),
      ...site.map(({ part, name }) => (part.startsWith("remove") ? `${name} (removed)` : name)),
    ];
    const own = chosen.filter((w) => w.revision.mine).map((w) => settingName(w.setting.key));
    void action.run<Preview>({
      request: { method: "POST", path: "releases/preview", body: { ...selection } },
      onSuccess: (preview) =>
        onChecked({
          ...preview,
          kind: "publish",
          selection,
          names,
          own,
          others: names.length > own.length,
        }),
    });
  };

  return (
    <>
      <p>Choose what to publish, then check the result.</p>
      {publisher ? null : <p>An owner or administrator publishes these.</p>}
      {waiting.length ? (
        <ul className="flex flex-col gap-5">
          {waiting.map(({ setting, revision }) => {
            const title = scoped(settingName(setting.key), revision.scope);
            const meta = `Version ${revision.version}${byLine(revision.updatedByName)}`;
            const source = setting.liveSources.find(
              (s) => s.scope === revision.scope && s.scopeId === revision.scopeId,
            );
            return (
              <li key={revision.id} className="flex flex-col gap-2">
                {publisher ? (
                  <Check
                    label={<strong>{title}</strong>}
                    hint={meta}
                    checked={versions.includes(revision.id)}
                    onChange={(e) => tick(revision.id, e.target.checked)}
                  />
                ) : (
                  <p>
                    <strong>{title}</strong>
                    <span className="block text-sm">{meta}</span>
                  </p>
                )}
                <Compare
                  first={summarize(setting.key, source ? source.value : setting.live)}
                  second={summarize(setting.key, revision.value)}
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex flex-col items-start gap-1">
          <p className="font-semibold">No setting is waiting</p>
          <p>To change something, open a setting, save a draft and send it for review.</p>
          <Link href="/admin/settings" className={buttonClass("link")}>
            Open settings
          </Link>
        </div>
      )}
      <p role="status" className="sr-only">
        {announce}
      </p>
      {publisher ? (
        <SiteChoices
          chosen={site}
          onChange={(next) => {
            setNothing(false);
            onKeep({ versions, removals, site: next });
          }}
        />
      ) : null}
      {publisher && published.length ? (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
            Go back to a built-in default
          </summary>
          <p className="text-sm">
            The published value is removed. The next broader value, or the built-in default, is used
            instead.
          </p>
          {published.map(({ setting, source }) => (
            <Check
              key={source.id}
              label={scoped(settingName(setting.key), source.scope)}
              hint={summarize(setting.key, source.value)}
              checked={removals.includes(source.id)}
              onChange={(e) => {
                setNothing(false);
                onKeep({
                  site,
                  versions,
                  removals: e.target.checked
                    ? [...removals, source.id]
                    : removals.filter((id) => id !== source.id),
                });
              }}
            />
          ))}
        </details>
      ) : null}
      {publisher ? (
        <>
          {nothing ? (
            <Notice type="error" role="alert" title="Choose at least one change." />
          ) : null}
          <ProblemNotice
            action={action}
            body={
              action.problem?.code === "config_invalid"
                ? `${releaseProblems(action.problem)} Nothing has been published.`
                : undefined
            }
          />
          <Button
            kind="main"
            className="self-start"
            busy={action.running}
            busyText="Checking…"
            onClick={check}
          >
            {count ? `Check ${plural(count, "change")}` : "Check changes"}
          </Button>
        </>
      ) : null}
    </>
  );
}

/** The server names the refused path, never a message. */
function releaseProblems(problem: Problem): string {
  const names = (problem.fields ?? []).map((path) => {
    const key = Object.keys(SETTING_PATHS).find((k) => path.startsWith(k));
    return key ? `${settingName(key)} doesn't fit with the rest of this release.` : "";
  });
  return names.filter(Boolean).join(" ");
}
const SETTING_PATHS = Object.fromEntries(
  [
    "site.banner",
    "site.contact",
    "look.colour",
    "look.start",
    "site.notice",
    "language.policy",
    "commerce.currencies",
    "commerce.maxPriceMinor",
    "limits.familyProfiles",
    "report.chapters",
    "report.rules",
    "report.renderer",
    "delivery.policy",
    "retry.jobs",
  ].map((key) => [key, true]),
);

function CheckPage({
  checked,
  current,
  onChange,
  onChecked,
  onDone,
}: {
  checked: Checked;
  current: number | null;
  onChange: () => void;
  onChecked: (checked: Checked) => void;
  onDone: () => void;
}) {
  const { me, toast } = useConsole();
  const router = useRouter();
  const again = useAction();
  const [confirm, setConfirm] = useState(false);
  const [acceptsEmpty, setAcceptsEmpty] = useState(false);
  const [refused, setRefused] = useState<Problem | null>(null);
  const warning = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => top.current?.focus(), []);
  useEffect(() => {
    if (refused) warning.current?.focus();
  }, [refused]);

  const publish = checked.kind === "publish";
  const number = publish ? checked.expectedActivation + 1 : checked.release;
  const settings = checked.changes.filter((c) => c.kind === "setting");
  const isSite = (c: ReleaseDifference) =>
    ["page", "product", "productVersion", "category"].includes(c.kind);
  const site = checked.changes.filter(isSite);
  const rest = checked.changes.filter((c) => c.kind !== "setting" && !isSite(c));
  const own = checked.selfApproval === "refused";
  const ownerOnly = checked.isOwner ? [] : checked.ownerParts;
  const isEmptied = checked.ownerParts.includes("no_pages");
  const isStopped = checked.findings.some(({ level }) => level === "stop");
  const blocked = own || isStopped || ownerOnly.length > 0;
  const self = checked.selfApproval === "allowed";
  const nothing = publish ? "Nothing has been published." : "Nothing has changed.";
  const after = publish ? "After publishing" : "After going back";

  const recheck = () => {
    void again.run<Preview>({
      request: {
        method: "POST",
        path: "releases/preview",
        body: publish ? { ...checked.selection } : { toActivation: checked.toActivation },
      },
      onSuccess: (preview) => onChecked({ ...checked, ...preview }),
    });
  };

  const title = publish
    ? `Publish ${plural(checked.names.length, "change")}?`
    : `Go back to release ${number}?`;
  const button = publish
    ? self
      ? `Approve and publish release ${number}`
      : `Publish release ${number}`
    : `Go back to release ${number}`;

  return (
    <>
      <div ref={top} tabIndex={-1}>
        <PageTitle>{`Check release ${number}`}</PageTitle>
      </div>
      {refused ? (
        <Notice
          ref={warning}
          role="alert"
          type={refused.code === "stale" ? "warning" : "error"}
          title={
            refused.code === "stale"
              ? "This is no longer what you checked"
              : refused.code === "invalid_transition"
                ? `Release ${number} can't be used again`
                : "These settings don't fit together"
          }
          action={
            refused.code === "stale" ? (
              <Button kind="main" busy={again.running} busyText="Checking…" onClick={recheck}>
                Check again
              </Button>
            ) : null
          }
        >
          {refused.code === "stale"
            ? `Something was changed after you checked it. ${nothing} Check the result again.`
            : refused.code === "invalid_transition"
              ? "It contains something that has been retired since. Choose another release, or publish a new one."
              : `${releaseProblems(refused)} ${nothing}`}
        </Notice>
      ) : null}
      <ProblemNotice action={again} />

      {settings.length ? (
        <ChangeList changes={settings} afterTitle={after} />
      ) : (
        <p>No setting changes.</p>
      )}
      {site.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Pages and products</h2>
          <ChangeList changes={site} afterTitle={after} />
        </section>
      ) : null}
      <Findings findings={checked.findings} />
      {ownerOnly.length ? (
        <Notice type="warning" title="Only the owner can do this">
          It changes {ownerOnly.map((part) => OWNER_PART_NAMES[part]).join(", ")}.
          {publish ? " Take that out of the selection to publish the rest." : null}
        </Notice>
      ) : null}
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">
          Feature controls, languages and providers in this release
        </h2>
        {rest.length ? <ChangeList changes={rest} afterTitle={after} /> : <p>No differences.</p>}
      </section>
      {publish ? null : (
        <Notice title="Switches still apply">Anything turned off since then stays off.</Notice>
      )}
      {own && publish ? (
        <Notice
          type="warning"
          title={
            checked.anotherPublisher
              ? "Someone else has to publish this"
              : "You can't publish your own change"
          }
        >
          {checked.anotherPublisher
            ? `${checked.own.length ? `You saved ${checked.own.join(", ")}.` : "You made this product version."} Another owner or administrator needs to check it.`
            : "Ask the owner to publish it, or to add another administrator."}
          {checked.others ? " Take it out of the selection to publish the rest." : null}
        </Notice>
      ) : null}
      {self ? (
        <Notice type="warning" title="You are approving your own work">
          Nobody else can publish right now. Activity will show that you approved it yourself.
        </Notice>
      ) : null}
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center">Technical details</summary>
        <p className="text-sm break-all">Checksum {checked.checksum}</p>
        <p className="text-sm">Expected activation {checked.expectedActivation}</p>
      </details>
      <div className="flex flex-col gap-2 sm:flex-row">
        {blocked || refused ? null : (
          <Button kind="main" onClick={() => setConfirm(true)}>
            {publish ? `Publish release ${number}` : `Go back to release ${number}`}
          </Button>
        )}
        <Button onClick={onChange}>{publish ? "Change selection" : "Back to history"}</Button>
      </div>

      {confirm ? (
        <ActionDialog<{ releaseNumber: number | null }>
          title={title}
          confirm={button}
          needsCode
          ready={publish || !isEmptied || acceptsEmpty}
          request={{
            method: "POST",
            path: publish ? "releases/publish" : "releases/rollback",
            body: {
              ...(publish
                ? checked.selection
                : {
                    toActivation: checked.toActivation,
                    ...(isEmptied ? { acceptNoPages: acceptsEmpty } : {}),
                  }),
              approvedChecksum: checked.checksum,
              expectedActivation: checked.expectedActivation,
            },
            keyed: true,
          }}
          onClose={() => setConfirm(false)}
          onProblem={(problem) => {
            if (!["stale", "invalid_transition", "config_invalid"].includes(problem.code)) {
              return false;
            }
            setConfirm(false);
            setRefused(problem);
            return true;
          }}
          onSuccess={(result) => {
            const release = result.releaseNumber ?? number;
            toast(publish ? `Release ${release} published` : `Went back to release ${release}`);
            setConfirm(false);
            onDone();
            router.push("/admin/releases?view=history");
          }}
        >
          {publish ? (
            <>
              <p>
                {current === null
                  ? "This is the first release. The website starts using it straight away."
                  : `Release ${number} replaces release ${current} on the website straight away. You can go back to release ${current} later.`}
              </p>
              <p>Changes: {checked.names.join(", ")}.</p>
              {self && me ? <p>You are approving your own work. Activity will show this.</p> : null}
            </>
          ) : (
            <>
              <p>
                Release {number} replaces release {current} on the website straight away. Release{" "}
                {current} stays in the history. Anything turned off since then stays off.
              </p>
              {isEmptied ? (
                <Check
                  label="Empty the website"
                  hint="This release has no pages. Visitors see an empty website, and nobody can order or open a new account."
                  checked={acceptsEmpty}
                  onChange={(e) => setAcceptsEmpty(e.target.checked)}
                />
              ) : null}
            </>
          )}
        </ActionDialog>
      ) : null}
    </>
  );
}

function History({
  current,
  onChecked,
}: {
  current: number | null;
  onChecked: (checked: Checked) => void;
}) {
  const { can, me } = useConsole();
  const first = useLoad<{ releases: Entry[]; nextBefore: number | null }>("releases");
  const [older, setOlder] = useState<Entry[]>([]);
  const [next, setNext] = useState<number | null | undefined>(undefined);
  const more = useAction();
  const action = useAction();
  const [chosen, setChosen] = useState<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  const goBack = (entry: Entry) => {
    setChosen(entry.activation);
    void action.run<Preview>({
      request: {
        method: "POST",
        path: "releases/preview",
        body: { toActivation: entry.activation },
      },
      onSuccess: (preview) =>
        onChecked({
          ...preview,
          kind: "rollback",
          toActivation: entry.activation,
          release: entry.releaseNumber!,
        }),
    });
  };

  return (
    <>
      <h2 ref={heading} tabIndex={-1} className="sr-only">
        History
      </h2>
      <ProblemNotice
        action={action}
        title={
          action.problem?.code === "invalid_transition"
            ? "That release can't be used again"
            : undefined
        }
      />
      <Loaded load={first}>
        {(page) => {
          const entries = [...page.releases, ...older];
          const before = next === undefined ? page.nextBefore : next;
          const live = entries.find((e) => e.kind !== "retire" && e.releaseNumber === current);
          const seen = new Set<number>();
          if (!entries.length) {
            return (
              <div>
                <p className="font-semibold">Nothing has been published yet</p>
                <p>New orders are refused until the first release is published.</p>
              </div>
            );
          }
          return (
            <>
              <ul className="divide-y divide-border">
                {entries.map((entry) => {
                  const release = entry.releaseNumber;
                  const offer =
                    entry.kind !== "retire" &&
                    release !== null &&
                    release !== current &&
                    !seen.has(release);
                  if (entry.kind !== "retire" && release !== null) seen.add(release);
                  return (
                    <li
                      key={entry.activation}
                      className="grid gap-1 py-4 lg:grid-cols-[1fr_180px_180px_220px] lg:items-center lg:gap-4"
                    >
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        {entry.kind === "publish"
                          ? `Release ${release} published`
                          : entry.kind === "rollback"
                            ? `Went back to release ${release}`
                            : entry.retiredKey
                              ? `Retired version ${entry.retiredVersion} of ${settingName(entry.retiredKey)}`
                              : "Retired a version"}
                        {entry === live ? <StatusLabel status="live" /> : null}
                      </p>
                      <p>{entry.actorName}</p>
                      <p>
                        <Time iso={entry.at} />
                      </p>
                      <div>
                        {offer && can("config.publish") && me ? (
                          <Button
                            busy={action.running && chosen === entry.activation}
                            busyText="Checking…"
                            onClick={() => goBack(entry)}
                          >
                            Go back to release {release}
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <ProblemNotice action={more} />
              {before !== null ? (
                <Button
                  className="self-start"
                  busy={more.running}
                  onClick={() =>
                    void more.run<{ releases: Entry[]; nextBefore: number | null }>({
                      request: { method: "GET", path: `releases?before=${before}` },
                      onSuccess: (answer) => {
                        setOlder((now) => [...now, ...answer.releases]);
                        setNext(answer.nextBefore);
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
    </>
  );
}
