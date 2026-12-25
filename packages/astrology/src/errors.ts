/**
 * What can go wrong with a call to AstrologyAPI. An error carries codes only: never the request,
 * the answer, an address or the original error, because each of them could hold birth details.
 * See docs/phase-07/implementation-plan.md section 6.
 */
export const CALL_ERROR_CODES = [
  "operation_disabled",
  "input_invalid",
  "budget_exhausted",
  "not_sent",
  "provider_busy",
  "provider_refused",
  "request_refused",
  "result_unknown",
  "answer_invalid",
] as const;
export type CallErrorCode = (typeof CALL_ERROR_CODES)[number];

export class AstrologyError extends Error {
  readonly code: CallErrorCode;
  /** A fixed word from our own code that says which check failed. Never a value. */
  readonly detail: string | undefined;

  constructor(code: CallErrorCode, detail?: string) {
    super(`Astrology call failed (${code})`);
    this.name = "AstrologyError";
    this.code = code;
    this.detail = detail;
  }
}

export const isAstrologyError = (value: unknown): value is AstrologyError =>
  value instanceof AstrologyError;
