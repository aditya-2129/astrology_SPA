/** Forged-request rules for everything except GET. See the implementation plan section 7. */
import { MAX_ADMIN_BODY_BYTES } from "@arthaveda/core";
import { ADMIN_REQUEST_HEADER } from "./contract.ts";
import { AdminError } from "./errors.ts";

export function assertSameOrigin(headers: Headers, origin: string): void {
  const site = headers.get("sec-fetch-site");
  const type = (headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (
    headers.get("origin") !== origin ||
    (site !== null && site !== "same-origin") ||
    type !== "application/json" ||
    headers.get(ADMIN_REQUEST_HEADER) !== "1"
  ) {
    throw new AdminError("bad_origin");
  }
}

/** An empty body counts as `{}`. Reading stops as soon as the limit is passed. */
export async function readJsonBody(request: Request): Promise<unknown> {
  const tooLarge = () => new AdminError("invalid_request");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_ADMIN_BODY_BYTES) throw tooLarge();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.byteLength;
      if (size > MAX_ADMIN_BODY_BYTES) throw tooLarge();
      chunks.push(chunk);
    }
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new AdminError("invalid_request");
  }
}
