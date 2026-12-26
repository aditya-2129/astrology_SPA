/** Forged-request rules for everything except GET. See the implementation plan section 7. */
import { MAX_ADMIN_BODY_BYTES, isOwnJsonRequest, readLimitedJson } from "@arthaveda/core";
import { ADMIN_REQUEST_HEADER } from "./contract.ts";
import { AdminError } from "./errors.ts";

export function assertSameOrigin(headers: Headers, origin: string): void {
  if (!isOwnJsonRequest(headers, origin, ADMIN_REQUEST_HEADER)) throw new AdminError("bad_origin");
}

/** An empty body counts as `{}`. Reading stops as soon as the limit is passed. */
export async function readJsonBody(
  request: Request,
  limit = MAX_ADMIN_BODY_BYTES,
): Promise<unknown> {
  try {
    return await readLimitedJson(request, limit);
  } catch (error) {
    if ((error as { code?: unknown }).code === "invalid_request") {
      throw new AdminError("invalid_request");
    }
    throw error;
  }
}
