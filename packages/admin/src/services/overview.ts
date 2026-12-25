/** Only the sections the person's capabilities allow are present. */
import { LATER_CAPABILITIES } from "@arthaveda/core";
import { listControls, listRevisions } from "@arthaveda/database";
import type { AdminActor, AdminRequest } from "../guard.ts";
import { auditOf, configStore } from "../runtime.ts";
import { isRecoveryHold, releaseHistory } from "./configuration.ts";
import { memberState } from "./members.ts";

const NEW_CODES: ReadonlySet<string> = new Set([
  "mfa.recovery_codes_created",
  "mfa.recovery_codes_replaced",
]);

export async function overview(request: AdminRequest, actor: AdminActor) {
  const { runtime } = request;
  const factors = await runtime.identity.forSession(actor.cookie.secret).factors();
  const later = LATER_CAPABILITIES.filter((c) => actor.capabilities.has(c));

  const configuration = async () => {
    const store = configStore(runtime);
    const [{ releases }, revisions, controls] = await Promise.all([
      releaseHistory(request, new URLSearchParams()),
      listRevisions(store, ["draft", "in_review"]),
      listControls(store),
    ]);
    const head = releases[0];
    return {
      activation: head?.activation ?? 0,
      releaseNumber: head?.releaseNumber ?? null,
      publishedAt: head?.at ?? null,
      publishedBy: head?.actorId ?? null,
      publishedByName: head?.actorName ?? null,
      inReview: revisions.filter((r) => r.status === "in_review").length,
      drafts: revisions.filter((r) => r.status === "draft").length,
      orderingRecoveryHold: controls.flags.some(isRecoveryHold),
      flags: controls.flags.map((f) => ({
        flagKey: f.flagKey,
        scope: f.scope,
        scopeId: f.scopeId,
        isEnabled: f.isEnabled,
      })),
      languages: controls.languages.map((l) => ({
        code: l.code,
        englishName: l.englishName,
        status: l.status,
      })),
      providers: controls.providers.map((p) => ({ providerKey: p.providerKey, mode: p.mode })),
    };
  };
  const members = async () => {
    const state = await memberState(runtime);
    return {
      count: state.live.length,
      withoutMfa: state.live.filter((m) => !m.mfa).length,
      differences: state.differences.length,
      unfinished: state.unfinished.length,
    };
  };

  /**
   * Codes from before the newest authenticator app may still work. Setting it up replaces them, but
   * that last step can fail, so this is said until it was done.
   */
  const codesAreOld = async () => {
    if (!factors.recoveryCode) return false;
    const { records } = await auditOf(runtime).list({ actorId: actor.userId, group: "mfa" });
    const app = records.find(({ actionCode }) => actionCode === "mfa.enrolled");
    const codes = records.find(({ actionCode }) => NEW_CODES.has(actionCode));
    // Entries of the same moment have no order. Codes are only ever made after the app.
    return app !== undefined && (codes === undefined || codes.occurredAt < app.occurredAt);
  };

  /** A part that cannot be read is null, never a zero. The other parts stay. */
  const part = <T>(run: () => Promise<T>) => run().catch(() => null);

  return {
    recoveryCodesMissing: !factors.recoveryCode,
    recoveryCodesOld: await part(codesAreOld),
    hasLaterTools: later.length > 0,
    ...(actor.capabilities.has("config.read") ? { configuration: await part(configuration) } : {}),
    ...(actor.capabilities.has("members.read") ? { members: await part(members) } : {}),
  };
}
