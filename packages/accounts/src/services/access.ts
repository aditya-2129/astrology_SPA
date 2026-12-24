/** Finding out what a secret in a cookie or a recovery code opens. Every miss looks the same. */
import { RECENT_SIGNIN_SECONDS } from "@arthaveda/core";
import { isLive, type AccessKind, type Row, type RowStore } from "@arthaveda/database";
import { readSecret } from "../cookies.ts";
import { AccountError } from "../errors.ts";
import { accessPlace, accountStore, nowMs, type AccountRuntime } from "../runtime.ts";

export interface OpenedAccount {
  readonly access: Row;
  readonly account: Row;
}

/** Null unless the secret is right, still valid and leads to an existing account. */
export async function openWith(
  runtime: AccountRuntime,
  store: RowStore,
  kind: Extract<AccessKind, "session" | "browser" | "recovery">,
  secret: string | null,
): Promise<OpenedAccount | null> {
  if (!secret) return null;
  const { rowId, secretHash } = accessPlace(runtime, kind, secret);
  const access = await store.get("customer_access", rowId);
  if (
    !access ||
    access.kind !== kind ||
    access.secretHash !== secretHash ||
    typeof access.accountId !== "string" ||
    !isLive(access, nowMs(runtime))
  ) {
    return null;
  }
  const account = await store.get("customers", access.accountId);
  if (account?.status !== "verified") return null;
  // Read again after the account. Everything that ends an access also raises the account's `rev`,
  // so an end before this read is seen here, and a later one makes the guarded save fail.
  const still = await store.get("customer_access", rowId);
  const open = still?.accountId === account.$id && isLive(still, nowMs(runtime));
  return open ? { access: still, account } : null;
}

export const sessionOf = (
  runtime: AccountRuntime,
  headers: Headers,
  store: RowStore = accountStore(runtime),
) => openWith(runtime, store, "session", readSecret(runtime, headers, "account"));

export const browserOf = (
  runtime: AccountRuntime,
  headers: Headers,
  store: RowStore = accountStore(runtime),
) => openWith(runtime, store, "browser", readSecret(runtime, headers, "browser"));

export const isRecent = (runtime: AccountRuntime, session: Row) =>
  nowMs(runtime) - Date.parse(String(session.startedAt)) < RECENT_SIGNIN_SECONDS * 1000;

export async function requireSession(
  runtime: AccountRuntime,
  headers: Headers,
  options: { readonly recent?: boolean; readonly store?: RowStore } = {},
): Promise<OpenedAccount> {
  const session = await sessionOf(runtime, headers, options.store);
  if (!session) throw new AccountError("signed_out");
  if (options.recent && !isRecent(runtime, session.access)) throw new AccountError("recent_needed");
  return session;
}
