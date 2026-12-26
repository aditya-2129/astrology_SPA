"use client";

/**
 * The frame of the signed-in admin area: navigation, who is signed in, session warnings, unsaved
 * work and success messages. Nothing here protects anything: every page and route has its guard.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Menu } from "lucide-react";
import type { Me } from "@arthaveda/admin/contract";
import { adminFetch } from "@/lib/admin-client";
import { formatTime, roleNames } from "@/lib/admin-text";
import { cn } from "@/lib/utils";
import { Blocked, PageTitle, SimulatedStrip, SkipLink, signOut, type BlockedKind } from "./frame";
import { Button, CodeField, Dialog, Notice, buttonClass } from "./ui";

interface Console {
  readonly me: Me;
  readonly can: (capability: string) => boolean;
  /** Success only. */
  readonly toast: (text: string) => void;
  readonly setFreshUntil: (iso: string) => void;
  readonly setRecoveryCodesMissing: (missing: boolean) => void;
  /** A form says what it would lose. Null when it is saved. */
  readonly setUnsaved: (id: string, what: string | null) => void;
  readonly hasUnsaved: () => boolean;
  /** Keeps the page and waits for a new sign-in. False when the person closes it. */
  readonly reauth: () => Promise<boolean>;
}

const Context = createContext<Console | null>(null);
/** Null on the sign-in pages. */
export const useOptionalConsole = () => useContext(Context);

export function useConsole(): Console {
  const value = useContext(Context);
  if (!value) throw new Error("No admin console");
  return value;
}

const LINKS = [
  ["/admin", "Overview", "overview.read"],
  ["/admin/settings", "Settings", "config.read"],
  ["/admin/pages", "Pages", "config.read"],
  ["/admin/products", "Products", "catalogue.manage"],
  ["/admin/releases", "Releases", "config.read"],
  ["/admin/content", "Content", "config.read"],
  ["/admin/reports", "Reports", "reviews.read"],
  ["/admin/flags", "Feature controls", "config.read"],
  ["/admin/languages", "Languages", "config.read"],
  ["/admin/providers", "Providers", "config.read"],
  ["/admin/members", "Members", "members.read"],
  ["/admin/activity", "Activity", "audit.read"],
  ["/admin/account", "My account", "account.self"],
] as const;

function NavLinks({ me, onPick }: { me: Me; onPick?: () => void }) {
  const path = usePathname();
  return (
    <ul className="flex flex-col gap-1">
      {LINKS.filter(([, , capability]) => me.capabilities.includes(capability)).map(
        ([href, label]) => {
          const current = href === "/admin" ? path === href : path.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                onClick={onPick}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex min-h-12 items-center rounded-lg border-l-3 px-3",
                  current
                    ? "border-primary bg-primary-soft font-semibold text-primary"
                    : "border-transparent hover:bg-surface",
                )}
              >
                {label}
              </Link>
            </li>
          );
        },
      )}
    </ul>
  );
}

const TOUCH_EVERY_MS = 5 * 60 * 1000;

export function ConsoleShell({ simulated, children }: { simulated: boolean; children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [blocked, setBlocked] = useState<BlockedKind | null>(null);
  const [slow, setSlow] = useState(false);
  const [menu, setMenu] = useState(false);
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);
  const [held, setHeld] = useState(false);
  const [online, setOnline] = useState<"online" | "offline" | "back">("online");
  const [warning, setWarning] = useState<"idle" | "absolute" | null>(null);
  const [leaving, setLeaving] = useState<{ what: string; go: () => void; out: boolean } | null>(
    null,
  );
  const [signOutFailed, setSignOutFailed] = useState(false);
  const [enterCode, setEnterCode] = useState(false);
  const [expired, setExpired] = useState<{ done: (ok: boolean) => void } | null>(null);
  const [unsavedCount, setUnsavedCount] = useState(0);
  const [unsaved] = useState(() => new Map<string, string>());
  const meRef = useRef<Me | null>(null);
  useEffect(() => {
    meRef.current = me;
  }, [me]);

  useEffect(() => {
    let alive = true;
    const slowTimer = setTimeout(() => setSlow(true), 10_000);
    void adminFetch<Me>("GET", "me").then((answer) => {
      if (!alive) return;
      clearTimeout(slowTimer);
      if (answer.ok) return setMe(answer.data);
      if (answer.code === "session_required") location.replace("/admin/sign-in?reason=expired");
      else if (answer.code === "mfa_required") location.replace("/admin/verify");
      else if (answer.code === "forbidden") setBlocked("no-role");
      else if (answer.code === "admin_unavailable") setBlocked("not-configured");
      else setBlocked("unavailable");
    });
    // A page kept by the back button is loaded again, so the server decides what it shows.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    addEventListener("pageshow", restored);
    return () => {
      alive = false;
      clearTimeout(slowTimer);
      removeEventListener("pageshow", restored);
    };
  }, []);

  useEffect(() => {
    let back: ReturnType<typeof setTimeout>;
    const down = () => setOnline("offline");
    const up = () => {
      setOnline("back");
      back = setTimeout(() => setOnline("online"), 5000);
    };
    addEventListener("offline", down);
    addEventListener("online", up);
    return () => {
      clearTimeout(back);
      removeEventListener("offline", down);
      removeEventListener("online", up);
    };
  }, []);

  useEffect(() => {
    if (!toast || held) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast, held]);

  // Only real input extends the session, at most once every 5 minutes.
  const lastTouch = useRef(0);
  const touch = useCallback(async () => {
    lastTouch.current = Date.now();
    const answer = await adminFetch<{ idleExpiresAt: string; absoluteExpiresAt: string }>(
      "POST",
      "session/touch",
      {},
    );
    if (!answer.ok) return;
    setMe((now) => (now ? { ...now, ...answer.data } : now));
    setWarning((now) => (now === "idle" ? null : now));
  }, []);

  useEffect(() => {
    const input = () => {
      if (meRef.current && Date.now() - lastTouch.current >= TOUCH_EVERY_MS) void touch();
    };
    addEventListener("pointerdown", input);
    addEventListener("keydown", input);
    return () => {
      removeEventListener("pointerdown", input);
      removeEventListener("keydown", input);
    };
  }, [touch]);

  const idleAt = me?.idleExpiresAt;
  const absoluteAt = me?.absoluteExpiresAt;
  useEffect(() => {
    if (!idleAt || !absoluteAt) return;
    const until = (iso: string, before: number) =>
      Math.max(0, Date.parse(iso) - before - Date.now());
    const timers = [
      setTimeout(
        async () => {
          // Another tab may have been used since.
          const answer = await adminFetch<Me>("GET", "me");
          if (!answer.ok) return;
          setMe(answer.data);
          if (Date.parse(answer.data.idleExpiresAt) - Date.now() <= 2.1 * 60_000)
            setWarning("idle");
        },
        until(idleAt, 2 * 60_000),
      ),
      setTimeout(() => setWarning("absolute"), until(absoluteAt, 10 * 60_000)),
    ];
    return () => timers.forEach(clearTimeout);
  }, [idleAt, absoluteAt]);

  // Closing, reloading or leaving the site asks first, and only while there is work to lose.
  useEffect(() => {
    if (!unsavedCount) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [unsavedCount]);

  useEffect(() => {
    const click = (event: MouseEvent) => {
      const what = [...unsaved.values()][0];
      const link = (event.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!what || !link || link.target === "_blank" || link.origin !== location.origin) return;
      const href = link.pathname + link.search;
      if (href === location.pathname + location.search || link.hash) return;
      event.preventDefault();
      event.stopPropagation();
      setMenu(false);
      setLeaving({ what, out: false, go: () => router.push(href) });
    };
    addEventListener("click", click, true);
    return () => removeEventListener("click", click, true);
  }, [router, unsaved]);

  const trySignOut = useCallback(async () => {
    setSignOutFailed(!(await signOut()));
  }, []);
  const requestSignOut = () => {
    setMenu(false);
    const what = [...unsaved.values()][0];
    if (what) setLeaving({ what, out: true, go: () => void trySignOut() });
    else void trySignOut();
  };

  const value = useMemo<Console | null>(
    () =>
      me
        ? {
            me,
            can: (capability) => me.capabilities.includes(capability),
            toast: (text) => setToast((now) => ({ text, n: (now?.n ?? 0) + 1 })),
            setFreshUntil: (freshUntil) =>
              setMe((now) => (now ? { ...now, freshUntil, via: "totp" } : now)),
            setRecoveryCodesMissing: (recoveryCodesMissing) =>
              setMe((now) => (now ? { ...now, recoveryCodesMissing } : now)),
            setUnsaved: (id, what) => {
              if (what) unsaved.set(id, what);
              else unsaved.delete(id);
              setUnsavedCount(unsaved.size);
            },
            hasUnsaved: () => unsaved.size > 0,
            reauth: () => new Promise((done) => setExpired({ done })),
          }
        : null,
    [me, unsaved],
  );

  const signOutButton = (
    <Button onClick={requestSignOut} className="w-full lg:w-auto">
      Sign out
    </Button>
  );

  return (
    <>
      <SkipLink />
      {simulated ? <SimulatedStrip /> : null}
      <header className="flex min-h-14 items-center justify-between gap-3 border-b border-border px-4 py-1 md:px-8">
        <p className="font-semibold">ArthaVeda admin</p>
        {me ? (
          <>
            <div className="hidden items-center gap-3 lg:flex">
              <p className="text-sm wrap-anywhere">
                {me.displayName}, {roleNames(me.roles)}
              </p>
              {signOutButton}
            </div>
            <Button className="lg:hidden" onClick={() => setMenu(true)} aria-haspopup="dialog">
              <Menu size={18} aria-hidden />
              Menu
            </Button>
          </>
        ) : null}
      </header>
      <div className="flex">
        {me ? (
          <nav
            aria-label="Admin"
            className="hidden w-58 shrink-0 border-r border-border p-2 lg:block"
          >
            <NavLinks me={me} />
          </nav>
        ) : null}
        <main id="content" className="w-full max-w-250 min-w-0 px-4 py-6 md:px-8 lg:px-10">
          <div className="flex flex-col gap-6">
            {online !== "online" ? (
              online === "offline" ? (
                <Notice type="warning" title="You are offline" role="status">
                  What you entered is still here. It is not saved yet.
                </Notice>
              ) : (
                <Notice title="You are online again. Save your work." role="status" />
              )
            ) : null}
            {signOutFailed ? (
              <Notice type="error" title="We couldn't reach the server" role="alert">
                You may still be signed in on this device. Try again before you leave it.
              </Notice>
            ) : null}
            {warning && me ? (
              warning === "idle" ? (
                <Notice
                  type="warning"
                  title="You will be signed out in 2 minutes"
                  role="status"
                  action={<Button onClick={() => void touch()}>Stay signed in</Button>}
                >
                  Press the button to continue working.
                </Notice>
              ) : (
                <Notice
                  type="warning"
                  title={`Your session ends at ${formatTime(me.absoluteExpiresAt)}`}
                  role="status"
                >
                  Save your work. You will need to sign in again.
                </Notice>
              )
            ) : null}
            {me?.via === "recovery" ? (
              <Notice
                type="warning"
                title="You signed in with a recovery code"
                action={
                  <>
                    <Button onClick={() => setEnterCode(true)}>Enter a code</Button>
                    <Link href="/admin/account#authenticator" className={buttonClass("link")}>
                      I lost my phone
                    </Link>
                  </>
                }
              >
                You can work as usual, but publishing, turning things on and changing members need a
                code from your authenticator app.
              </Notice>
            ) : null}
            {blocked ? (
              <Blocked kind={blocked} />
            ) : value ? (
              <Context.Provider value={value}>{children}</Context.Provider>
            ) : (
              <div className="flex flex-col gap-3" role="status">
                {[0, 1, 2].map((n) => (
                  <div key={n} className="h-16 rounded-lg bg-surface" />
                ))}
                <span className="sr-only">Loading</span>
                {slow ? <p>This is taking longer than usual.</p> : null}
              </div>
            )}
          </div>
        </main>
      </div>
      {/* One live region, present before it is filled. */}
      <div
        role="status"
        className="toasts mx-auto max-w-250 px-4 pb-6 md:px-8"
        onMouseEnter={() => setHeld(true)}
        onMouseLeave={() => setHeld(false)}
      >
        {toast ? (
          <p
            key={toast.n}
            className="w-fit rounded-lg border border-success bg-success-soft px-4 py-2 font-semibold text-success"
          >
            {toast.text}
          </p>
        ) : null}
      </div>

      {menu && me ? (
        <Dialog title={me.displayName} side onClose={() => setMenu(false)}>
          <p className="-mt-3 text-muted-foreground">{roleNames(me.roles)}</p>
          <nav aria-label="Admin">
            <NavLinks me={me} onPick={() => setMenu(false)} key={path} />
          </nav>
          {signOutButton}
          <Button onClick={() => setMenu(false)}>Close menu</Button>
        </Dialog>
      ) : null}
      {leaving ? (
        <Dialog
          title={leaving.out ? "Sign out without saving?" : "Leave without saving?"}
          onClose={() => setLeaving(null)}
          buttons={
            <>
              <Button
                kind="danger"
                onClick={() => {
                  unsaved.clear();
                  setUnsavedCount(0);
                  setLeaving(null);
                  leaving.go();
                }}
              >
                {leaving.out ? "Sign out" : "Leave"}
              </Button>
              <Button onClick={() => setLeaving(null)}>Stay here</Button>
            </>
          }
        >
          <p>
            {leaving.out
              ? `${leaving.what} has changes that are not saved. They will be lost.`
              : `Your changes to ${leaving.what} will be lost.`}
          </p>
        </Dialog>
      ) : null}
      {enterCode && value ? (
        <EnterCodeDialog
          onClose={() => setEnterCode(false)}
          onDone={(freshUntil) => {
            setEnterCode(false);
            value.setFreshUntil(freshUntil);
          }}
        />
      ) : null}
      {expired && me ? (
        <ExpiredDialog
          me={me}
          onMe={setMe}
          onResult={(ok) => {
            expired.done(ok);
            setExpired(null);
          }}
        />
      ) : null}
    </>
  );
}

function EnterCodeDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (freshUntil: string) => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const submit = async () => {
    if (!/^\d{6}$/.test(code)) return setError("Enter all 6 digits.");
    setBusy(true);
    const answer = await adminFetch<{ freshUntil: string }>("POST", "session/confirm", { code });
    setBusy(false);
    setCode("");
    if (answer.ok) return onDone(answer.data.freshUntil);
    if (answer.code === "session_required")
      return location.replace("/admin/sign-in?reason=expired");
    setError(
      answer.code === "code_invalid"
        ? "That code is not correct. Wait for a new code in the app, then enter it."
        : "That didn't work. Try again in a moment.",
    );
  };
  return (
    <Dialog
      title="Enter a code"
      busy={busy}
      onClose={onClose}
      buttons={
        <>
          <Button
            kind="main"
            type="submit"
            busy={busy}
            busyText="Checking…"
            onClick={() => void submit()}
          >
            Continue
          </Button>
          <Button onClick={() => !busy && onClose()}>Cancel</Button>
        </>
      }
    >
      <CodeField
        data-first
        label="6-digit code from your authenticator app"
        value={code}
        onValue={setCode}
        error={error}
      />
    </Dialog>
  );
}

/** The page behind keeps everything that was typed. */
function ExpiredDialog({
  me,
  onMe,
  onResult,
}: {
  me: Me;
  onMe: (me: Me) => void;
  onResult: (ok: boolean) => void;
}) {
  const [opened, setOpened] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    const answer = await adminFetch<Me>("GET", "me");
    setBusy(false);
    if (!answer.ok) return setMessage("You are not signed in yet.");
    if (answer.data.userId !== me.userId) {
      return setMessage(
        `You are signed in as ${answer.data.displayName}. This text was written by ${me.displayName}. Sign in with that account, or copy the text.`,
      );
    }
    onMe(answer.data);
    onResult(true);
  };
  return (
    <Dialog
      title="Sign in to save your work"
      busy={busy}
      onClose={() => onResult(false)}
      buttons={
        <>
          <Button
            kind={opened ? "secondary" : "main"}
            onClick={() => {
              setOpened(true);
              window.open("/admin/sign-in", "_blank", "noopener");
            }}
          >
            Sign in in a new tab
          </Button>
          {opened ? (
            <Button kind="main" busy={busy} busyText="Checking…" onClick={() => void check()}>
              I&apos;m signed in, save now
            </Button>
          ) : null}
          <Button kind="link" onClick={() => onResult(false)}>
            Close
          </Button>
        </>
      }
    >
      <p>
        Your session has ended. What you entered is still on this page. Sign in in a new tab, then
        come back here.
      </p>
      <p role="status" className="font-semibold">
        {message}
      </p>
    </Dialog>
  );
}

/** A read-only line under a title. */
export function ReadOnlyLine() {
  return (
    <p className="text-muted-foreground">
      You can look at this page. An owner or administrator can change it.
    </p>
  );
}

export function Denied() {
  const { me } = useConsole();
  return <Blocked kind="denied" role={roleNames(me.roles)} />;
}

export { PageTitle };
