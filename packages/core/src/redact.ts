const SENSITIVE_KEY_PATTERN =
  /^(secret|apikey|api_key|key|token|rawtoken|password|authorization|cookie|headers|message|stack|phone|mobile|email|name|fullname|displayname|address|otp|setupkey|uri|recoverycodes|session|sessionsecret|dob|birthdate|birthtime|birthplace|birthdetails|dateofbirth|timeofbirth|placeofbirth|whatsapp|contact|buyer|subject|place|phonelookup|.*sealed)$/i;

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_PATTERN = /(?:\+?\d[\s-]?){10,15}\d/g;
/** A bare Indian mobile number: ten digits from 6 to 9, however they are spaced. */
const INDIAN_MOBILE_PATTERN =
  /(?<![A-Za-z0-9_])(?:0|\+?91[\s-]?)?[6-9](?:[\s-]?\d){9}(?![A-Za-z0-9_])/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const API_KEY_PATTERN = /\b(sk|pk|AIza|xox[baprs]|appw|av_sec)[A-Za-z0-9_-]{8,}\b/g;

function redactString(input: string): string {
  return input
    .replace(BEARER_PATTERN, "Bearer [REDACTED]")
    .replace(API_KEY_PATTERN, "[REDACTED]")
    .replace(EMAIL_PATTERN, "[REDACTED]")
    .replace(PHONE_PATTERN, "[REDACTED]")
    .replace(INDIAN_MOBILE_PATTERN, "[REDACTED]");
}

function redactInner(value: unknown, seen: Set<object>, depth: number): unknown {
  if (depth > 8) return "[TRUNCATED]";
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value !== "object") return "[REDACTED]";

  if (seen.has(value)) return "[CIRCULAR]";
  seen.add(value);
  try {
    if (value instanceof Error) {
      const errObj: Record<string, unknown> = {
        name: value.name,
        message: "[REDACTED]",
      };
      const code = (value as { code?: unknown }).code;
      if (typeof code === "string") errObj.code = code;
      if ("cause" in value && value.cause !== undefined) {
        errObj.cause = redactInner(value.cause, seen, depth + 1);
      }
      return errObj;
    }
    if (Array.isArray(value)) {
      return value.map((item) => redactInner(item, seen, depth + 1));
    }
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = redactInner(entry, seen, depth + 1);
      }
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

export function redact(value: unknown): unknown {
  return redactInner(value, new Set(), 0);
}
