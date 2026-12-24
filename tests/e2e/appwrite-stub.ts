/**
 * A stand-in for the Appwrite API on this computer: https with a certificate made up for the run,
 * the simulated identity service and rows in memory. It answers only what the admin app calls and
 * is not evidence about Appwrite itself.
 */
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { IdentityError, StoreError, type AdminMembership } from "@arthaveda/core";
import {
  MemoryRowStore,
  type FilterOp,
  type RowData,
  type RowFilter,
  type RowOperation,
  type RowQuery,
  type TableId,
} from "@arthaveda/database";
import { SimulatedIdentity } from "../../packages/admin/src/simulated/identity.ts";

function der(tag: number, ...parts: Uint8Array[]): Buffer {
  const body = Buffer.concat(parts);
  const size =
    body.length < 128
      ? [body.length]
      : body.length < 256
        ? [0x81, body.length]
        : [0x82, body.length >> 8, body.length & 255];
  return Buffer.concat([Buffer.from([tag, ...size]), body]);
}
const hex = (text: string) => Buffer.from(text, "hex");
const SEQUENCE = 0x30;

/** A certificate for 127.0.0.1 that lasts one day. Nothing is written to the repository. */
export function makeCertificate(): { key: string; cert: string } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const time = (ms: number) =>
    der(0x17, Buffer.from(`${new Date(ms).toISOString().replace(/[-:T]/g, "").slice(2, 14)}Z`));
  const day = 86_400_000;
  const ecdsaSha256 = der(SEQUENCE, hex("06082a8648ce3d040302"));
  const commonName = der(SEQUENCE, hex("0603550403"), der(0x0c, Buffer.from("made-up stub")));
  const name = der(SEQUENCE, der(0x31, commonName));
  const extensions = der(
    SEQUENCE,
    der(SEQUENCE, hex("0603551d13"), hex("0101ff"), der(0x04, hex("30030101ff"))),
    der(SEQUENCE, hex("0603551d11"), der(0x04, der(SEQUENCE, hex("87047f000001")))),
  );
  const body = der(
    SEQUENCE,
    hex("a003020102"),
    der(0x02, Buffer.concat([Buffer.from([1]), randomBytes(8)])),
    ecdsaSha256,
    name,
    der(SEQUENCE, time(Date.now() - day), time(Date.now() + day)),
    name,
    publicKey.export({ type: "spki", format: "der" }),
    der(0xa3, extensions),
  );
  const signature = der(0x03, Buffer.from([0]), sign("sha256", body, privateKey));
  const base64 = der(SEQUENCE, body, ecdsaSha256, signature).toString("base64");
  return {
    key: privateKey.export({ type: "pkcs8", format: "pem" }) as string,
    cert: `-----BEGIN CERTIFICATE-----\n${base64.match(/.{1,64}/g)!.join("\n")}\n-----END CERTIFICATE-----\n`,
  };
}

class ApiError extends Error {
  readonly code: number;
  readonly type: string;
  constructor(code: number, type: string) {
    super("made-up provider message");
    this.code = code;
    this.type = type;
  }
}

function asApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof StoreError) {
    if (error.code === "conflict") return new ApiError(409, "transaction_conflict");
    return new ApiError(400, "general_argument_invalid");
  }
  const code = error instanceof IdentityError ? error.code : "";
  const known: Record<string, ApiError> = {
    invalid_credentials: new ApiError(401, "user_invalid_credentials"),
    more_factors_required: new ApiError(401, "user_more_factors_required"),
    session_invalid: new ApiError(401, "user_session_not_found"),
    invalid_code: new ApiError(401, "user_invalid_token"),
    challenge_required: new ApiError(401, "user_challenge_required"),
    not_found: new ApiError(404, "general_not_found"),
    not_permitted: new ApiError(403, "user_unauthorized"),
  };
  return known[code] ?? new ApiError(500, "general_unknown");
}

const OPERATORS: Record<string, FilterOp> = {
  equal: "eq",
  lessThan: "lt",
  lessThanEqual: "lte",
  greaterThan: "gt",
  greaterThanEqual: "gte",
  isNull: "isNull",
};

function toQuery(url: URL): RowQuery {
  const filters: RowFilter[] = [];
  const query: { -readonly [K in keyof RowQuery]: RowQuery[K] } = { filters };
  for (const [name, text] of url.searchParams) {
    if (!name.startsWith("queries")) continue;
    const { method, attribute, values } = JSON.parse(text);
    if (method === "limit") query.limit = values[0];
    else if (method === "cursorAfter") query.cursorAfter = values[0];
    else if (method === "orderAsc") query.orderBy = { field: attribute, direction: "asc" };
    else if (method === "orderDesc") query.orderBy = { field: attribute, direction: "desc" };
    else if (method === "equal" && values.length > 1) {
      filters.push({ field: attribute, op: "in", value: values });
    } else if (OPERATORS[method]) {
      filters.push({ field: attribute, op: OPERATORS[method], value: values?.[0] });
    } else throw new ApiError(400, "general_query_invalid");
  }
  return query;
}

interface Staged {
  readonly action: "create" | "update" | "increment" | "decrement";
  readonly tableId: TableId;
  readonly rowId: string;
  readonly data: RowData;
}

function toOperation({ action, tableId, rowId, data }: Staged): RowOperation {
  const base = { table: tableId, rowId };
  if (action === "create" || action === "update") return { ...base, kind: action, data };
  const { column, value } = data as { column: string; value: number };
  return action === "increment"
    ? { ...base, kind: action, column, by: value, max: Number(data.max) }
    : { ...base, kind: action, column, by: value, min: Number(data.min) };
}

export interface Seen {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingMessage["headers"];
}

export interface StubOptions {
  readonly seed: string;
  readonly projectId: string;
  /** Holds only the scopes the admin app needs. */
  readonly narrowKey: string;
  /** Can do anything, as the key the owner has now. */
  readonly wideKey: string;
  readonly members: readonly AdminMembership[];
  readonly rows: Parameters<MemoryRowStore["loadSnapshot"]>[0];
}

export async function startAppwriteStub(options: StubOptions) {
  const { key, cert } = makeCertificate();
  const identity = new SimulatedIdentity({ seed: options.seed, members: options.members });
  const rows = new MemoryRowStore();
  rows.loadSnapshot(options.rows);
  const seen: Seen[] = [];
  const challenges = new Map<string, "totp" | "recovery">();
  const transactions = new Map<string, Staged[]>();
  const newId = () => randomBytes(10).toString("hex");

  type Body = Record<string, unknown>;
  async function answer(request: IncomingMessage, url: URL, body: Body): Promise<unknown> {
    const { method } = request;
    const parts = url.pathname.replace(/^\/v1\//, "").split("/");
    const route = `${method} ${parts.join("/")}`;
    if (request.headers["x-appwrite-project"] !== options.projectId) {
      throw new ApiError(404, "project_not_found");
    }
    const given = request.headers["x-appwrite-key"];
    const server = given === options.narrowKey || given === options.wideKey;
    const needKey = () => {
      if (!server) throw new ApiError(401, "general_unauthorized_scope");
    };

    if (route === "POST account/sessions/email") {
      const { session, secret } = await identity.createPasswordSession({
        email: String(body.email),
        password: String(body.password),
        durationSeconds: Number(body.duration),
      });
      return { ...toSession(session), secret: server ? secret : "" };
    }
    if (parts[0] === "account") {
      const secret = String(request.headers["x-appwrite-session"] ?? "");
      return account(route, parts, body, secret);
    }
    if (parts[0] === "teams") {
      if (method === "GET") {
        needKey();
        const only = toQuery(url).filters?.find((f) => f.field === "userId")?.value;
        const found = await identity.listMemberships(only ? { userId: String(only) } : undefined);
        return {
          total: found.length,
          memberships: found.map((m) => ({
            $id: m.id,
            userId: m.userId,
            teamId: m.teamId,
            confirm: m.confirmed,
            mfa: m.mfa,
            roles: m.roles,
            userName: m.displayName,
          })),
        };
      }
      const own = identity.forSession(String(request.headers["x-appwrite-session"] ?? ""));
      if (method === "PATCH") await own.setMemberRoles(parts[3]!, body.roles as string[]);
      else await own.removeMember(parts[3]!);
      return {};
    }
    if (parts[0] === "tablesdb") {
      needKey();
      return tables(method!, parts, url, body);
    }
    // Everything else, ending another user's sessions too, is beyond the narrow key.
    if (given === options.wideKey) return { total: 0 };
    throw new ApiError(401, "general_unauthorized_scope");
  }

  const toSession = (
    session: Awaited<ReturnType<typeof identity.createPasswordSession>>["session"],
  ) => ({
    $id: session.id,
    $createdAt: session.createdAt,
    userId: session.userId,
    expire: session.expiresAt,
    factors: session.factors,
    mfaUpdatedAt: session.mfaUpdatedAt ?? "",
  });

  async function account(route: string, parts: string[], body: Body, secret: string) {
    const own = identity.forSession(secret);
    switch (route) {
      case "GET account": {
        const { user } = await own.current();
        return { $id: user.id, status: user.enabled, mfa: user.mfa };
      }
      case "GET account/sessions/current":
        return toSession((await own.current()).session);
      case "GET account/sessions": {
        const { session } = await own.current();
        const mine = [...identity.sessions.values()].filter((s) => s.userId === session.userId);
        return {
          // Hosted Appwrite did not mark the caller's own session (check C11).
          sessions: mine.map((s) => ({ ...toSession(s), current: false })),
        };
      }
      case "DELETE account/sessions/current":
        return own.signOut("current");
      case "GET account/mfa/factors":
        return own.factors();
      case "POST account/mfa/challenges": {
        const $id = newId();
        challenges.set($id, body.factor === "totp" ? "totp" : "recovery");
        return { $id };
      }
      case "PUT account/mfa/challenges":
        await own.completeChallenge(challenges.get(String(body.challengeId))!, String(body.otp));
        return {};
    }
    if (parts[1] === "sessions" && route.startsWith("DELETE")) {
      const { session } = await own.current();
      for (const [other, s] of identity.sessions) {
        if (s.id === parts[2] && s.userId === session.userId) identity.sessions.delete(other);
      }
      return {};
    }
    throw new ApiError(404, "general_route_not_found");
  }

  async function tables(method: string, parts: string[], url: URL, body: Body) {
    if (parts[1] === "transactions") {
      const id = parts[2] ?? newId();
      if (method === "POST" && !parts[2]) transactions.set(id, []);
      else if (method === "POST") transactions.get(id)!.push(...(body.operations as Staged[]));
      else if (body.commit === true) await rows.commit(transactions.get(id)!.map(toOperation));
      else transactions.delete(id);
      return { $id: id };
    }
    const table = parts[3] as TableId;
    if (method !== "GET" || parts[4] !== "rows") throw new ApiError(404, "general_route_not_found");
    if (parts[5]) {
      const row = await rows.get(table, decodeURIComponent(parts[5]));
      if (!row) throw new ApiError(404, "row_not_found");
      return row;
    }
    const found = await rows.list(table, toQuery(url));
    return { total: found.length, rows: found };
  }

  const server: Server = createServer({ key, cert }, (request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const url = new URL(request.url!, "https://stub.invalid");
      seen.push({ method: request.method!, path: url.pathname, headers: request.headers });
      const text = Buffer.concat(chunks).toString("utf8");
      const send = (status: number, value: unknown) =>
        response
          .writeHead(status, { "content-type": "application/json" })
          .end(JSON.stringify(value ?? {}));
      Promise.resolve()
        .then(() => answer(request, url, text ? JSON.parse(text) : {}))
        .then(
          (value) => send(200, value),
          (error: unknown) => {
            const { code, type, message } = asApiError(error);
            send(code, { code, type, message });
          },
        );
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    cert,
    identity,
    rows,
    seen,
    endpoint: `https://127.0.0.1:${port}/v1`,
    close: () => {
      server.closeAllConnections();
      return new Promise((done) => server.close(done));
    },
  };
}
