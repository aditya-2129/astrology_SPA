export interface RawRequestLike {
  readonly method?: string;
  readonly body?: unknown;
  readonly bodyText?: string;
  readonly headers?: Record<string, string | undefined>;
}

export function readRawBody(req: RawRequestLike): string {
  if (typeof req.bodyText === "string") return req.bodyText.trim();
  if (typeof req.body === "string") return req.body.trim();
  return "";
}
