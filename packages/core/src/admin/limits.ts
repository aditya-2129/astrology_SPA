/**
 * Fixed admin limits, deliberately not configurable.
 * See docs/phase-04/implementation-plan.md sections 2 and 7.
 */

const MINUTE = 60;
const HOUR = 60 * MINUTE;

export const SESSION_LIMITS = Object.freeze({
  preMfaSeconds: 10 * MINUTE,
  idleSeconds: 30 * MINUTE,
  absoluteSeconds: 8 * HOUR,
  freshSeconds: 10 * MINUTE,
  touchIntervalSeconds: 5 * MINUTE,
  deviceCookieSeconds: 90 * 24 * HOUR,
});

export const ENROLMENT_GRANT_SECONDS = 60 * MINUTE;

export interface AttemptLimit {
  readonly max: number;
  readonly windowSeconds: number;
}

const limit = (max: number, windowSeconds: number): AttemptLimit =>
  Object.freeze({ max, windowSeconds });

export const ATTEMPT_LIMITS = Object.freeze({
  passwordAccountAddress: limit(5, 15 * MINUTE),
  passwordAddress: limit(10, 15 * MINUTE),
  passwordAccount: limit(20, HOUR),
  passwordEveryone: limit(300, HOUR),
  passwordKnownDevice: limit(10, 15 * MINUTE),
  mfaAccount: limit(15, HOUR),
  mfaKnownDevice: limit(15, HOUR),
});

/** Wrong codes in one session before it is deleted. */
export const MFA_CODES_PER_SESSION = 5;
export const SIGNIN_MINIMUM_MS = 1_000;
export const IDENTITY_TIMEOUT_MS = 5_000;
export const MAX_ADMIN_BODY_BYTES = 64 * 1024;
/** A page in two languages: 24,000 characters each, with 3 bytes for a Hindi letter, and room. */
export const MAX_PAGE_BODY_BYTES = 192 * 1024;
/** The business owner. There is no second or recovery owner. */
export const MAX_OWNERS = 1;
export const AUDIT_PAGE_SIZE = 50;
export const AUDIT_RETENTION_MONTHS = 24;

/** Every audit row older than this may be deleted. No access depends on such a row. */
export function auditRetentionCutoff(nowIso: string): string {
  const cutoff = new Date(nowIso);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - AUDIT_RETENTION_MONTHS);
  return cutoff.toISOString();
}
