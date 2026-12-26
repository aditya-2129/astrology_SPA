/** What a signed-in customer sees and does. Every change is guarded by the account's `rev`. */
import {
  BROWSER_SECONDS,
  MAX_ACCOUNT_ORDERS,
  MAX_BROWSERS,
  NUMBER_CHANGE_WAIT_SECONDS,
  addSecondsIso,
  cleanRecoveryCode,
  isValidRowId,
  numberEnding,
  pageLanguage,
  rowIdFrom,
  type AuditAction,
} from "@arthaveda/core";
import {
  customerPdf,
  customerReport,
  hasReport,
  heldOrder,
  noticeForWithdrawal,
  productNames,
  stageOf,
  type CustomerReport,
} from "@arthaveda/checkout";
import {
  accountOrderId,
  createAccessOp,
  createAuditRepository,
  endAccessOp,
  eraseAccountOps,
  isLive,
  linkedOrders,
  lostRace,
  openAccess,
  removeLinkOps,
  rowToOrder,
  unchanged,
  update,
  type Row,
  type RowOperation,
} from "@arthaveda/database";
import type { AccountOrder, AccountView, SignInView } from "../contract.ts";
import { clearCookie, readSecret, secretCookie } from "../cookies.ts";
import { AccountError } from "../errors.ts";
import {
  accessPlace,
  accountStore,
  nowIso,
  nowMs,
  recoveryCodeFrom,
  signinStore,
  type AccountRuntime,
} from "../runtime.ts";
import { browserOf, isRecent, openWith, requireSession, sessionOf } from "./access.ts";
import { startSignin, takeLimits } from "./challenge.ts";
import type { FinishContext as Context } from "./finish.ts";

type Done = Record<string, never>;

const iso = (value: unknown) => new Date(String(value)).toISOString();

export async function viewAccount(runtime: AccountRuntime, headers: Headers): Promise<AccountView> {
  const store = accountStore(runtime);
  const { access: session, account } = await requireSession(runtime, headers);
  const [access, links, browser] = await Promise.all([
    openAccess(store, account.$id),
    linkedOrders(store, account.$id),
    browserOf(runtime, headers),
  ]);
  const live = (kind: string) =>
    access.filter((row) => row.kind === kind && isLive(row, nowMs(runtime)));

  const rows = (await Promise.all(links.map((l) => store.get("orders", String(l.orderId))))).filter(
    (row): row is Row => row !== null,
  );
  const nameOf = productNames(runtime.checkout, pageLanguage(headers));
  const products = new Map(
    await Promise.all(
      [...new Set(rows.map((row) => String(row.productId)))].map(
        async (id) => [id, await nameOf(await store.get("products", id))] as const,
      ),
    ),
  );
  const orders = rows
    .map(rowToOrder)
    .map((order): AccountOrder => ({
      id: order.$id,
      orderNumber: order.orderNumber,
      product: products.get(order.productId)!,
      placedAt: iso(order.placedAt),
      status: stageOf(order.status),
      hasReport: hasReport(order, nowIso(runtime)),
    }))
    .sort((a, b) => b.placedAt.localeCompare(a.placedAt));

  const remembered = browser?.account.$id === account.$id;
  const browsers = live("browser").length;
  const [change] = live("pending_change");
  const place = { table: "customers", rowId: account.$id, column: "phoneSealed" };
  return {
    ending: numberEnding(runtime.checkout.keys.cipher.open(place, String(account.phoneSealed))),
    orders,
    sessions: live("session")
      .map((row) => ({
        label: String(row.label ?? "Browser"),
        startedAt: iso(row.startedAt),
        current: row.$id === session.$id,
      }))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    remembered,
    otherBrowsers: browsers - (remembered ? 1 : 0),
    hasRecoveryCode: live("recovery").length > 0,
    numberChangesAt: change
      ? addSecondsIso(iso(change.startedAt), NUMBER_CHANGE_WAIT_SECONDS)
      : null,
    recent: isRecent(runtime, session),
  };
}

interface Current {
  readonly session: Row;
  readonly account: Row;
  /** Not ended yet. May hold rows whose time has passed. */
  readonly access: readonly Row[];
  readonly now: string;
}

/**
 * One change to the account of this session. If anything about the account changed since it was
 * read, nothing is saved and it is read again. Null from `build` means nothing is left to do.
 */
async function change(
  context: Context,
  options: {
    readonly recent?: boolean;
    readonly action?: AuditAction;
    /** Only what adds something is counted. The ways out are never refused. */
    readonly counted?: "protect" | "link";
  },
  build: (current: Current) => Promise<readonly RowOperation[] | null>,
): Promise<Current> {
  const { runtime, headers, requestId } = context;
  const store = accountStore(runtime);
  const audit = createAuditRepository({ store, clock: runtime.checkout.clock });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { access: session, account } = await requireSession(runtime, headers, options);
    const now = nowIso(runtime);
    const current = { session, account, access: await openAccess(store, account.$id), now };
    const operations = await build(current);
    if (!operations) return current;
    if (options.counted && attempt === 0) await takeLimits(runtime, options.counted, account.$id);
    try {
      await store.commit([
        ...operations,
        ...(options.action
          ? [
              audit.appendOp({
                actorType: "customer",
                actorId: account.$id,
                actionCode: options.action,
                resourceType: "customer",
                resourceId: account.$id,
                outcome: "success",
                requestId,
              }),
            ]
          : []),
      ]);
      return current;
    } catch (error) {
      if (!lostRace(error)) throw error;
    }
  }
  throw new AccountError("unknown_outcome");
}

const guard = (current: Current) => unchanged("customers", current.account);
const ending = (current: Current, rows: readonly Row[]) =>
  rows.map((row) => endAccessOp(row, current.now));

/** Works also when the session has already ended. */
export async function signOut(
  context: Context,
  input: { readonly scope: "here" | "everywhere"; readonly forget: boolean },
): Promise<Done> {
  const { runtime, headers, setCookie } = context;
  try {
    const everywhere = input.scope === "everywhere";
    await change(
      context,
      everywhere ? { action: "account.signed_out_everywhere" } : {},
      async (current) => [
        guard(current),
        ...ending(
          current,
          everywhere ? current.access.filter((row) => row.kind === "session") : [current.session],
        ),
      ],
    );
  } catch (error) {
    if (!(error instanceof AccountError) || error.code !== "signed_out") throw error;
  }
  if (readSecret(runtime, headers, "account")) setCookie(clearCookie(runtime, "account"));
  // Last, so that a browser that cannot be forgotten right now is signed out all the same.
  if (input.forget) await forgetThis(context);
  return {};
}

/** Needs only this browser's own secret, so it also works after signing out. */
async function forgetThis({ runtime, headers, setCookie }: Context): Promise<void> {
  const store = accountStore(runtime);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const browser = await browserOf(runtime, headers);
    if (!browser) {
      setCookie(clearCookie(runtime, "browser"));
      return;
    }
    try {
      await store.commit([
        unchanged("customers", browser.account),
        endAccessOp(browser.access, nowIso(runtime)),
      ]);
      setCookie(clearCookie(runtime, "browser"));
      return;
    } catch (error) {
      if (!lostRace(error)) throw error;
    }
  }
  throw new AccountError("unknown_outcome");
}

export async function forgetBrowser(context: Context, scope: "this" | "others"): Promise<Done> {
  if (scope === "this") {
    await forgetThis(context);
    return {};
  }
  await change(context, { recent: true, action: "account.browsers_forgotten" }, async (current) => {
    const own = await browserOf(context.runtime, context.headers);
    const others = current.access.filter(
      (row) => row.kind === "browser" && row.$id !== own?.access.$id,
    );
    return others.length === 0 ? null : [guard(current), ...ending(current, others)];
  });
  return {};
}

export async function rememberBrowser(context: Context): Promise<Done> {
  const { runtime, headers, setCookie } = context;
  const earlier = await browserOf(runtime, headers);
  const secret = runtime.checkout.ids.randomHex(32);
  const { rowId, secretHash } = accessPlace(runtime, "browser", secret);
  const { account } = await change(
    context,
    { recent: true, counted: "protect", action: "account.browser_remembered" },
    async (current) => {
      const { session, access, now } = current;
      const others = access
        .filter((row) => row.kind === "browser" && row.$id !== earlier?.access.$id)
        .sort((a, b) => Date.parse(String(b.startedAt)) - Date.parse(String(a.startedAt)));
      const replaced = access.filter((row) => row.$id === earlier?.access.$id);
      const sender = session.senderLookup;
      return [
        guard(current),
        ...ending(current, [...replaced, ...others.slice(MAX_BROWSERS - 1)]),
        createAccessOp(rowId, {
          kind: "browser",
          accountId: current.account.$id,
          secretHash,
          ...(typeof sender === "string" ? { senderLookup: sender } : {}),
          ...(typeof session.label === "string" ? { label: session.label } : {}),
          startedAt: now,
          expiresAt: addSecondsIso(now, BROWSER_SECONDS),
        }),
      ];
    },
  );
  // A browser remembers one account. The other account keeps its recovery code.
  if (earlier && earlier.account.$id !== account.$id) await forgetThis(context);
  setCookie(secretCookie(runtime, "browser", secret));
  return {};
}

/** The old code ends, and with it a change that someone started with it. */
export async function newRecoveryCode(context: Context): Promise<{ readonly code: string }> {
  const { runtime } = context;
  const code = recoveryCodeFrom(runtime.checkout.ids.randomHex(32));
  const { rowId, secretHash } = accessPlace(runtime, "recovery", code);
  await change(
    context,
    { recent: true, counted: "protect", action: "account.recovery_code_replaced" },
    async (current) => [
      guard(current),
      ...ending(
        current,
        current.access.filter((row) => row.kind === "recovery" || row.kind === "pending_change"),
      ),
      createAccessOp(rowId, {
        kind: "recovery",
        accountId: current.account.$id,
        secretHash,
        startedAt: current.now,
      }),
    ],
  );
  return { code };
}

/**
 * Whoever asked for the change knows the recovery code, so that ends as well. A new code needs a
 * recent sign-in, which may not be possible any more afterwards. So that comes first, and doing it
 * with the code stops the change too. `withoutCode` stops it for someone who cannot do that.
 */
export async function stopNumberChange(
  context: Context,
  input: { readonly withoutCode: boolean },
): Promise<Done> {
  const options = { recent: !input.withoutCode, action: "account.number_change_stopped" } as const;
  await change(context, options, async (current) => {
    const waiting = current.access.filter((row) => row.kind === "pending_change");
    if (waiting.length === 0) return null;
    const codes = current.access.filter((row) => row.kind === "recovery");
    return [guard(current), ...ending(current, [...waiting, ...codes])];
  });
  return {};
}

export async function startNumberChange(
  context: Context,
  input: { readonly phone: string; readonly code: string },
): Promise<SignInView> {
  const { runtime, headers, setCookie } = context;
  const store = signinStore(runtime);
  const { account } = await requireSession(runtime, headers, { recent: true });
  await takeLimits(runtime, "recovery");
  const recovery = await openWith(runtime, store, "recovery", cleanRecoveryCode(input.code));
  if (recovery?.account.$id !== account.$id) throw new AccountError("code_wrong");
  return startSignin(
    runtime,
    headers,
    {
      phone: input.phone,
      purpose: "change_number",
      accountId: account.$id,
      recoveryId: recovery.access.$id,
    },
    setCookie,
  );
}

export async function deleteAccount(context: Context): Promise<Done> {
  const { runtime, headers, setCookie } = context;
  const store = accountStore(runtime);
  // The notice of the page on which it is deleted. The one agreed to keeps its own row.
  const notice = await noticeForWithdrawal(
    runtime.checkout.store,
    "account-notice",
    pageLanguage(headers),
  );
  await change(
    context,
    { recent: true, action: "account.deleted" },
    async ({ account, access, now }) => [
      ...eraseAccountOps(account, access, await linkedOrders(store, account.$id), now),
      {
        kind: "create",
        table: "consents",
        rowId: rowIdFrom("con_", `${account.$id}:data_processing:withdrawn`),
        data: {
          subjectType: "customer",
          subjectId: account.$id,
          purpose: "data_processing",
          decision: "withdrawn",
          noticeVersion: notice.version,
          languageCode: notice.language,
          source: "web",
          decidedAt: now,
        },
      },
    ],
  );
  for (const kind of ["account", "browser", "signin"] as const) {
    setCookie(clearCookie(runtime, kind));
  }
  return {};
}

/**
 * Adds one guest order. It takes a session, the order's own access in this browser, and the same
 * number. The order keeps its own customer record and deletion date: nothing is merged.
 */
export async function linkOrder(context: Context, ref: string): Promise<Done> {
  const { runtime, headers } = context;
  const store = accountStore(runtime);
  await requireSession(runtime, headers);
  const held = await heldOrder(runtime.checkout, headers, ref);
  if (!held?.customerId) throw new AccountError("order_refused");
  const { orderId, customerId } = held;
  await change(context, { counted: "link", action: "account.order_linked" }, async (current) => {
    const { account, now } = current;
    const [guest, link] = await Promise.all([
      store.get("customers", customerId),
      store.get("account_orders", accountOrderId(orderId)),
    ]);
    const sameNumber =
      guest?.status === "provisional" &&
      typeof guest.phoneLookup === "string" &&
      guest.phoneLookup === account.phoneLookup;
    if (!sameNumber) throw new AccountError("order_refused");
    if (link?.status === "linked") {
      if (link.accountId === account.$id) return null;
      throw new AccountError("order_refused");
    }
    if ((await linkedOrders(store, account.$id)).length >= MAX_ACCOUNT_ORDERS) {
      throw new AccountError("too_many_orders");
    }
    const data = { status: "linked", accountId: account.$id, linkedAt: now };
    return [
      guard(current),
      // Fails if the guest cancels, or another account adds the order, at the same moment.
      unchanged("customers", guest),
      ...(link
        ? [unchanged("account_orders", link), update("account_orders", link.$id, data)]
        : [
            {
              kind: "create",
              table: "account_orders",
              rowId: accountOrderId(orderId),
              data: { orderId, ...data, rev: 0 },
            } as const,
          ]),
    ];
  });
  return {};
}

/**
 * An order of this account. The same refusal for an order that is not in it, belongs
 * to somebody else or does not exist.
 */
async function ownOrder(runtime: AccountRuntime, headers: Headers, orderId: string) {
  const store = accountStore(runtime);
  const { account } = await requireSession(runtime, headers);
  const link = isValidRowId(orderId)
    ? await store.get("account_orders", accountOrderId(orderId))
    : null;
  const isOwn = link?.status === "linked" && link.accountId === account.$id;
  const row = isOwn && link.orderId === orderId ? await store.get("orders", orderId) : null;
  if (!row) throw new AccountError("order_unavailable");
  return rowToOrder(row);
}

export async function accountReport(
  runtime: AccountRuntime,
  headers: Headers,
  orderId: string,
): Promise<CustomerReport> {
  const order = await ownOrder(runtime, headers, orderId);
  const report = await customerReport(runtime.checkout, order);
  if (!report) throw new AccountError("no_report");
  return report;
}

export async function accountPdf({ runtime, headers, requestId }: Context, orderId: string) {
  const order = await ownOrder(runtime, headers, orderId);
  return customerPdf(runtime.checkout, order, requestId);
}

export async function unlinkOrder(context: Context, orderId: string): Promise<Done> {
  const store = accountStore(context.runtime);
  await change(context, { action: "account.order_removed" }, async (current) => {
    const link = await store.get("account_orders", accountOrderId(orderId));
    // The same answer for an order that is not here, removed or somebody else's.
    if (link?.status !== "linked" || link.accountId !== current.account.$id) return null;
    return [guard(current), ...removeLinkOps(link)];
  });
  return {};
}

export type OrderAccountState = "none" | "can_add" | "added";

/** For the order page: whether to offer adding the order. It says nothing about the number. */
export async function orderAccountState(
  runtime: AccountRuntime,
  headers: Headers,
  ref: string,
): Promise<OrderAccountState> {
  const session = await sessionOf(runtime, headers);
  const held = session ? await heldOrder(runtime.checkout, headers, ref) : null;
  if (!session || !held) return "none";
  const link = await accountStore(runtime).get("account_orders", accountOrderId(held.orderId));
  const added = link?.status === "linked" && link.accountId === session.account.$id;
  return added ? "added" : "can_add";
}
