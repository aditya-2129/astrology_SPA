/**
 * One call to AstrologyAPI: what may be sent, the time limit, and what an answer means. It does
 * not know about money. The caller reserves it before `sendCall`.
 */
import { AstrologyError, isAstrologyError } from "./errors.ts";
import { AnswerReader } from "./reading.ts";
import {
  OPERATIONS,
  buildRequest,
  type AnswerOf,
  type CallMode,
  type OperationKey,
  type ProviderRequest,
} from "./catalogue.ts";
import { normaliseInput, type OperationInput } from "./input.ts";
import { assertCallable, type OperationSettings } from "./settings.ts";

export const MAX_ANSWER_BYTES = 256 * 1024;

export interface ProviderReply {
  readonly status: number;
  /** The content type said JSON. */
  readonly isJson: boolean;
  /** Null when it was longer than allowed. Reading stops at the limit. */
  readonly body: string | null;
}

/** A sender throws this and nothing else. Without certainty, `sent` is "unknown". */
export class SendFailure extends Error {
  readonly sent: "no" | "unknown";
  constructor(sent: "no" | "unknown") {
    super("The request failed");
    this.name = "SendFailure";
    this.sent = sent;
  }
}

export interface Sender {
  readonly mode: CallMode;
  send(request: ProviderRequest, signal: AbortSignal): Promise<ProviderReply>;
}

const prepared = new WeakSet<object>();

export interface PreparedCall<K extends OperationKey = OperationKey> {
  readonly key: K;
  readonly mode: CallMode;
  readonly input: OperationInput;
  readonly request: ProviderRequest;
}

/** Everything that can be refused without a request. */
export function prepareCall<K extends OperationKey>(
  key: K,
  input: OperationInput,
  options: {
    readonly mode: CallMode;
    readonly nowMs: number;
    readonly settings?: OperationSettings;
    /** The operator's live test tries operations that have no live status yet. */
    readonly liveTest?: boolean;
  },
): PreparedCall<K> {
  assertCallable(key, options.liveTest ? "simulated" : options.mode, options.settings);
  const clean = normaliseInput(input, options.nowMs);
  const call = frozen({
    key,
    mode: options.mode,
    input: clean,
    request: buildRequest(key, clean),
  });
  prepared.add(call);
  return call;
}

/** What was checked is what is sent: nothing inside can be changed or added afterwards. */
function frozen<T>(value: T): T {
  if (value !== null && typeof value === "object") Object.values(value).forEach(frozen);
  return Object.freeze(value);
}

export interface CheckedAnswer<K extends OperationKey> {
  readonly value: AnswerOf<K>;
  /** They sent fields we do not know. */
  readonly extraFields: boolean;
}

function failureOf(status: number): AstrologyError | null {
  if (status === 200) return null;
  if (status === 429) return new AstrologyError("provider_busy");
  if (status === 401 || status === 402 || status === 403) {
    return new AstrologyError("provider_refused");
  }
  if (status >= 300 && status < 400) return new AstrologyError("request_refused", "redirect");
  // 408: they gave up waiting. Whether they counted the call is not known.
  if (status >= 400 && status < 500 && status !== 408) return new AstrologyError("request_refused");
  if (status > 200 && status < 300) return new AstrologyError("answer_invalid", "status");
  return new AstrologyError("result_unknown");
}

export async function sendCall<K extends OperationKey>(
  call: PreparedCall<K>,
  sender: Sender,
  timeoutMs: number,
): Promise<CheckedAnswer<K>> {
  if (!prepared.has(call) || sender.mode !== call.mode) {
    throw new AstrologyError("operation_disabled", "not_prepared");
  }
  const reply = await withinTime(call.request, sender, timeoutMs);
  const failure = failureOf(reply.status);
  if (failure) throw failure;
  if (reply.body === null || Buffer.byteLength(reply.body) > MAX_ANSWER_BYTES) {
    throw new AstrologyError("answer_invalid", "too_large");
  }
  if (!reply.isJson) throw new AstrologyError("answer_invalid", "not_json");
  let raw: unknown;
  try {
    raw = JSON.parse(reply.body);
  } catch {
    throw new AstrologyError("answer_invalid", "not_json");
  }
  const reader = new AnswerReader();
  try {
    const value = OPERATIONS[call.key].check(raw, reader, call.input) as AnswerOf<K>;
    return { value, extraFields: reader.extraFields };
  } catch (error) {
    // Anything unexpected in a check could hold a part of the answer.
    throw isAstrologyError(error) ? error : new AstrologyError("answer_invalid", "check_failed");
  }
}

async function withinTime(
  request: ProviderRequest,
  sender: Sender,
  timeoutMs: number,
): Promise<ProviderReply> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // First, so that a sender failing because of the stop is not heard before this.
      reject(new AstrologyError("result_unknown", "time_limit"));
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([sender.send(request, controller.signal), late]);
  } catch (error) {
    if (isAstrologyError(error)) throw error;
    const notSent = error instanceof SendFailure && error.sent === "no";
    throw new AstrologyError(notSent ? "not_sent" : "result_unknown");
  } finally {
    clearTimeout(timer);
  }
}
