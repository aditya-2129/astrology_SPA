/**
 * Admin access ends in our own guard, by raising the person's session number. Ending the identity
 * service's own sessions as well is an extra that it may refuse: that needs no further permission
 * and changes nothing about admin access.
 */
import { IdentityError } from "@arthaveda/core";
import type { AdminRequest } from "../guard.ts";
import { auditOf } from "../runtime.ts";

/** Never throws. True when the identity service confirmed it. Either answer gets an audit row. */
export async function endServiceSessions(
  request: AdminRequest,
  actorId: string,
  target: { readonly type: "user" | "member"; readonly id: string },
  end: () => Promise<void>,
  rowId?: string,
): Promise<boolean> {
  let reason: "refused" | "unknown_outcome" | null = null;
  try {
    await end();
  } catch (error) {
    const lost = error instanceof IdentityError && error.code === "unknown_outcome";
    reason = lost ? "unknown_outcome" : "refused";
  }
  await auditOf(request.runtime).appendBestEffort(
    {
      actorType: "admin",
      actorId,
      actionCode: "session.service_ended",
      resourceType: target.type,
      resourceId: target.id,
      outcome: reason ? "failed" : "success",
      ...(reason ? { detail: { reason } } : {}),
      requestId: request.requestId,
    },
    request.runtime.logger,
    rowId,
  );
  return reason === null;
}
