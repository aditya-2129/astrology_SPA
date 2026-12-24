import {
  AppError,
  addSecondsIso,
  defaultClock,
  defaultIdSource,
  hmacDigest,
  isStoreError,
  type Clock,
  type IdSource,
} from "@arthaveda/core";
import type { Row, RowOperation, RowStore } from "../store/port.ts";

export type TokenPurpose =
  "guest_order" | "report_download" | "delivery_request" | "login_challenge";

export interface AccessTokenRecord {
  readonly $id: string;
  readonly tokenHash: string;
  readonly pepperVersion: number;
  readonly purpose: TokenPurpose;
  readonly orderId?: string;
  readonly reportId?: string;
  readonly customerId?: string;
  readonly maxUses: number;
  readonly useCount: number;
  readonly expiresAt: string;
  readonly revokedAt?: string;
  readonly revokedCode?: string;
  readonly lastUsedAt?: string;
}

function rowToToken(row: Row): AccessTokenRecord {
  return {
    $id: row.$id,
    tokenHash: String(row.tokenHash),
    pepperVersion: Number(row.pepperVersion),
    purpose: row.purpose as TokenPurpose,
    ...(typeof row.orderId === "string" ? { orderId: row.orderId } : {}),
    ...(typeof row.reportId === "string" ? { reportId: row.reportId } : {}),
    ...(typeof row.customerId === "string" ? { customerId: row.customerId } : {}),
    maxUses: Number(row.maxUses),
    useCount: Number(row.useCount),
    expiresAt: String(row.expiresAt),
    ...(typeof row.revokedAt === "string" ? { revokedAt: row.revokedAt } : {}),
    ...(typeof row.revokedCode === "string" ? { revokedCode: row.revokedCode } : {}),
    ...(typeof row.lastUsedAt === "string" ? { lastUsedAt: row.lastUsedAt } : {}),
  };
}

export interface TokensRepositoryDeps {
  readonly store: RowStore;
  readonly clock?: Clock;
  readonly idSource?: IdSource;
}

/** A token row for another transaction, when the caller already holds the secret. */
export function guestTokenRow(input: {
  readonly rowId: string;
  readonly rawToken: string;
  readonly pepper: string;
  readonly orderId: string;
  readonly maxUses: number;
  readonly expiresAt: string;
}): RowOperation {
  return {
    kind: "create",
    table: "access_tokens",
    rowId: input.rowId,
    data: {
      tokenHash: hmacDigest(input.pepper, input.rawToken),
      pepperVersion: 1,
      purpose: "guest_order",
      orderId: input.orderId,
      maxUses: input.maxUses,
      useCount: 0,
      expiresAt: input.expiresAt,
    },
  };
}

export function createTokensRepository(deps: TokensRepositoryDeps) {
  const clock = deps.clock ?? defaultClock;
  const idSource = deps.idSource ?? defaultIdSource;
  const { store } = deps;

  async function issue(input: {
    purpose: TokenPurpose;
    orderId?: string;
    reportId?: string;
    customerId?: string;
    maxUses: number;
    ttlSeconds: number;
    pepper: string;
    pepperVersion: number;
  }): Promise<{ rawToken: string; token: AccessTokenRecord }> {
    if (input.purpose !== "login_challenge" && !input.orderId) {
      throw new AppError("invalid", `Purpose "${input.purpose}" requires orderId`);
    }
    const rawToken = idSource.randomHex(32); // 256 bits
    const tokenHash = hmacDigest(input.pepper, rawToken);
    const tokenId = idSource.randomId();
    const expiresAt = addSecondsIso(clock.nowIso(), input.ttlSeconds);

    await store.commit([
      {
        kind: "create",
        table: "access_tokens",
        rowId: tokenId,
        data: {
          tokenHash,
          pepperVersion: input.pepperVersion,
          purpose: input.purpose,
          ...(input.orderId ? { orderId: input.orderId } : {}),
          ...(input.reportId ? { reportId: input.reportId } : {}),
          ...(input.customerId ? { customerId: input.customerId } : {}),
          maxUses: input.maxUses,
          useCount: 0,
          expiresAt,
        },
      },
    ]);

    const saved = await store.get("access_tokens", tokenId);
    if (!saved) throw new AppError("not_found", "Token missing after issue");
    return { rawToken, token: rowToToken(saved) };
  }

  interface TokenUse {
    rawToken: string;
    expectedPurpose: TokenPurpose;
    orderId?: string;
    pepper: string;
  }

  /** Whether a token may be used now. It counts nothing, so it suits viewing. */
  async function check(input: TokenUse): Promise<AccessTokenRecord> {
    const tokenHash = hmacDigest(input.pepper, input.rawToken);
    const rows = await store.list("access_tokens", {
      filters: [{ field: "tokenHash", op: "eq", value: tokenHash }],
      limit: 1,
    });
    const row = rows[0];
    if (!row) {
      throw new AppError("token_invalid", "Token not found");
    }
    const token = rowToToken(row);
    if (token.purpose !== input.expectedPurpose) {
      throw new AppError("token_invalid", "Token purpose mismatch");
    }
    if (input.orderId !== undefined && token.orderId !== input.orderId) {
      throw new AppError("token_invalid", "Token order mismatch");
    }
    if (token.revokedAt !== undefined) {
      throw new AppError("token_revoked", "Token has been revoked");
    }
    if (Date.parse(token.expiresAt) <= clock.nowMs()) {
      throw new AppError("token_expired", "Token has expired");
    }
    if (token.useCount >= token.maxUses) {
      throw new AppError("token_exhausted", "Token use limit reached");
    }
    return token;
  }

  async function consume(input: TokenUse): Promise<AccessTokenRecord> {
    const token = await check(input);
    const nowIso = clock.nowIso();

    try {
      await store.commit([
        {
          kind: "increment",
          table: "access_tokens",
          rowId: token.$id,
          column: "useCount",
          by: 1,
          max: token.maxUses,
        },
        {
          kind: "update",
          table: "access_tokens",
          rowId: token.$id,
          data: { lastUsedAt: nowIso },
        },
      ]);
    } catch (error) {
      if (isStoreError(error) && error.code === "limit") {
        throw new AppError("token_exhausted", "Token use limit reached");
      }
      throw error;
    }

    const updated = await store.get("access_tokens", token.$id);
    if (!updated) throw new AppError("not_found", "Token missing after consume");
    const parsed = rowToToken(updated);
    if (parsed.revokedAt !== undefined) {
      throw new AppError("token_revoked", "Token was revoked concurrently");
    }
    return parsed;
  }

  async function revoke(input: {
    tokenId: string;
    revokedCode: string;
  }): Promise<AccessTokenRecord> {
    const nowIso = clock.nowIso();
    await store.commit([
      {
        kind: "update",
        table: "access_tokens",
        rowId: input.tokenId,
        data: { revokedAt: nowIso, revokedCode: input.revokedCode },
      },
    ]);
    const updated = await store.get("access_tokens", input.tokenId);
    if (!updated) throw new AppError("not_found", "Token missing after revoke");
    return rowToToken(updated);
  }

  return { issue, check, consume, revoke };
}
