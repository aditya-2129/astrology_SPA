/**
 * Finishing a sign-in. The number alone only ever opens a new, empty account. An existing one
 * also needs this browser to be remembered, or the recovery code. The session is created in the
 * same transaction that uses up the challenge.
 * See docs/phase-06/implementation-plan.md sections 6 and 7.
 */
import {
  ACCOUNT_RETENTION_DAYS,
  MAX_RECOVERY_TRIES,
  MAX_SESSIONS,
  NUMBER_CHANGE_OPEN_SECONDS,
  NUMBER_CHANGE_WAIT_SECONDS,
  SESSION_SECONDS,
  addSecondsIso,
  browserLabel,
  cleanRecoveryCode,
  daysAfter,
  isStoreError,
  rowIdFrom,
  type AuditAction,
} from "@arthaveda/core";
import {
  accessRowId,
  auditRowId,
  createAccessOp,
  createAuditRepository,
  endAccessOp,
  isLive,
  lostRace,
  openAccess,
  unchanged,
  update,
  usedChallengeOps,
  type Row,
  type RowOperation,
} from "@arthaveda/database";
import { shownNoticeStillPublished } from "@arthaveda/checkout";
import type { Notice } from "@arthaveda/checkout/contract";
import type { FinishBody, FinishResult } from "../contract.ts";
import { clearCookie, secretCookie } from "../cookies.ts";
import { AccountError } from "../errors.ts";
import {
  accessPlace,
  nowIso,
  nowMs,
  phoneDigest,
  signinSecrets,
  signinStore,
  type AccountRuntime,
} from "../runtime.ts";
import { browserOf, openWith, sessionOf } from "./access.ts";
import {
  currentSignin,
  failSignin,
  isOver,
  takeLimits,
  type OpenSignin,
  type SetCookie,
} from "./challenge.ts";

export interface FinishContext {
  readonly runtime: AccountRuntime;
  readonly headers: Headers;
  readonly requestId: string;
  readonly setCookie: SetCookie;
}

/** What a finished sign-in changes, apart from the challenge and the new session. */
interface Outcome {
  readonly accountId: string;
  /** Always creates the account, or fails if it changed since it was read. */
  readonly account: readonly RowOperation[];
  readonly end: readonly Row[];
  /** Sessions that stay. Beyond the limit the oldest one ends. */
  readonly keep: readonly Row[];
  readonly newRecoveryCode: boolean;
  readonly action: AuditAction;
}

async function ready(context: FinishContext): Promise<OpenSignin> {
  const signin = await currentSignin(context.runtime, context.headers);
  const open = signin?.row.status === "verified" || signin?.row.status === "used";
  if (!signin || !open || isOver(context.runtime, signin.row)) {
    throw new AccountError("signin_ended");
  }
  return signin;
}

/** The same answer again for the browser that finished, as long as its session is valid. */
async function repeated(context: FinishContext, signin: OpenSignin): Promise<FinishResult> {
  const { runtime, setCookie } = context;
  const store = signinStore(runtime);
  const secrets = signinSecrets(signin.cookie.secret);
  const session = await openWith(runtime, store, "session", secrets.session);
  if (!session || session.account.$id !== signin.row.accountId) {
    throw new AccountError("signin_ended");
  }
  const recovery = await openWith(runtime, store, "recovery", secrets.recoveryCode);
  setCookie(secretCookie(runtime, "account", secrets.session));
  setCookie(clearCookie(runtime, "signin"));
  return recovery ? { next: "recovery_code", code: secrets.recoveryCode } : { next: "account" };
}

const usedUntil = (now: string) => daysAfter(now, ACCOUNT_RETENTION_DAYS.unusedAccount);

async function complete(
  context: FinishContext,
  first: OpenSignin,
  build: (row: Row, now: string) => Promise<Outcome>,
): Promise<FinishResult> {
  const { runtime, headers, requestId } = context;
  const store = signinStore(runtime);
  const audit = createAuditRepository({ store, clock: runtime.checkout.clock });
  const secrets = signinSecrets(first.cookie.secret);
  const previous = await sessionOf(runtime, headers, store);
  let signin = first;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt > 0) signin = await ready(context);
    if (signin.row.status === "used") return repeated(context, signin);
    const now = nowIso(runtime);
    const outcome = await build(signin.row, now);
    const { accountId } = outcome;
    const session = accessPlace(runtime, "session", secrets.session);
    const recovery = accessPlace(runtime, "recovery", secrets.recoveryCode);
    // This browser's earlier session is replaced, not kept beside the new one.
    const sessions = outcome.keep
      .filter((row) => row.kind === "session" && row.$id !== previous?.access.$id)
      .sort((a, b) => Date.parse(String(b.startedAt)) - Date.parse(String(a.startedAt)));
    const kept = new Set(sessions.slice(0, MAX_SESSIONS - 1).map((row) => row.$id));
    const surplus = outcome.keep.filter((row) => row.kind === "session" && !kept.has(row.$id));
    const sender = signin.row.senderLookup;
    try {
      await store.commit([
        ...usedChallengeOps(signin.row, accountId),
        ...outcome.account,
        ...[...outcome.end, ...surplus].map((row) => endAccessOp(row, now)),
        createAccessOp(session.rowId, {
          kind: "session",
          accountId,
          secretHash: session.secretHash,
          ...(typeof sender === "string" ? { senderLookup: sender } : {}),
          label: browserLabel(headers.get("user-agent")),
          startedAt: now,
          expiresAt: addSecondsIso(now, SESSION_SECONDS),
        }),
        ...(outcome.newRecoveryCode
          ? [
              createAccessOp(recovery.rowId, {
                kind: "recovery",
                accountId,
                secretHash: recovery.secretHash,
                startedAt: now,
              }),
            ]
          : []),
        audit.appendOp(
          {
            actorType: "customer",
            actorId: accountId,
            actionCode: outcome.action,
            resourceType: "customer",
            resourceId: accountId,
            outcome: "success",
            requestId,
          },
          auditRowId(accountId, outcome.action, signin.row.$id),
        ),
      ]);
    } catch (error) {
      // Read again: another request won, or this one was saved after all.
      if (lostRace(error) || (isStoreError(error) && error.code === "unknown_outcome")) continue;
      throw error;
    }
    if (previous && previous.account.$id !== accountId) {
      // Someone else's account was open in this browser. Its cookie is gone either way.
      await store
        .commit([unchanged("customers", previous.account), endAccessOp(previous.access, now)])
        .catch(() => undefined);
    }
    context.setCookie(secretCookie(runtime, "account", secrets.session));
    context.setCookie(clearCookie(runtime, "signin"));
    return outcome.newRecoveryCode
      ? { next: "recovery_code", code: secrets.recoveryCode }
      : { next: "account" };
  }
  throw new AccountError("unknown_outcome");
}

const signedInOps = (account: Row, now: string): RowOperation[] => [
  unchanged("customers", account),
  update("customers", account.$id, { retainUntil: usedUntil(now) }),
];

/** Rows whose time has passed end too, so that they never pile up. */
function split(runtime: AccountRuntime, access: readonly Row[]) {
  const live = access.filter((row) => isLive(row, nowMs(runtime)));
  return { live, past: access.filter((row) => !live.includes(row)) };
}

function numberOps(runtime: AccountRuntime, signin: OpenSignin, account: Row, now: string) {
  const { phone } = signin.cookie;
  const place = { table: "customers", rowId: account.$id, column: "phoneSealed" };
  return [
    unchanged("customers", account),
    update("customers", account.$id, {
      phoneSealed: runtime.checkout.keys.cipher.seal(place, phone),
      phoneLookup: phoneDigest(runtime, phone),
      phoneVerifiedAt: now,
      retainUntil: usedUntil(now),
    }),
  ];
}

/** Null when this browser is not remembered for an account with this number. */
async function rememberedAccount(context: FinishContext, row: Row) {
  const { runtime, headers } = context;
  const browser = await browserOf(runtime, headers, signinStore(runtime));
  if (!browser || browser.account.phoneLookup !== row.phoneLookup) return null;
  // The number may have a new owner: WhatsApp then has another ID for it.
  const known = browser.access.senderLookup;
  if (typeof known === "string" && known !== row.senderLookup) return null;
  return browser.account;
}

function signInRemembered(context: FinishContext, signin: OpenSignin) {
  const { runtime } = context;
  return complete(context, signin, async (row, now) => {
    const account = await rememberedAccount(context, row);
    if (!account) throw new AccountError("signin_ended");
    const { live, past } = split(runtime, await openAccess(signinStore(runtime), account.$id));
    return {
      accountId: account.$id,
      account: signedInOps(account, now),
      end: past,
      keep: live,
      newRecoveryCode: false,
      action: "account.signed_in",
    };
  });
}

function createAccount(context: FinishContext, signin: OpenSignin, notice: Notice) {
  const { runtime } = context;
  const accountId = rowIdFrom("cus_", signinSecrets(signin.cookie.secret).accountSeed);
  const { phone } = signin.cookie;
  return complete(context, signin, async (_, now) => ({
    accountId,
    account: [
      {
        kind: "create",
        table: "customers",
        rowId: accountId,
        data: {
          status: "verified",
          phoneSealed: runtime.checkout.keys.cipher.seal(
            { table: "customers", rowId: accountId, column: "phoneSealed" },
            phone,
          ),
          phoneLookup: phoneDigest(runtime, phone),
          phoneVerifiedAt: now,
          retainUntil: usedUntil(now),
          rev: 0,
        },
      },
      {
        kind: "create",
        table: "consents",
        rowId: rowIdFrom("con_", `${accountId}:data_processing`),
        data: {
          subjectType: "customer",
          subjectId: accountId,
          purpose: "data_processing",
          decision: "granted",
          noticeVersion: notice.version,
          languageCode: notice.language,
          source: "web",
          decidedAt: now,
        },
      },
    ],
    end: [],
    keep: [],
    newRecoveryCode: true,
    action: "account.created",
  }));
}

/** Everything that opened the account with the old number or the used code ends. */
function changeNumber(
  context: FinishContext,
  signin: OpenSignin,
  find: (row: Row) => Promise<Row | null>,
) {
  const { runtime } = context;
  return complete(context, signin, async (row, now) => {
    const account = await find(row);
    if (!account) throw new AccountError("signin_ended");
    return {
      accountId: account.$id,
      account: numberOps(runtime, signin, account, now),
      end: await openAccess(signinStore(runtime), account.$id),
      keep: [],
      newRecoveryCode: true,
      action: "account.number_changed",
    };
  });
}

/** Asked for by a signed-in account. The session and the recovery code must still be valid. */
function finishNumberChange(context: FinishContext, signin: OpenSignin) {
  const { runtime, headers } = context;
  const store = signinStore(runtime);
  return changeNumber(context, signin, async (row) => {
    const session = await sessionOf(runtime, headers, store);
    if (!session) throw new AccountError("signed_out");
    if (session.account.$id !== row.accountId) return null;
    const recovery = await store.get("customer_access", signin.cookie.recoveryId ?? "none");
    const valid =
      recovery?.kind === "recovery" &&
      recovery.accountId === row.accountId &&
      isLive(recovery, nowMs(runtime));
    return valid ? session.account : null;
  });
}

export async function finishSignin(
  context: FinishContext,
  body: FinishBody,
): Promise<FinishResult> {
  const signin = await ready(context);
  if (signin.row.status === "used") return repeated(context, signin);
  if (signin.cookie.purpose === "change_number") {
    if (body.choice !== "continue") throw new AccountError("invalid_request");
    return finishNumberChange(context, signin);
  }
  if (body.choice === "new") {
    const notice = await shownNoticeStillPublished(
      context.runtime.checkout.store,
      "account-notice",
      body.noticeVersion,
    );
    if (!notice) throw new AccountError("notice_changed");
    return createAccount(context, signin, notice);
  }
  if (await rememberedAccount(context, signin.row)) return signInRemembered(context, signin);
  return { next: "choose" };
}

/** Counts a try before the code is looked at, so parallel tries cannot pass the limit. */
async function takeTry(context: FinishContext, signin: OpenSignin): Promise<void> {
  const { runtime } = context;
  await takeLimits(runtime, "recovery");
  try {
    await signinStore(runtime).commit([
      {
        kind: "increment",
        table: "signin_challenges",
        rowId: signin.row.$id,
        column: "tries",
        by: 1,
        max: MAX_RECOVERY_TRIES,
      },
    ]);
  } catch (error) {
    if (!isStoreError(error) || error.code !== "limit") throw error;
    await failSignin(runtime, signin.row, "too_many_tries");
    throw new AccountError("signin_ended");
  }
}

const changeOpensAt = (row: Row) =>
  addSecondsIso(new Date(String(row.startedAt)).toISOString(), NUMBER_CHANGE_WAIT_SECONDS);

/**
 * The code was used with a number the account does not have. The change waits, so that the owner
 * can stop it from a signed-in browser.
 */
async function askForChange(
  context: FinishContext,
  signin: OpenSignin,
  stillValid: () => Promise<Row | null>,
): Promise<FinishResult | "ready"> {
  const { runtime, requestId } = context;
  const store = signinStore(runtime);
  const audit = createAuditRepository({ store, clock: runtime.checkout.clock });
  const wanted = signin.row.phoneLookup;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const account = await stillValid();
    if (!account) throw new AccountError("code_wrong");
    const accountId = account.$id;
    const { live, past } = split(runtime, await openAccess(store, accountId));
    const waiting = live.filter((row) => row.kind === "pending_change");
    const same = waiting.find((row) => row.newPhoneLookup === wanted);
    if (same) {
      const at = changeOpensAt(same);
      return Date.parse(at) <= nowMs(runtime) ? "ready" : { next: "waiting", opensAt: at };
    }
    const now = nowIso(runtime);
    const rowId = accessRowId("pending_change", runtime.checkout.ids.randomHex(32));
    try {
      await store.commit([
        unchanged("customers", account),
        ...[...past, ...waiting].map((row) => endAccessOp(row, now)),
        createAccessOp(rowId, {
          kind: "pending_change",
          accountId,
          newPhoneLookup: wanted!,
          startedAt: now,
          expiresAt: addSecondsIso(now, NUMBER_CHANGE_WAIT_SECONDS + NUMBER_CHANGE_OPEN_SECONDS),
        }),
        audit.appendOp({
          actorType: "customer",
          actorId: accountId,
          actionCode: "account.number_change_requested",
          resourceType: "customer",
          resourceId: accountId,
          outcome: "success",
          requestId,
        }),
      ]);
      return { next: "waiting", opensAt: addSecondsIso(now, NUMBER_CHANGE_WAIT_SECONDS) };
    } catch (error) {
      if (!lostRace(error) && !(isStoreError(error) && error.code === "unknown_outcome")) {
        throw error;
      }
    }
  }
  throw new AccountError("unknown_outcome");
}

export async function recoverAccount(context: FinishContext, typed: string): Promise<FinishResult> {
  const { runtime, headers } = context;
  const store = signinStore(runtime);
  const signin = await ready(context);
  if (signin.row.status === "used") return repeated(context, signin);
  if (signin.cookie.purpose !== "sign_in") throw new AccountError("invalid_request");
  await takeTry(context, signin);
  const code = cleanRecoveryCode(typed);
  const opened = await openWith(runtime, store, "recovery", code);
  if (!opened) throw new AccountError("code_wrong");
  const { account } = opened;

  /** The code again at the moment of saving: it works once. */
  const stillValid = async () => {
    const now = await openWith(runtime, store, "recovery", code);
    return now?.account.$id === account.$id ? now.account : null;
  };
  if (account.phoneLookup === signin.row.phoneLookup) {
    return complete(context, signin, async (row, now) => {
      const current = await stillValid();
      if (!current || current.phoneLookup !== row.phoneLookup) throw new AccountError("code_wrong");
      return {
        accountId: current.$id,
        account: signedInOps(current, now),
        end: await openAccess(store, current.$id),
        keep: [],
        newRecoveryCode: true,
        action: "account.recovered",
      };
    });
  }
  const browser = await browserOf(runtime, headers, store);
  if (browser?.account.$id !== account.$id) {
    const answer = await askForChange(context, signin, stillValid);
    if (answer !== "ready") return answer;
  }
  return changeNumber(context, signin, async (row) => {
    const current = await stillValid();
    // Checked again at the moment of saving: the browser may be forgotten, or the change stopped.
    if (!current) return null;
    const known = await browserOf(runtime, headers, store);
    if (known?.account.$id === current.$id) return current;
    const waited = (await openAccess(store, current.$id)).some(
      (access) =>
        access.kind === "pending_change" &&
        access.newPhoneLookup === row.phoneLookup &&
        isLive(access, nowMs(runtime)) &&
        Date.parse(changeOpensAt(access)) <= nowMs(runtime),
    );
    return waited ? current : null;
  });
}
