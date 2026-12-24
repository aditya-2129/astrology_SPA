/** Audit reading, newest first, 50 per page. */
import { AUDIT_ACTION_GROUPS, type AuditGroup } from "@arthaveda/core";
import { listControls, type AuditRecord } from "@arthaveda/database";
import { AdminError } from "../errors.ts";
import type { AdminRequest } from "../guard.ts";
import { ROW_ID, omit } from "../input.ts";
import { auditOf, configStore } from "../runtime.ts";
import { memberNames } from "./configuration.ts";

export function activityView(record: AuditRecord) {
  const detail = omit(record.detail, "requestHash");
  return {
    id: record.id,
    actorType: record.actorType,
    actorId: record.actorId,
    action: record.actionCode,
    resourceType: record.resourceType,
    resourceId: record.resourceId,
    outcome: record.outcome,
    detail,
    occurredAt: record.occurredAt,
  };
}

export async function listActivity(request: AdminRequest, query: URLSearchParams) {
  const refuse = () => new AdminError("invalid_request");
  if ([...query.keys()].some((k) => !["group", "actor", "resource", "cursor"].includes(k))) {
    throw refuse();
  }
  const group = query.get("group");
  if (group !== null && !Object.hasOwn(AUDIT_ACTION_GROUPS, group)) throw refuse();
  const actor = query.get("actor");
  if (actor !== null && !ROW_ID.test(actor)) throw refuse();
  const resource = query.get("resource");
  const parts = resource === null ? null : /^([a-z]{1,20}):([A-Za-z0-9_.-]{1,36})$/.exec(resource);
  if (resource !== null && !parts) throw refuse();
  const cursor = query.get("cursor");
  if (cursor !== null && !ROW_ID.test(cursor)) throw refuse();
  const { records, nextCursor } = await auditOf(request.runtime).list({
    ...(group !== null ? { group: group as AuditGroup } : {}),
    ...(actor !== null ? { actorId: actor } : {}),
    ...(parts ? { resource: { type: parts[1]!, id: parts[2]! } } : {}),
    ...(cursor !== null ? { cursor } : {}),
  });
  const [nameOf, controls] = await Promise.all([
    memberNames(request.runtime),
    listControls(configStore(request.runtime)),
  ]);
  // A control row is named by an opaque ID: say which switch, language or provider it was.
  const targets = new Map<string, string>([
    ...controls.flags.map((f) => [f.id, f.flagKey] as const),
    ...controls.languages.map((l) => [l.id, l.englishName] as const),
    ...controls.providers.map((p) => [p.id, p.providerKey] as const),
  ]);
  return {
    records: records.map((r) => ({
      ...activityView(r),
      actorName: nameOf(r.actorId),
      targetName: targets.get(r.resourceId) ?? null,
    })),
    nextCursor,
  };
}
