import { redact } from "./redact.ts";

export const ALLOWED_LOG_KEYS = [
  "time",
  "level",
  "event",
  "requestId",
  "functionId",
  "jobId",
  "stage",
  "attempt",
  "durationMs",
  "code",
] as const;

export type LogKey = (typeof ALLOWED_LOG_KEYS)[number];
export type LogLevel = "info" | "warn" | "error";

export type LogEntry = {
  readonly time: string;
  readonly level: LogLevel;
  readonly event: string;
  readonly requestId?: string;
  readonly functionId?: string;
  readonly jobId?: string;
  readonly stage?: string;
  readonly attempt?: number;
  readonly durationMs?: number;
  readonly code?: string;
};

export interface Logger {
  write(entry: Record<string, unknown>): void;
}

const ALLOWED_SET = new Set<string>(ALLOWED_LOG_KEYS);

export function sanitizeLogEntry(entry: Record<string, unknown>): Record<string, string | number> {
  const clean: Record<string, string | number> = {};
  for (const key of ALLOWED_LOG_KEYS) {
    if (!ALLOWED_SET.has(key)) continue;
    const value = entry[key];
    if (typeof value === "string") {
      clean[key] = String(redact(value));
    } else if (typeof value === "number" && Number.isFinite(value)) {
      clean[key] = value;
    }
  }
  return clean;
}

export function createLogger(sink: (line: string) => void = (line) => console.log(line)): Logger {
  return {
    write(entry: Record<string, unknown>): void {
      sink(JSON.stringify(sanitizeLogEntry(entry)));
    },
  };
}
