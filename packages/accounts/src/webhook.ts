/**
 * Calls from Meta. The signature over the raw bytes is checked before anything is parsed. A
 * genuine message only marks a waiting sign-in: it never signs anyone in.
 * See docs/phase-06/implementation-plan.md section 5.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  CHALLENGE_SECONDS,
  MAX_WEBHOOK_BODY_BYTES,
  MESSAGE_SKEW_SECONDS,
  addSecondsIso,
  findSigninCode,
  isPlainObject,
  normalizePhone,
  readLimitedBody,
} from "@arthaveda/core";
import { challengeRowId, failChallengeOps, lostRace, unchanged, update } from "@arthaveda/database";
import type { SignInStop } from "./contract.ts";
import { resolveAccountRuntime } from "./environment.ts";
import {
  codeDigest,
  logCode,
  nowIso,
  nowMs,
  phoneDigest,
  senderDigest,
  webhookStore,
  type AccountRuntime,
} from "./runtime.ts";

const HEADERS = {
  "Cache-Control": "no-store",
  "Content-Type": "text/plain; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
};
const answer = (status: number, text = "") => new Response(text, { status, headers: HEADERS });

const sha = (value: string) => createHash("sha256").update(value).digest();
const sameText = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

function isGenuine(appSecret: string, header: string | null, body: Buffer): boolean {
  const given = /^sha256=([0-9a-f]{64})$/.exec(header ?? "")?.[1];
  if (!given) return false;
  const expected = createHmac("sha256", appSecret).update(body).digest();
  return timingSafeEqual(Buffer.from(given, "hex"), expected);
}

const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isPlainObject) : [];
const part = (value: unknown): Record<string, unknown> => (isPlainObject(value) ? value : {});

interface CodeMessage {
  readonly code: string;
  readonly sentAt: number;
  readonly from: string | null;
  readonly userId: string | null;
  readonly forwarded: boolean;
}

/** Only our own number's text messages with a code. Everything else is dropped. */
function codeMessages(runtime: AccountRuntime, payload: unknown): CodeMessage[] {
  const { accountId, phoneNumberId } = runtime.whatsapp;
  const top = part(payload);
  if (top.object !== "whatsapp_business_account") return [];
  return list(top.entry)
    .filter((entry) => entry.id === accountId)
    .flatMap((entry) => list(entry.changes))
    .filter((change) => change.field === "messages")
    .map((change) => part(change.value))
    .filter((value) => part(value.metadata).phone_number_id === phoneNumberId)
    .flatMap((value) => list(value.messages))
    .flatMap((message) => {
      const body = message.type === "text" ? part(message.text).body : null;
      // The longest text WhatsApp allows is 4096 characters.
      const code = typeof body === "string" && body.length <= 4096 ? findSigninCode(body) : null;
      // Meta sends text. Anything but text or a number is not looked at.
      const { timestamp } = message;
      const plain = typeof timestamp === "string" || typeof timestamp === "number";
      if (!code || !plain || !/^\d{1,12}$/.test(String(timestamp))) return [];
      const seconds = Number(timestamp);
      const context = part(message.context);
      return [
        {
          code,
          sentAt: seconds * 1000,
          from: typeof message.from === "string" ? message.from : null,
          userId: typeof message.from_user_id === "string" ? message.from_user_id : null,
          forwarded: Boolean(context.forwarded) || Boolean(context.frequently_forwarded),
        },
      ];
    });
}

async function receive(runtime: AccountRuntime, message: CodeMessage): Promise<void> {
  const store = webhookStore(runtime);
  const id = challengeRowId(codeDigest(runtime, message.code));
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const row = await store.get("signin_challenges", id);
    if (row?.status !== "waiting") return;
    const starts = Date.parse(String(row.startedAt)) - MESSAGE_SKEW_SECONDS * 1000;
    const ends = Date.parse(String(row.expiresAt));
    // Late repeats from Meta and messages from another time change nothing.
    if (message.sentAt < starts || message.sentAt >= ends || nowMs(runtime) >= ends) return;

    const sender = message.from === null ? null : normalizePhone(`+${message.from}`);
    const stop: SignInStop | null = message.forwarded
      ? "forwarded"
      : sender === null
        ? "no_number"
        : !sender.ok || phoneDigest(runtime, sender.e164) !== row.phoneLookup
          ? "other_number"
          : null;
    try {
      await store.commit(
        stop
          ? failChallengeOps(row, stop)
          : [
              unchanged("signin_challenges", row),
              update("signin_challenges", row.$id, {
                status: "verified",
                senderLookup: message.userId ? senderDigest(runtime, message.userId) : null,
                expiresAt: addSecondsIso(nowIso(runtime), CHALLENGE_SECONDS),
              }),
            ],
      );
      return;
    } catch (error) {
      // The same message twice at once: read again, and find it done.
      if (!lostRace(error)) throw error;
    }
  }
  throw new Error("busy");
}

function setup(runtime: AccountRuntime, url: URL): Response {
  const query = url.searchParams;
  const challenge = query.get("hub.challenge") ?? "";
  const ok =
    query.get("hub.mode") === "subscribe" &&
    sameText(query.get("hub.verify_token") ?? "", runtime.whatsapp.verifyToken) &&
    /^[A-Za-z0-9_.-]{1,200}$/.test(challenge);
  return ok ? answer(200, challenge) : answer(403);
}

export async function handleWhatsApp(
  request: Request,
  options: { /** Tests pass one. */ readonly runtime?: AccountRuntime | null } = {},
): Promise<Response> {
  const runtime =
    options.runtime !== undefined
      ? options.runtime
      : await resolveAccountRuntime(process.env, request.headers);
  // Closed looks like an address that does not exist.
  if (!runtime) return answer(404);
  if (request.method === "GET") return setup(runtime, new URL(request.url));

  let body: Buffer;
  try {
    body = await readLimitedBody(request, MAX_WEBHOOK_BODY_BYTES);
  } catch {
    return answer(413);
  }
  const signature = request.headers.get("x-hub-signature-256");
  if (!isGenuine(runtime.whatsapp.appSecret, signature, body)) return answer(401);

  let payload: unknown;
  try {
    payload = JSON.parse(body.toString("utf8"));
  } catch {
    return answer(200);
  }
  let failed = false;
  for (const message of codeMessages(runtime, payload)) {
    try {
      await receive(runtime, message);
    } catch {
      failed = true;
    }
  }
  if (!failed) return answer(200);
  logCode(runtime, "webhook_failed", `req_${runtime.checkout.ids.randomHex(16)}`);
  // Meta tries again.
  return answer(500);
}
