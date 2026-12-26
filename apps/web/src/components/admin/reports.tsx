"use client";

/** Saved reports: the list, one report with what the checks say, and the decisions. */
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  ReportDetail,
  ReportEntry,
  ReportList,
  ReportReason,
  ReportVersion,
} from "@arthaveda/admin/contract";
import type { Problem } from "@/lib/admin-client";
import { codeText, formatTime } from "@/lib/admin-text";
import { fileSize } from "@/lib/report-text";
import { ReportBody } from "@/components/report/report-body";
import { cn } from "@/lib/utils";
import { ActionDialog } from "./action";
import { PageTitle, useConsole } from "./console";
import { Loaded, byLine, useLoad } from "./load";
import { Button, Field, Notice, Time, buttonClass } from "./ui";

const LANGUAGES: Record<string, string> = { en: "English", hi: "Hindi" };
const languageName = (code: string) => LANGUAGES[code] ?? code;

const VERSION_STATES: Record<ReportVersion["state"], string> = {
  waiting: "Waiting",
  approved: "Approved, not yet delivered",
  delivered: "Delivered",
  kept_back: "Kept back",
  replaced: "Replaced by a newer version",
};

const day = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(
    new Date(iso),
  );
const rupeesOfMicros = (micros: number) =>
  `₹${(micros / 1_000_000).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const linkClass =
  "inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4";

function ClosesOn({ iso, now }: { iso: string; now: number }) {
  const isSoon = Date.parse(iso) - now < WEEK_MS;
  return (
    <span className={cn("tabular-nums", isSoon && "font-semibold text-warning")}>
      {day(iso)}
      {isSoon ? " (less than 7 days left)" : ""}
    </span>
  );
}

const MadeUp = ({ order }: { order: ReportEntry }) =>
  order.isMadeUp ? <span className="text-sm text-muted-foreground">Made-up order</span> : null;

const reasonText = (order: ReportEntry) =>
  order.reason?.meaning ??
  (order.state === "delivered" ? "Delivered" : "Approved, not yet delivered");

export function ReportsScreen() {
  const load = useLoad<ReportList>("reports");
  return (
    <>
      <PageTitle>Reports</PageTitle>
      <Loaded load={load}>{(data) => <Lists data={data} />}</Loaded>
    </>
  );
}

function Lists({ data }: { data: ReportList }) {
  // Read once, so the marks do not move while the page is open.
  const [now] = useState(() => Date.now());
  return (
    <>
      <section aria-labelledby="waiting-title" className="flex flex-col gap-3">
        <h2 id="waiting-title" className="text-xl font-semibold">
          Waiting for you
        </h2>
        {data.waiting.length ? (
          <Entries entries={data.waiting} now={now} waiting />
        ) : (
          <p>No report is waiting for you.</p>
        )}
        {data.isCut ? (
          <p>More orders are waiting than are shown here. The next ones come after these.</p>
        ) : null}
      </section>
      {data.others.length ? (
        <section aria-labelledby="others-title" className="flex flex-col gap-3">
          <h2 id="others-title" className="text-xl font-semibold">
            Approved and delivered
          </h2>
          <Entries entries={data.others} now={now} />
        </section>
      ) : null}
    </>
  );
}

/** Cards on a phone, a table where there is room. */
function Entries({
  entries,
  now,
  waiting,
}: {
  entries: readonly ReportEntry[];
  now: number;
  waiting?: boolean;
}) {
  return (
    <>
      <ul className="flex flex-col gap-3 md:hidden">
        {entries.map((order) => (
          <li
            key={order.orderId}
            className="flex flex-col gap-1 rounded-lg border border-border p-3 wrap-anywhere"
          >
            <Link href={`/admin/reports/${order.orderId}`} className={linkClass}>
              {order.orderNumber}
            </Link>
            <p>{reasonText(order)}</p>
            <p className="text-sm text-muted-foreground">
              {waiting ? "Waiting since" : "Since"} <Time iso={order.since} />
            </p>
            {waiting ? (
              <p className="text-sm">
                Closes on <ClosesOn iso={order.closesOn} now={now} />
              </p>
            ) : null}
            <p className="text-sm text-muted-foreground">{languageName(order.language)}</p>
            <MadeUp order={order} />
          </li>
        ))}
      </ul>
      <table className="hidden w-full border-collapse text-left md:table">
        <thead>
          <tr>
            {[
              "Order",
              waiting ? "Reason" : "State",
              waiting ? "Waiting since" : "Since",
              ...(waiting ? ["Closes on"] : []),
              "Language",
            ].map((head) => (
              <th
                key={head}
                scope="col"
                className="border-b border-border py-2 pr-3 align-bottom text-sm font-semibold text-muted-foreground"
              >
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map((order) => {
            const cell = "border-b border-border py-2 pr-3 align-top";
            return (
              <tr key={order.orderId}>
                <th scope="row" className={cn(cell, "font-normal")}>
                  <Link
                    href={`/admin/reports/${order.orderId}`}
                    className={cn(linkClass, "whitespace-nowrap")}
                  >
                    {order.orderNumber}
                  </Link>
                  <span className="block">
                    <MadeUp order={order} />
                  </span>
                </th>
                <td className={cn(cell, "pt-4")}>{reasonText(order)}</td>
                <td className={cn(cell, "pt-4")}>
                  <Time iso={order.since} />
                </td>
                {waiting ? (
                  <td className={cn(cell, "pt-4")}>
                    <ClosesOn iso={order.closesOn} now={now} />
                  </td>
                ) : null}
                <td className={cn(cell, "pt-4")}>{languageName(order.language)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

export function ReportScreen({
  id,
  version,
  pdfFailed,
}: {
  id: string;
  version: string | null;
  pdfFailed: boolean;
}) {
  const load = useLoad<ReportDetail>(`reports/${id}${version ? `?version=${version}` : ""}`);
  return (
    <>
      <Link href="/admin/reports" className={cn(linkClass, "self-start")}>
        All reports
      </Link>
      {pdfFailed ? (
        <Notice type="warning" role="alert" title="The PDF could not be opened">
          Try again. If it stays like this and the report is delivered, make the PDF again.
        </Notice>
      ) : null}
      {load.data ? (
        <Detail id={id} version={version} data={load.data} reload={load.reload} />
      ) : (
        <>
          <PageTitle>Report</PageTitle>
          <Loaded load={load}>{() => null}</Loaded>
        </>
      )}
    </>
  );
}

type Asking = "approve" | "remake" | "keep" | "pdf";

/** After these the dialog closes and the page shows what is true now. */
const READ_AGAIN = [
  "unknown_outcome",
  "stale",
  "invalid_transition",
  "not_found",
  "report_blocked",
  "nothing_published",
];

function Detail({
  id,
  version,
  data,
  reload,
}: {
  id: string;
  version: string | null;
  data: ReportDetail;
  reload: () => Promise<ReportDetail | null>;
}) {
  const { can, toast } = useConsole();
  const router = useRouter();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [said, setSaid] = useState<{ title: string; body: string } | null>(null);
  const [note, setNote] = useState("");
  const [refused, setRefused] = useState(false);
  const { order, shown, may } = data;

  const ask = (what: Asking) => {
    setSaid(null);
    setNote("");
    setRefused(false);
    setAsking(what);
  };
  // An older version in the address would hide what has just been made.
  const showNewest = () => (version ? router.push(`/admin/reports/${id}`) : void reload());

  const onProblem = (problem: Problem) => {
    if (
      ["invalid_request", "config_invalid"].includes(problem.code) &&
      asking !== "remake" &&
      asking !== "pdf"
    ) {
      setRefused(true);
      return true;
    }
    if (!READ_AGAIN.includes(problem.code)) return false;
    setAsking(null);
    // A lost answer is never sent again blindly: the page is read again first.
    void reload().then((now) => {
      if (problem.code === "unknown_outcome") {
        setSaid(
          now
            ? {
                title: "We don't know if this worked",
                body: "The answer didn't arrive. The report is shown as it is now.",
              }
            : {
                title: "We don't know if this worked",
                body: "The answer didn't arrive, and the report could not be loaded. Reload the page before you decide anything.",
              },
        );
        return;
      }
      const { title, body } = codeText(problem.code);
      setSaid({ title, body });
    });
    return true;
  };

  const noteField = (
    <Field
      label="Note (optional)"
      hint="No names, dates, numbers or links."
      multiline
      maxLength={500}
      value={note}
      error={refused ? "This note can't be saved. Leave out names, numbers and links." : undefined}
      onChange={(event) => {
        setRefused(false);
        setNote(event.target.value);
      }}
    />
  );
  const decide = (decision: "approved" | "rejected") => ({
    method: "POST" as const,
    path: `reports/${id}/decide`,
    body: {
      version: shown!.revision,
      decision,
      ...(note.trim() ? { note: note.trim() } : {}),
    },
  });

  const hasActions =
    can("reviews.decide") &&
    (may.approve || may.reject || may.remakePdf || may.remakeAfter !== null);
  return (
    <>
      <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-start lg:justify-between">
        <PageTitle>{`Report for order ${order.orderNumber}`}</PageTitle>
        {hasActions ? (
          <div
            role="group"
            aria-label="Decisions"
            className="bottom-bar fixed inset-x-0 bottom-0 z-10 grid grid-cols-2 gap-2 border-t border-border bg-background px-4 py-3 lg:static lg:flex lg:flex-wrap lg:border-0 lg:p-0 [@media(height<32rem)]:static [@media(height<32rem)]:border-0 [@media(height<32rem)]:p-0"
          >
            {may.approve ? (
              <Button kind="main" className="col-span-2 min-h-12" onClick={() => ask("approve")}>
                Approve report
              </Button>
            ) : null}
            {may.remakeAfter !== null ? (
              <Button
                className={cn("min-h-12", !may.reject && "col-span-2")}
                onClick={() => ask("remake")}
              >
                New version with today&apos;s texts
              </Button>
            ) : null}
            {may.remakePdf ? (
              <Button
                className={cn("min-h-12", may.remakeAfter === null && "col-span-2")}
                onClick={() => ask("pdf")}
              >
                Make the PDF again
              </Button>
            ) : null}
            {may.reject ? (
              <Button
                className={cn("min-h-12", may.remakeAfter === null && "col-span-2")}
                onClick={() => ask("keep")}
              >
                Do not send
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <p className="text-muted-foreground">
        {languageName(order.language)}
        {order.isMadeUp ? ". Made-up order" : ""}
        {order.state === "waiting" ? (
          <>
            . Closes on <span className="tabular-nums">{day(order.closesOn)}</span>
          </>
        ) : null}
      </p>

      {said ? (
        <Notice type="warning" role="alert" title={said.title}>
          {said.body || null}
        </Notice>
      ) : null}
      <Reasons data={data} />

      <div
        className={cn(
          "flex flex-col gap-8 lg:grid lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start",
          hasActions && "max-lg:pb-44",
        )}
      >
        <div className="flex min-w-0 flex-col gap-6">
          {shown?.view ? (
            <>
              <div lang={shown.view.language} className="report flex flex-col gap-2">
                <h2 className="text-2xl font-semibold wrap-break-word">{shown.view.title}</h2>
                <p>{shown.view.opening}</p>
              </div>
              <ReportBody view={shown.view} />
            </>
          ) : shown ? (
            <p className="font-semibold">This version cannot be opened.</p>
          ) : (
            <p>This order has no report.</p>
          )}
        </div>
        <Facts id={id} data={data} />
      </div>

      {asking === "approve" ? (
        <ActionDialog
          title="Approve this report? The customer can then get it."
          confirm="Approve"
          needsCode
          request={decide("approved")}
          onClose={() => setAsking(null)}
          onProblem={onProblem}
          onSuccess={() => {
            setAsking(null);
            toast("Report approved");
            void reload();
          }}
        >
          {noteField}
        </ActionDialog>
      ) : null}
      {asking === "keep" ? (
        <ActionDialog
          title={`Keep this report back? The order closes on ${day(order.closesOn)} if nothing else happens.`}
          confirm="Keep it back"
          needsCode
          request={decide("rejected")}
          onClose={() => setAsking(null)}
          onProblem={onProblem}
          onSuccess={() => {
            setAsking(null);
            toast("Report kept back");
            void reload();
          }}
        >
          {noteField}
        </ActionDialog>
      ) : null}
      {asking === "pdf" ? (
        <ActionDialog
          title="Make the PDF again? This only helps when the file is lost or damaged. A good file is kept. No new costs."
          confirm="Make the PDF"
          needsCode
          request={{ method: "POST", path: `reports/${id}/pdf`, body: {} }}
          onClose={() => setAsking(null)}
          onProblem={onProblem}
          onSuccess={() => {
            setAsking(null);
            toast("The PDF is being made");
            void reload();
          }}
        />
      ) : null}
      {asking === "remake" && may.remakeAfter !== null ? (
        <ActionDialog<{ version: number }>
          title="Make a new version with today's texts? It waits here until you approve it. No new costs."
          confirm="Make new version"
          needsCode
          request={{
            method: "POST",
            path: `reports/${id}/remake`,
            body: { after: may.remakeAfter },
          }}
          onClose={() => setAsking(null)}
          onProblem={onProblem}
          onSuccess={({ version: made }) => {
            setAsking(null);
            toast(`Version ${made} is being made`);
            showNewest();
          }}
        />
      ) : null}
    </>
  );
}

function ReasonList({ reasons }: { reasons: readonly ReportReason[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {reasons.map((reason) => (
        <li key={reason.code}>
          {reason.meaning}
          <span className="block">{reason.next}</span>
        </li>
      ))}
    </ul>
  );
}

function Reasons({ data: { order, shown } }: { data: ReportDetail }) {
  const blocked = shown?.blocked ?? [];
  const review = shown?.review ?? [];
  return (
    <>
      {order.state === "preparing" ? (
        <Notice title="A new version is being made.">
          Nothing to decide yet. Reload the page in a few minutes.
        </Notice>
      ) : null}
      {shown && !shown.isPresent && order.state !== "preparing" ? (
        <Notice title={`You are looking at version ${shown.revision}, an older one.`} />
      ) : null}
      {blocked.length ? (
        <Notice type="error" title="Nobody can approve this report">
          <ReasonList reasons={blocked} />
        </Notice>
      ) : null}
      {review.length ? (
        <Notice title="Why a person should look">
          <ReasonList reasons={review} />
        </Notice>
      ) : null}
      {order.reason && ![...blocked, ...review].some(({ code }) => code === order.reason!.code) ? (
        <Notice title="Why the order waits">
          <ReasonList reasons={[order.reason]} />
        </Notice>
      ) : null}
    </>
  );
}

function Facts({ id, data: { shown, versions, decisions } }: { id: string; data: ReportDetail }) {
  const others = versions.filter((v) => v.revision !== shown?.revision);
  const facts = shown
    ? ([
        ["Version", `${shown.revision}. ${VERSION_STATES[shown.state]}`],
        ["Created", shown.createdAt ? formatTime(shown.createdAt) : "Not known"],
        ["Statements", String(shown.statements)],
        ["Cost", rupeesOfMicros(shown.costMicros)],
        ["Paid calls", String(shown.calls)],
        ["Release of texts", String(shown.textsRelease ?? "Not known")],
        ["Version of chapters", String(shown.chaptersVersion ?? "Not known")],
        [
          "PDF",
          shown.isPdfBeingMade
            ? "Being made"
            : shown.pdf
              ? `${shown.pdf.pages} pages, ${fileSize(shown.pdf.sizeBytes)}`
              : "None",
        ],
      ] as const)
    : [];
  return (
    <aside aria-label="About this report" className="flex min-w-0 flex-col gap-5 wrap-anywhere">
      {facts.length ? (
        <dl className="flex flex-col gap-2">
          {facts.map(([name, value]) => (
            <div key={name}>
              <dt className="text-sm font-semibold text-muted-foreground">{name}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {shown?.pdf ? (
        // The server sends the file, or comes back to this page.
        <a
          href={`/api/admin/reports/${id}/pdf?version=${shown.revision}`}
          className={cn(buttonClass("secondary"), "self-start")}
        >
          Open the PDF
        </a>
      ) : null}
      {others.length ? (
        <div>
          <h2 className="font-semibold">Other versions</h2>
          <ul>
            {others.map((v) => (
              <li key={v.revision}>
                <Link
                  href={`/admin/reports/${id}?version=${v.revision}`}
                  className={cn(buttonClass("link"), "justify-start")}
                >
                  Version {v.revision}
                </Link>{" "}
                <span className="text-sm text-muted-foreground">{VERSION_STATES[v.state]}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <h2 className="font-semibold">Decisions</h2>
        {decisions.length ? (
          <ul className="flex flex-col gap-2">
            {decisions.map((d) => (
              <li key={`${d.revision}-${d.at}`}>
                {d.decision === "approved" ? "Approved" : "Kept back"}, version {d.revision}
                {byLine(d.by)}
                <span className="block text-sm text-muted-foreground">
                  <Time iso={d.at} />
                </span>
                {d.note ? <span className="block">Note: {d.note}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p>None so far.</p>
        )}
      </div>
    </aside>
  );
}
