/** Starting a sign-in and looking at this browser's own one. The number is never looked up. */
import {
  CHALLENGE_SECONDS,
  RECOVERY_LIMITS,
  SIGNIN_CODE_CHARS,
  SIGNIN_LIMITS,
  addSecondsIso,
  codeFrom,
  networkOf,
  numberEnding,
} from "@arthaveda/core";
import {
  attemptCounter,
  challengeRowId,
  failChallengeOps,
  lostRace,
  takeAttempts,
  type Row,
} from "@arthaveda/database";
import type { SignInPurpose, SignInStatus, SignInStop, SignInView } from "../contract.ts";
import { clearCookie, readSignin, signinCookie, type SigninCookie } from "../cookies.ts";
import { AccountError } from "../errors.ts";
import { qrCode } from "../qr.ts";
import {
  browserDigest,
  codeDigest,
  limitTag,
  nowIso,
  nowMs,
  phoneDigest,
  signinStore,
  type AccountRuntime,
} from "../runtime.ts";

export type SetCookie = (header: string) => void;
export interface OpenSignin {
  readonly cookie: SigninCookie;
  readonly row: Row;
}

export async function takeLimits(runtime: AccountRuntime, kind: "start" | "recovery") {
  const address = limitTag(runtime, networkOf(runtime.checkout.clientAddress));
  const limits = kind === "start" ? SIGNIN_LIMITS : RECOVERY_LIMITS;
  const counters = Object.entries(limits).map(([name, limit]) =>
    attemptCounter({
      prefix: "sgn",
      metric: "customer_signins",
      name,
      subject: name.startsWith("everyone") ? "all" : address,
      limit,
      nowMs: nowMs(runtime),
    }),
  );
  const taken = await takeAttempts(signinStore(runtime), counters, () => nowMs(runtime));
  if (!taken.ok) throw new AccountError("busy", taken.retryAfter);
}

/** This browser's own sign-in. Null for none, or one that belongs to another browser. */
export async function currentSignin(
  runtime: AccountRuntime,
  headers: Headers,
): Promise<OpenSignin | null> {
  const cookie = readSignin(runtime, headers);
  if (!cookie) return null;
  const row = await signinStore(runtime).get(
    "signin_challenges",
    challengeRowId(codeDigest(runtime, cookie.code)),
  );
  const own =
    row?.browserHash === browserDigest(runtime, cookie.secret) && row.purpose === cookie.purpose;
  return own ? { cookie, row } : null;
}

export const isOver = (runtime: AccountRuntime, row: Row) =>
  Date.parse(String(row.expiresAt)) <= nowMs(runtime);

export async function failSignin(
  runtime: AccountRuntime,
  row: Row,
  failureCode: SignInStop | "cancelled" | "replaced",
): Promise<void> {
  if (row.status !== "waiting" && row.status !== "verified") return;
  try {
    await signinStore(runtime).commit(failChallengeOps(row, failureCode));
  } catch (error) {
    // Changed at the same moment. It ends by itself after 10 minutes at the latest.
    if (!lostRace(error)) throw error;
  }
}

const FIRST_LINE: Record<SignInPurpose, string> = {
  sign_in: "Sign me in to ArthaVeda.",
  change_number: "Use this number for my ArthaVeda account.",
};
export const messageText = (purpose: SignInPurpose, code: string) =>
  `${FIRST_LINE[purpose]} My code: ${code}\nOnly send this if you are signing in yourself right now. If someone sent you this text, delete it.`;

export async function startSignin(
  runtime: AccountRuntime,
  headers: Headers,
  input: {
    readonly phone: string;
    readonly purpose: SignInPurpose;
    readonly accountId?: string;
    readonly recoveryId?: string;
  },
  setCookie: SetCookie,
): Promise<SignInView> {
  await takeLimits(runtime, "start");
  const { ids } = runtime.checkout;
  const earlier = await currentSignin(runtime, headers);
  if (earlier) await failSignin(runtime, earlier.row, "replaced");

  const cookie: SigninCookie = {
    secret: ids.randomHex(32),
    code: codeFrom(Buffer.from(ids.randomHex(SIGNIN_CODE_CHARS), "hex")),
    phone: input.phone,
    purpose: input.purpose,
    ...(input.recoveryId ? { recoveryId: input.recoveryId } : {}),
  };
  const startedAt = nowIso(runtime);
  const data = {
    purpose: input.purpose,
    status: "waiting",
    browserHash: browserDigest(runtime, cookie.secret),
    phoneLookup: phoneDigest(runtime, input.phone),
    ...(input.accountId ? { accountId: input.accountId } : {}),
    tries: 0,
    startedAt,
    expiresAt: addSecondsIso(startedAt, CHALLENGE_SECONDS),
    rev: 0,
  };
  const rowId = challengeRowId(codeDigest(runtime, cookie.code));
  await signinStore(runtime).commit([{ kind: "create", table: "signin_challenges", rowId, data }]);
  setCookie(signinCookie(runtime, cookie));
  return viewOf(runtime, { cookie, row: { $id: rowId, ...data } });
}

export function viewOf(runtime: AccountRuntime, signin: OpenSignin | null): SignInView {
  if (!signin) return { step: "number" };
  const { cookie, row } = signin;
  const { purpose } = cookie;
  if (row.status === "failed") {
    const reason = String(row.failureCode);
    if (reason === "cancelled" || reason === "replaced") return { step: "number" };
    return { step: "stopped", purpose, reason: reason as SignInStop };
  }
  if (isOver(runtime, row)) return { step: "stopped", purpose, reason: "expired" };
  const ending = numberEnding(cookie.phone);
  const endsAt = new Date(String(row.expiresAt)).toISOString();
  // Also when it was used: the answer may have been lost, and pressing again repeats it.
  if (row.status !== "waiting") return { step: "confirm", purpose, ending, endsAt };
  const message = messageText(purpose, cookie.code);
  const { number } = runtime.whatsapp;
  const url = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
  const simulated = runtime.checkout.mode === "simulated";
  return {
    step: "send",
    purpose,
    message,
    link: simulated ? null : url,
    businessNumber: `+${number}`,
    // In the simulator the code holds the text only, so scanning it leads nowhere.
    qr: qrCode(simulated ? message : url),
    endsAt,
    ending,
  };
}

export async function signinStatus(
  runtime: AccountRuntime,
  headers: Headers,
): Promise<SignInStatus> {
  const view = viewOf(runtime, await currentSignin(runtime, headers));
  if (view.step === "number") return { state: "none" };
  if (view.step === "stopped") return { state: "stopped", reason: view.reason };
  return { state: view.step === "send" ? "waiting" : "verified" };
}

export async function cancelSignin(
  runtime: AccountRuntime,
  headers: Headers,
  setCookie: SetCookie,
): Promise<Record<string, never>> {
  const signin = await currentSignin(runtime, headers);
  if (signin) await failSignin(runtime, signin.row, "cancelled");
  setCookie(clearCookie(runtime, "signin"));
  return {};
}
