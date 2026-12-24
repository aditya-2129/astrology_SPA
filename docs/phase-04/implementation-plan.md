# Phase 04 | Implementation plan

Admin sign-in, permissions and dashboard foundation. Written 24 December 2026 for steps 2 to 7.

**Scope: local work with made-up identities and simulated services.** No hosted access of any kind, no deployment, no spending, no commits. Hosted work is planned in step 6 and needs separate owner approval. Not in this phase: customer sign-in, checkout, reports, order management, analytics, live providers, payments.

If you change something decided here, update this file in the same step and say so in your closing comment.

**Revision 1, 24 December 2026 (owner's decisions).** One owner account, never two. Access no longer depends on audit rows. Sessions end through our own check. Only a password plus the authenticator app or a recovery code is accepted. Hosted sign-in can be tested without a public site (section 16). Sections 2, 3, 5, 6, 9, 11 and 13 to 16 are updated.

## 0. The design in brief

- The browser talks only to our Next.js server. Our server talks to Appwrite. The browser never receives an Appwrite session, key or role.
- One sealed cookie holds the Appwrite session secret and timestamps. It never holds a role. Every protected request asks Appwrite again who this is, whether MFA was completed and what the team membership says.
- All admin server logic is in a new workspace, `packages/admin`. Web routes and pages are thin.
- Configuration changes and their audit entry are saved in **one database transaction**. If the audit entry cannot be saved, the change does not happen.
- No third-party dependency is added. The new workspace only adds a local link to the lockfile.

```text
browser ── /admin pages, /api/admin/* ──> apps/web (thin)
                                             │ imports only @arthaveda/admin
                                             v
                                        packages/admin
                        guard · sessions · throttle · audited changes
                          │                                  │
                          v                                  v
                  IdentityPort (core)                 packages/database
                   │            │                 repositories, scopedStore
            simulated       Appwrite adapter             RowStore
         (packages/admin)  (database/appwrite)      (memory or Appwrite)
```

## 1. Appwrite facts

Every row is **documented, not verified on our project**. "SDK" means the documentation comments shipped in the installed `node-appwrite` 33.1.0 (`node_modules/node-appwrite/dist/services/*.d.ts` and `models.d.ts`). The online server Account reference returned an error on 24 December 2026, so per-route rate limits were not read.

| Topic                              | What is documented                                                                                                                                                                                                                                                                                                              | Source                                                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Server-side session                | The server calls `createEmailPasswordSession` with an API key that has `sessions.write`. The returned `secret` (present only when a key was used) becomes the session for a second, per-request client. Never share that client between requests                                                                                | [SSR login](https://appwrite.io/docs/products/auth/server-side-rendering), SDK `Session.secret`                                         |
| Adding an authenticator            | `createMFAAuthenticator({type:"totp"})` returns `secret` and `uri`. `updateMFAAuthenticator({type, otp})` verifies it. `updateMFA({mfa:true})` turns MFA on. It is enforced only once the account has more than one factor                                                                                                      | [MFA](https://appwrite.io/docs/products/auth/mfa)                                                                                       |
| Completing MFA at sign-in          | `createMFAChallenge({factor:"totp"})`, then `updateMFAChallenge({challengeId, otp})`                                                                                                                                                                                                                                            | [MFA](https://appwrite.io/docs/products/auth/mfa)                                                                                       |
| Knowing that MFA was completed     | With MFA enforced and incomplete, `account.get()` fails with `user_more_factors_required`. The session also has `factors` and `mfaUpdatedAt`, "most recent date when the session successfully passed MFA challenge". **Before MFA is enforced a password-only session passes `account.get()`, so that call alone is not proof** | [MFA](https://appwrite.io/docs/products/auth/mfa), SDK `Session`                                                                        |
| Enrolment is not a challenge       | Verifying a new authenticator does not count as passing a challenge                                                                                                                                                                                                                                                             | [appwrite#15951](https://github.com/appwrite/appwrite/pull/15951), merged source change, not documentation                              |
| Recovery codes                     | Single-use, shown when generated, used through a challenge with factor `recoverycode` (the SDK comment spells it `recoveryCode`: use the SDK enum). Generated once with `createMFARecoveryCodes`, replaced with `updateMFARecoveryCodes`, which needs a recent challenge                                                        | [MFA](https://appwrite.io/docs/products/auth/mfa), SDK                                                                                  |
| Reuse of a TOTP code               | Not documented. We do our own check (section 7)                                                                                                                                                                                                                                                                                 | None                                                                                                                                    |
| Re-authentication                  | There is no separate "confirm password" call. A new MFA challenge on the current session refreshes `mfaUpdatedAt`. Some account calls refuse with `user_challenge_required` when the last challenge is too old. That time limit is not documented                                                                               | SDK, [appwrite#15057](https://github.com/appwrite/appwrite/pull/15057)                                                                  |
| Session length                     | Project policy, 5 seconds to one year. `createEmailPasswordSession` accepts a shorter `duration`, at least 60 seconds                                                                                                                                                                                                           | [Policies](https://appwrite.io/docs/partners/project/policies), SDK                                                                     |
| Revocation                         | `deleteSession`, `deleteSessions` for oneself, `users.deleteSessions` for another user. A policy ends sessions when the password changes. The Console can sign out everyone                                                                                                                                                     | [Security](https://appwrite.io/docs/products/auth/security), SDK                                                                        |
| Adding a team member without email | With a server SDK and API key the member is "added automatically" with an active membership. No email, no acceptance                                                                                                                                                                                                            | [Team invites](https://appwrite.io/docs/products/auth/team-invites)                                                                     |
| Who manages members                | Only the team role `owner`, or an API key with `teams.write`                                                                                                                                                                                                                                                                    | [Teams](https://appwrite.io/docs/products/auth/teams), SDK `updateMembership`                                                           |
| Key scopes                         | `sessions.write` is "create, update, and delete user sessions". `teams.read`, `teams.write`, `users.read`, `users.write`, `rows.read` and `rows.write` exist. Keys cannot be limited to a table or a user                                                                                                                       | [API keys](https://appwrite.io/docs/advanced/platform/api-keys)                                                                         |
| Key on Appwrite Sites              | Each server request receives a short-lived key in `x-appwrite-key`, limited to the scopes given to the site. A new site has none                                                                                                                                                                                                | [Sites](https://appwrite.io/docs/products/sites/develop)                                                                                |
| Visitor address on Sites           | `x-appwrite-client-ip` is set by Appwrite and replaces what a visitor sent. Other address headers can be forged                                                                                                                                                                                                                 | [Sites](https://appwrite.io/docs/products/sites/develop)                                                                                |
| Rate limits                        | Not applied to a server SDK using an API key, so **our own limits must do this work**                                                                                                                                                                                                                                           | [Rate limits](https://appwrite.io/docs/advanced/security/rate-limits)                                                                   |
| Public sign-up                     | Once email/password is on, the public client call `account.create` can create ordinary accounts. The documentation gives no "sign-in only" switch. The `user-limit` policy rejects new sign-ups at the limit. Whether it also blocks accounts made in the Console or by key is not stated. Email policies only filter addresses | [Email/password](https://appwrite.io/docs/products/auth/email-password), [Policies](https://appwrite.io/docs/partners/project/policies) |
| Free plan                          | 75,000 monthly active users, 2 Functions, 1 database and 1 bucket per project, pause after one week of inactivity, freeze at a limit. The pages do not say whether MFA or teams are excluded from Free. A database quota of 500,000 reads and 250,000 writes a month matches what the billing page showed in Phase 03           | [Pricing](https://appwrite.io/pricing), [database pricing](https://appwrite.io/blog/post/announcing-database-reads-and-writes-pricing)  |

An ordinary account made through public sign-up gets nothing: it is not in the team, every table has permissions `[]`, and Function execute access is `[]`.

**To verify on the project later (step 6 copies this list into the hosted plan):**

1. `sessions.write` returns `secret` and also allows `users.deleteSessions`.
2. `factors` and `mfaUpdatedAt` after password, after enrolment, after a TOTP challenge and after a recovery code.
3. `getSession("current")` before MFA is complete.
4. Reuse of a TOTP code.
5. Whether calls with a user session from our server are rate limited by our server's address.
6. An owner's session can change and remove a membership.
7. The user limit against accounts made in the Console.
8. MFA works on Free.
9. A transaction that writes `settings` and `audit_logs` together.

## 2. Sign-in and sessions

### Cookie

| Property      | Value                                                                                                                                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Name          | `__Host-av_admin`. In simulated mode `av_admin_sim`                                                                                                                                                                            |
| Attributes    | `HttpOnly; Secure; SameSite=Strict; Path=/`, no `Domain`. `Secure` is also set in simulated mode: Chromium is expected to accept it on loopback (a guess, step 4 proves it in Playwright)                                      |
| Content       | AES-256-GCM sealed JSON: `{v, secret, sessionId, userId, tag, issuedAt, seenAt, via, epoch}`. `epoch` is the person's session number (section 5). `via` is `password`, `totp` or `recovery` and can only reduce access         |
| Key           | Derived with HKDF from `ARTHAVEDA_ADMIN_SECRET`. The cookie name is the additional authenticated data                                                                                                                          |
| Device cookie | `__Host-av_admin_device` (`av_admin_device_sim`): sealed `{v, accountTag, deviceId}`, 90 days, same attributes. Set after a completed MFA sign-in. It grants no access. It only selects a separate attempt counter (section 7) |

A cookie that cannot be opened, has an unknown version or is too old counts as no cookie, and is cleared.

### Time limits (constants in `packages/core/src/admin/limits.ts`, not configurable)

| Limit                  | Value      | Enforced by                                 |
| ---------------------- | ---------- | ------------------------------------------- |
| Before MFA is complete | 10 minutes | `issuedAt`                                  |
| Idle                   | 30 minutes | `seenAt`                                    |
| Absolute               | 8 hours    | `duration` sent to Appwrite, and `issuedAt` |
| Fresh authentication   | 10 minutes | Appwrite's `mfaUpdatedAt`, never the cookie |

Pages cannot set cookies, so `seenAt` moves only in API responses. The page shell calls `POST /api/admin/session/touch` after real user input, at most once every 5 minutes. A timer alone must never extend a session. On idle or absolute expiry the server also deletes the Appwrite session (best effort).

### Flow

1. **Password.** Check the origin, reserve an attempt, then create the session. Check membership of `arthaveda-admins` **before** answering. A wrong password, an unknown email, an ordinary user and a removed member all get the same `401 signin_failed`, after the same minimum time of 1 second. For a non-member the new Appwrite session is deleted.
2. The answer is `next: "verify"` if the account has a verified authenticator, otherwise `next: "enrol"`.
3. **Verify.** Reserve an MFA attempt, create the challenge and complete it in one request, then read the session back and apply the MFA rule below. After 5 wrong codes in one session, delete the session: the person starts again.
4. **First enrolment.** Allowed only while an enrolment grant is open (section 5).
   1. Start: returns the setup key and the `otpauth:` link, once, `no-store`.
   2. Confirm the first code, then turn MFA on.
   3. The person enters the **next** code, which completes a real challenge. The screen must say to wait for a new code, because the first one is used up.
   4. Recovery codes are created and shown once. The person confirms they are saved.

   No admin page, data or capability is available until 4.3 succeeds. If someone leaves during 4.4, the overview shows a warning and the account page can replace the codes.

5. **Sign out** deletes the Appwrite session and clears the cookie. It always clears the cookie, even if Appwrite or the audit log cannot be reached.

**MFA rule.** Complete means all of: `user.mfa` is true, `mfaUpdatedAt` is a valid time not earlier than the session's creation, and `factors` holds `password` and the factor named in the cookie (`totp` or `recoverycode`) **and nothing else**. The project offers email and phone codes as factors. They never count, not even next to an accepted one. `user_more_factors_required` means incomplete. Anything unexpected means incomplete. The exact factor names Appwrite returns are not verified on the project: a different spelling would refuse sign-in, never allow it.

**Fresh authentication** is a new TOTP challenge on the current session through `POST /api/admin/session/confirm`. A recovery code does not count. After signing in with one, the person has their normal access, but nothing that needs fresh authentication, except replacing their authenticator or recovery codes. Passing a TOTP challenge lifts this.

**No QR code in this phase.** Showing one needs a new dependency, or sending the authenticator secret to an image service. The setup key (in groups of four) and an "Open in authenticator app" link work in every authenticator.

## 3. Request guard

```ts
// packages/admin/src/guard.ts
requireAdmin(request: AdminRequest, capability: Capability, options?: { fresh?: boolean }): Promise<AdminActor>
// AdminActor = { userId, roles, capabilities, sessionId, freshUntil: string | null, via }
```

Checks, in this order. The first failure ends the request:

| #   | Check                                                                                                                                                                                   | Failure                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 1   | Admin is configured (section 9)                                                                                                                                                         | `503 admin_unavailable`                            |
| 2   | For anything except GET: origin rules (section 7)                                                                                                                                       | `403 bad_origin`                                   |
| 3   | Cookie opens and is within its limits                                                                                                                                                   | `401 session_required`                             |
| 4   | Appwrite confirms the session and the user, the user is enabled, and the user ID equals the cookie's                                                                                    | `401 session_required`                             |
| 5   | MFA rule                                                                                                                                                                                | `403 mfa_required`                                 |
| 6   | Exactly one membership in team ID `arthaveda-admins`, `confirm` true, same user ID. Our own record of the person can be trusted, has a role, and its session number equals the cookie's | `401 session_required`, and the session is deleted |
| 6a  | Our record says the authenticator was set up here                                                                                                                                       | `403 mfa_required`                                 |
| 7   | At least one known role that **both** the membership and our record have. Unknown role names are ignored                                                                                | `403 forbidden`                                    |
| 8   | The roles include the capability                                                                                                                                                        | `403 forbidden`, audited                           |
| 9   | If `fresh`: `mfaUpdatedAt` is within 10 minutes and `via` is not `recovery` (except the two routes marked "recovery allowed" in section 11)                                             | `403 fresh_auth_required`                          |

- Appwrite is unreachable, answers slowly (5 seconds) or answers in an unexpected shape: `503 unavailable`. Never allow.
- Nothing is remembered between requests. Within one page render the result may be shared with React `cache()`.
- **Every page and every route calls the guard itself.** A layout does not run again on each navigation, so a check in a layout is not protection. Do not use `proxy.ts` for authorisation.
- Because Appwrite and our record are read every time, sign-out, revocation, a removed member and a changed role take effect on the next request.

## 4. Roles and capabilities

A code-owned map in `packages/core/src/admin/capabilities.ts`. A database row can never create a capability. Someone with several roles has the union.

| Capability                                                                         | owner | administrator | content | support | reviewer | analyst |
| ---------------------------------------------------------------------------------- | ----- | ------------- | ------- | ------- | -------- | ------- |
| `overview.read`, `account.self`                                                    | yes   | yes           | yes     | yes     | yes      | yes     |
| `config.read`                                                                      | yes   | yes           | yes     |         |          |         |
| `content.draft`: draft and submit `site.notice`, `report.chapters`, `report.rules` | yes   | yes           | yes     |         |          |         |
| `config.draft`: draft and submit every editable setting                            | yes   | yes           |         |         |          |         |
| `config.publish`: publish, roll back, retire                                       | yes   | yes           |         |         |          |         |
| `controls.write`: flags, languages, providers                                      | yes   | yes           |         |         |          |         |
| `audit.read`                                                                       | yes   |               |         |         |          |         |
| `members.read`, `members.manage`                                                   | yes   |               |         |         |          |         |

Named now, **no workflow, page or route in this phase** (`LATER_CAPABILITIES`):

| Capability                                          | Roles                         | Phase  |
| --------------------------------------------------- | ----------------------------- | ------ |
| `catalogue.manage`                                  | owner, administrator          | 14, 18 |
| `orders.manage`, `jobs.recover`                     | owner, administrator          | 18     |
| `orders.lookup`, `delivery.resend`, `tokens.revoke` | owner, administrator, support | 18     |
| `reviews.read`, `reviews.decide`                    | reviewer                      | 18     |
| `analytics.read`                                    | analyst                       | 19     |

This follows [permissions.md](../phase-02/permissions.md) section 3. That document does not give the audit log to administrators, so only the owner reads it. Support, reviewer and analyst see an overview that says their tools arrive in a later phase, and no configuration, member or audit data.

## 5. Owner provisioning and membership

### First owner (repeatable; hosted use needs approval)

1. The owner creates the user in the Appwrite Console and types the email and password there. **Our tools never see them.**
2. The owner copies the user ID and runs `provision-owner --user-id <id>`. The command creates a confirmed membership with role `owner` (no email is sent) and opens an enrolment grant.
3. The owner signs in within 60 minutes and enrols the authenticator.

Running it again for the same person changes nothing and reports `already_provisioned`. If the grant ran out, `open-enrolment --user-id <id>` opens a new one.

### Our record of each member

One row per person in `settings`: scope `system`, key `admin.member`, row ID `adm_` plus a hash. It holds the role, whether the authenticator was set up here, until when setup is open, and the session number. No name, email or address. **No new table and no change to migration `0007`.**

- **Saved with its audit row in one transaction.** Both are saved or neither is. The row names that audit row, and the audit row holds the state's checksum.
- **Trusted only if the two agree.** A missing, damaged or disagreeing record gives no access and logs `member_state_refused`. When the state is older than 24 months, its audit row may be gone.
- **Two changes at once:** the store has no conditional update, so each change also creates a guard row named after the current revision. The second one conflicts and is applied again to the new state.
- **Only member code can write it.** The store identity `admin_members` may write rows starting `adm_` in `settings`, and no others. Every other identity is refused those rows. The settings screens never show or edit them.
- **Closed, not deleted,** when a person is removed.
- **A role given outside this app gives nothing** until the owner accepts it. An owner made outside is never accepted.

### Ending sessions

The record's session number is sealed into the cookie at sign-in and compared on every request. **Sign out everywhere**, removal, a role change and replacing the authenticator raise it, so every older cookie stops working on its next request. **Sign out other devices** raises it too and gives the current browser a new cookie.

Ending Appwrite's own sessions is then tried as an extra. If Appwrite refuses or does not answer, admin access has still ended, the person sees that the sign-in service did not confirm it, and Activity holds both facts: `member.signed_out` (or the change) and `session.service_ended` with its outcome. **No further permission is needed, and `users.write` is never asked for.** What remains in that case is an Appwrite session that no browser holds: its secret exists only inside our sealed cookie. It ends within 8 hours.

**Enrolment grant.** `enrolmentOpenUntil` in the person's record, 60 minutes after it was opened, with an audit row `mfa.enrolment_opened`. Without it a password-only account cannot enrol, so a stolen password for an account that has not enrolled is not enough. A member added directly in the Console has no grant either. The second step also refuses an authenticator our record does not know, because Appwrite itself does not know our grant.

### Commands added to the infrastructure CLI

| Command                                      | Kind  | Does                                                                                                                                                                                        |
| -------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `provision-owner --user-id`                  | write | As above. Refuses while anyone else is owner, in the team or in our record                                                                                                                  |
| `replace-owner --user-id --previous-user-id` | write | After a total lockout, once the old membership was removed in the Console. Closes the old record first, then adds the new owner. Refuses while another owner is in the team. Safe to repeat |
| `provision-member --user-id --role`          | write | Adds a non-owner member and opens enrolment                                                                                                                                                 |
| `open-enrolment --user-id`                   | write | Existing member without a completed enrolment only                                                                                                                                          |
| `check-members`                              | read  | Compares the live members with our record                                                                                                                                                   |

- All use the existing gate, including the plan hash for writes. In this phase they run with `--target mock` only.
- The operator key needs `teams.read`, `teams.write`, `rows.read` and `rows.write`, which [permissions.md](../phase-02/permissions.md) section 4 already lists for the migration key.
- `check-members` prints counts, codes and opaque user IDs only. It fails when there is no confirmed owner, more than one owner, an unknown role, a member or role that differs from our record (`unexpected_member`, `unexpected_role`), or a record that cannot be trusted (`member_state_invalid`). It warns about members without MFA.
- No member ID is stored in the repository. `ADMIN_TEAM.members` stays `[]`, and it still means "the repository names no members". Change only the wording that says the team must be empty in Phase 02.

Step 3 note: `open-enrolment` also refuses a member whose membership does not match our record. Hosted data commands, including `restore-config`, refuse to run until `0007-audit` is applied, so step 6 applies it first.

### Member screen

Owner only, with fresh authentication for every change. It can list members, change a role, remove a member and sign a member out everywhere. **Adding** a member is a CLI step. That way the web server's key needs no `teams.write`: role changes and removals use the acting owner's own session, so Appwrite also checks that they are an owner.

- Nobody can remove or demote themselves. There is one owner, so the owner cannot be removed or demoted in the app at all. The rule underneath stays as a safeguard: an owner cannot be removed or demoted unless another confirmed owner with MFA remains.
- Two changes at the same moment, here or by the commands: each change first claims the next version of a `config.guard` row with scopeId `admin-members`, the same pattern as the `language-graph` guard. A second change is refused with `409 change_in_progress` while an earlier one has no recorded result and is under 2 minutes old. The live list is read again after the claim.

### Changes made outside our app

Someone with the Appwrite `owner` role, or with Console access, can change members without our audit log. This cannot be prevented. It is limited and made visible:

- One owner: the business owner. Never an administrator.
- The Appwrite session secret never reaches the browser, so an ordinary admin session cannot be used against Appwrite directly.
- The member screen, the overview and `check-members` compare live roles with our record and show "changed outside this app". The owner can acknowledge a difference. That is audited as `member.reconciled`.

### Recovery (step 3 writes this into `docs/phase-04/owner-provisioning.md`)

| Lost                                  | Way back                                                                                                                                                                                                                                                 |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Phone, codes available                | Sign in with a recovery code, then replace the authenticator on the account page. This opens a new enrolment grant, so an interruption can be recovered                                                                                                  |
| Phone and codes, or the whole account | There is no second owner. The owner removes the old membership and creates a new user in the Console, then the operator runs `replace-owner`. Console access is the final authority, so the Console account needs its own MFA and its own recovery codes |
| Password                              | A new password set by the owner in the Console. MFA still applies                                                                                                                                                                                        |

## 6. Audit

**Migration `0007-audit`** adds `audit_logs` exactly as in [database-schema.md](../phase-02/database-schema.md) section 11.3. The definition already exists in code with `phase: 4`. Migrations `0001` to `0006` do not change.

### Action codes

| Group         | Codes                                                                                                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in       | `signin.password`, `signin.mfa`, `signin.recovery`, `signin.throttled`, `session.confirmed`, `session.signed_out`, `session.others_signed_out`, `session.service_ended`                |
| MFA           | `mfa.enrolment_opened`, `mfa.enrolled`, `mfa.recovery_codes_created`, `mfa.recovery_codes_replaced`, `mfa.authenticator_removed`                                                       |
| Access        | `access.denied`                                                                                                                                                                        |
| Members       | `member.provisioned`, `member.role_changed`, `member.removed`, `member.signed_out`, `member.reconciled`. Each except `member.reconciled` also has a `.requested` form                  |
| Configuration | `config.draft_created`, `config.draft_updated`, `config.submitted`, `config.published`, `config.rolled_back`, `config.retired`, `flag.changed`, `language.changed`, `provider.changed` |

A change that is refused or does not go through is recorded as `<action>.refused`, for the actions listed below. It has its own code so that a count or search for the change never takes an attempt for it.

### Refused and failed changes

One table in `packages/admin/src/refusals.ts` decides this. A row holds the person, the action, the outcome, a reason code, and the thing concerned **only if it exists** (otherwise its kind, such as `member`). Nothing that was sent is stored. There is one row per person, action, reason, thing and hour. A row that cannot be saved is logged as `audit_write_failed`; the refusal the person sees does not change and nothing is saved.

`denied` means a rule stopped the person. `failed` means the change could not be completed.

| Endpoint                                        | Recorded as `denied`                                                                           | Recorded as `failed`                                                                                               | Returned but not recorded here                                                     |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| POST `settings/drafts`                          | `forbidden`, `locked_setting`, `reserved` (reserved key or `system` scope)                     | none                                                                                                               | `invalid_request`, `config_invalid`, `not_found`, `idempotency_mismatch`           |
| PATCH `settings/drafts/[id]`, POST `.../submit` | `forbidden`, `locked_setting`, `reserved` (hidden row)                                         | none                                                                                                               | the above, `stale`, `invalid_transition`                                           |
| POST `releases/publish`, `releases/rollback`    | `self_approval`, `locked_setting`, `reserved`, `fresh_auth_required`                           | `stale`, `invalid_transition`, `not_found`, `config_invalid`, `idempotency_mismatch`, `limit`                      | `invalid_request`                                                                  |
| POST `settings/revisions/[id]/retire`           | `locked_setting`, `reserved`, `fresh_auth_required`                                            | as for publish                                                                                                     | `invalid_request`                                                                  |
| PUT `flags`, `languages`, `providers`           | `locked_setting` (recovery hold), `reserved` (`zz`, the probe provider), `fresh_auth_required` | `stale`, `not_found`, `config_invalid` (includes live mode), `idempotency_mismatch`, `invalid_transition`, `limit` | `invalid_request`                                                                  |
| PATCH, DELETE `members/[id]`                    | `owner_role`, `own_membership`, `not_an_owner`, `last_owner`, `fresh_auth_required`            | `stale`, `not_found`, `change_in_progress`, `idempotency_mismatch`                                                 | `invalid_request`                                                                  |
| POST `members/[id]/sign-out`, `.../reconcile`   | `fresh_auth_required`                                                                          | `not_found`, `stale`, `change_in_progress`, `idempotency_mismatch`                                                 | `invalid_request`                                                                  |
| POST `recovery-codes`, `authenticator/remove`   | `fresh_auth_required`                                                                          | none                                                                                                               | none                                                                               |
| POST `enrolment/start`, `enrolment/confirm`     | `enrolment_closed`                                                                             | none                                                                                                               | `invalid_request`, `invalid_transition`; wrong codes are already `signin.mfa` rows |
| POST `session/verify`                           | `enrolment_closed` (an authenticator not set up here)                                          | none                                                                                                               | `invalid_request`, `mfa_required`; wrong and blocked codes already have rows       |
| every guarded endpoint                          | a role without the capability, or no recognised role: `access.denied`                          | none                                                                                                               | see below                                                                          |

Left out, and why:

- `invalid_request`, and `config_invalid` or `not_found` on a draft: a form mistake. Nothing was attempted against a rule.
- `stale` and `invalid_transition` on drafts and submissions: two people editing text. Nothing live or anyone's access is affected, and publication is checked again.
- `session_required`, `mfa_required`, `bad_origin`, and `invalid_transition` for a sign-in step already passed: nobody is established as signed in, so a row could be added without limit. Sign-in has its own rows.
- `unavailable`: a server fault, logged by code. `unknown_outcome`: neither answer would be true; a member change stays listed as unfinished.
- `throttled`, `code_invalid`, `signin_failed`: already recorded by sign-in and code checks.
- POST `releases/preview`, `session`, `session/confirm`, `session/touch`, `session/others/sign-out`, DELETE `session` and every GET: they change no configuration, member, role or recovery setting. Publishing what a preview refused is recorded.

A member change that fails after it started keeps its earlier form: the action's own code with outcome `failed`.

### Safe details

`detailJson` accepts only these keys: `settingKey`, `scope`, `scopeId`, `version`, `rev`, `activation`, `releaseNumber`, `checksum`, `fields`, `fromRoles`, `toRoles`, `capability`, `reason`, `selfApproved`, `via`, `requestHash`. Values are integers, booleans, codes matching `^[A-Za-z0-9_.:*-]{1,64}$`, or lists of up to 20 such codes. Anything else is refused, not cleaned. No email, address, browser name, setting value, code, secret or free text. For a failed sign-in, `actorType` is `system`, `actorId` is `anonymous` and `resourceId` is the first 32 characters of the keyed account tag from section 7.

### When an audit write fails

| Event                                                                             | Behaviour                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Configuration, flag, language, provider                                           | Same transaction as the change. No audit row, no change                                                                                                                                                                                                                                         |
| Membership, authenticator and session changes in Appwrite (no shared transaction) | Write `.requested` first. If that fails, refuse. Make the change, then save our record with the result in one transaction. If that cannot be saved, answer `recorded: false`, show it, and list it as unfinished on the overview. Until then the person has no access, because the two disagree |
| Successful sign-in                                                                | Written before the signed-in cookie is issued. If it fails, delete the session and refuse                                                                                                                                                                                                       |
| Failed or throttled sign-in, denied access                                        | Still refused. Log the code `audit_write_failed`                                                                                                                                                                                                                                                |
| Sign-out                                                                          | Always completes. Log the code                                                                                                                                                                                                                                                                  |

### Audit rows also make repeated submissions safe

The row ID of a completed change is `aud_` plus 32 hex characters of SHA-256 over actor, action and idempotency key. The audited store wrapper works like this:

1. Before the change, look for that row. Found with the same `requestHash`: return the earlier result as `replayed: true`. Different hash: `409 idempotency_mismatch`.
2. Append the audit row to the operations of the repository's `commit`.
3. On a conflict, check whether the audit row now exists. If so, stop with the replay result, so the repository's retry loop cannot create a second draft.

A full publish uses at most 80 + 16 + 2 operations, so one audit row still fits the 100-operation limit.

`scopedStore` gets one new rule for every identity: on `audit_logs`, only `create` is allowed. `config_admin` gains read and write on `audit_logs`. A new identity, `admin_security`, may use only `audit_logs` and `usage_counters`. A third, `admin_members`, may use `audit_logs` and only the member records in `settings` (section 5). `web_server` stays empty.

**Reading.** The indexes start with resource, actor or action. "All activity" therefore queries with a list of all action codes and orders by `occurredAt`, 50 per page. No index is added.

**Retention: 24 months (decided).** The rule is now simply: **delete everything older than 24 months.** No row has to be kept, because access rests on the member records in section 5. The delivery engine's planned `retention_cleanup` job will do it in a later phase and record how many. The row store has no delete operation today, and this phase does not add one. Nothing is deleted now. A test deletes every old row with the clock moved past 24 months, then signs in, checks members, changes a role and recovers an account.

## 7. Abuse prevention

### Attempt limits

Stored in the approved `usage_counters` table, so they survive restarts and are shared by all server instances. Keys contain HMAC-SHA-256 tags made with a key derived from `ARTHAVEDA_ADMIN_SECRET`. No email or address is stored or logged. An IPv6 address counts by its /64 network.

| Counter                          | Limit                          | Applies to                                           |
| -------------------------------- | ------------------------------ | ---------------------------------------------------- |
| Password, account + address      | 5 per 15 minutes               | Browsers without a valid device cookie               |
| Password, address                | 10 per 15 minutes              | Same                                                 |
| Password, account, all addresses | 20 per hour                    | Same                                                 |
| Password, everyone               | 300 per hour                   | Same. Protects the Free plan's quota                 |
| Password, account + known device | 10 per 15 minutes              | Browsers with a valid device cookie for that account |
| MFA code, per session            | 5, then the session is deleted | Everyone                                             |
| MFA code, account                | 15 per hour                    | Browsers without a device cookie                     |
| MFA code, account + known device | 15 per hour                    | Known devices                                        |

- All attempts are counted **before** Appwrite is called, in one transaction, using the store's `increment` with `max`. Parallel requests cannot pass the limit. A counter conflict is retried three times, then refused as `429`.
- If counters cannot be read or written, sign-in answers `503`. It never continues uncounted.
- **Why this does not lock the owner out:** an attacker who uses up the account's or the global limit blocks only unknown browsers. The owner's own browser has a separate counter. An owner on a new device during an attack has to wait or use their known browser. That is an accepted limit.
- Each distinct lockout writes one `signin.throttled` row per window, not one per request.
- **Replayed codes:** a used code is claimed as a `usage_counters` row with an ID made from an HMAC of user and code. A second use conflicts and is refused, whatever Appwrite does.
- The address comes only from `x-appwrite-client-ip`, and only in Appwrite mode. In simulated mode it is the fixed value `loopback`, or an injected value in tests.

### Same response

Unknown account, wrong password, non-member and unconfirmed member: same status, body, cookies and minimum time. `429` is the same for real and made-up accounts, because the counter depends only on what was typed.

### Forged requests

Every request that is not GET must have all of: an `Origin` exactly equal to the configured origin, `Sec-Fetch-Site` equal to `same-origin` when present, `Content-Type: application/json`, header `x-arthaveda-admin: 1`, and a body of at most 64 KB. With `SameSite=Strict` this needs no extra token. GET never changes anything. Do not use Server Actions for admin changes: all changes go through the routes in section 11.

### Response headers

For `/admin/*` and `/api/admin/*`: `Cache-Control: private, no-store`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`, and a content security policy limited to `'self'` with `frame-ancestors 'none'`, `base-uri 'none'`, `form-action 'self'` and `object-src 'none'`. Next.js needs inline scripts, so `script-src` includes `'unsafe-inline'` (and `'unsafe-eval'` in development only). Step 6 decides whether a nonce is worth the extra work.

## 8. Configuration screens

They call the existing repository. No rule of the engine is copied, bypassed or loosened.

| Topic                       | Decision                                                                                                                                                                                                                                                                                                                     |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Conflicting edits           | Every edit sends `expectedRev`. `409 stale` keeps the person's text on screen next to the latest saved version. Nothing is overwritten automatically                                                                                                                                                                         |
| Approval                    | Preview returns `checksum` and `expectedActivation`. Publish, rollback and retire send back exactly what was reviewed. A difference gives `409 stale` and a new preview is needed                                                                                                                                            |
| Fresh authentication        | Needed for publish, rollback and retire. Not for drafts. Not for turning something off                                                                                                                                                                                                                                       |
| Flags, languages, providers | Take effect at once but can only tighten. Turning something on again also needs fresh authentication. The screen says that customers see it only after the next publish when the active release has it off                                                                                                                   |
| Locked                      | `spend.policy` and `privacy.policy` are shown and cannot be drafted (`403 locked_setting`). In `delivery.policy`, `websiteDownload`, `emailRequired` and `paidFallback` are shown as fixed. A provider's spending ceiling is fixed at 0, its mode is only `disabled` or `mock`, and only the **name** of its secret is shown |
| Hidden                      | Scope `system`, keys starting `config.`, unregistered keys such as `synthetic:check`, rows whose ID starts with `chk_`, language `zz`, and provider `synthetic-check`                                                                                                                                                        |
| Ordering recovery marker    | If `ordering.enabled` is off and `updatedBy` is `hosted-check`, the switch is read-only and names the `restore-config` command. An admin must not turn ordering on over a failed restoration. In every other case an edit records the person as `updatedBy`, so recovery correctly leaves it alone                           |
| Discarding a submission     | Submitted content is frozen. Retire it, or make a new version                                                                                                                                                                                                                                                                |

**Who may approve their own work.** The author is the person who last saved the draft, and only that person can submit it. If another confirmed member has `config.publish`, the author cannot publish it: `403 self_approval`. While there is no other such member, an **owner** may publish their own work, with fresh authentication, and the audit row says `selfApproved: true`. An administrator can never approve their own work. The member list is read at the time of publishing. Rows submitted by the seed have no human author, so any publisher may approve them.

## 9. Configuration of the admin area and the simulated identity service

Read from process environment variables only, never from `.env.local`. `ARTHAVEDA_MODE` keeps its meaning and stays `synthetic`.

| Variable                                                 | Meaning                                                                                                               |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `ARTHAVEDA_ADMIN_IDENTITY`                               | `off` (default), `simulated` or `appwrite`. Any other value means `off` and logs a code                               |
| `ARTHAVEDA_ADMIN_SECRET`                                 | Appwrite mode only. At least 32 random bytes, base64. The owner creates and enters it. Changing it signs everyone out |
| `ARTHAVEDA_ADMIN_ORIGIN`                                 | Appwrite mode only. The exact `https://` origin                                                                       |
| `APPWRITE_SITE_API_ENDPOINT`, `APPWRITE_SITE_PROJECT_ID` | Appwrite mode. Set by Appwrite Sites. The key is read from `x-appwrite-key` on each request                           |
| `ARTHAVEDA_ADMIN_SIM_SEED`                               | Simulated mode only. Any made-up text of 16 or more characters                                                        |
| `ARTHAVEDA_ADMIN_SIM_STATE`                              | Simulated mode only. Path of a made-up state file under `dist/`                                                       |

**Off or incomplete means unavailable.** `/admin` shows "Admin is not available" and every `/api/admin/*` route answers `503 admin_unavailable`. The public page keeps working.

Smallest key scopes for the web server in Appwrite mode: `sessions.write`, `teams.read`, `rows.read`, `rows.write`. No `users.*`, `teams.write`, `files.*` or `project.*`. Step 6 confirms this list.

### Simulated service

It implements the same `IdentityPort` in memory and behaves as section 1 describes: password sessions; `more_factors_required`; password-only access before MFA is on; enrolment that is not a challenge; real TOTP (RFC 6238, SHA-1, 6 digits, 30 seconds, one step either side) using `node:crypto`; codes that cannot be reused; challenges that expire; single-use recovery codes; a recent-challenge rule; session duration and deletion; and owner-only membership changes. Tests can inject a clock and faults (unreachable, slow, unexpected shape, outcome unknown).

Made-up accounts: `owner`, `administrator`, `content`, `support`, `reviewer`, `analyst`, `new-owner` (not enrolled, grant open), `late-owner` (not enrolled, grant expired), `unconfirmed`, and `outsider` (ordinary user). Emails are `<account>@example.test`. Passwords and authenticator secrets are **derived from the seed** and never written to a file, so the repository holds no credentials. Playwright and Vitest create a random seed for each run.

**It refuses to start unless every condition holds:**

- `ARTHAVEDA_ADMIN_IDENTITY` is exactly `simulated` and the seed is present.
- No non-empty variable starts with `APPWRITE_` or `ARTHAVEDA_INFRA_`, and `ARTHAVEDA_DATA_TARGET` is unset or `none`.
- The request's `Host` is `127.0.0.1` or `localhost`. This is checked on every request.

It is loaded with a dynamic import inside that branch only. Its source contains the marker `arthaveda-simulated-identity`, and `tests/build.mjs` fails if the marker, `@example.test` or `node-appwrite` appears in browser assets. Simulated pages show a "Simulated sign-in" label.

Keep the simulated state on `globalThis` under a `Symbol.for` key. Next.js can load a module more than once in one process, which would otherwise create separate sessions.

## 10. Files and interfaces

### Shared contracts (step 3 creates them, step 4 and 5 use them)

```ts
// packages/core/src/admin/identity.ts: types and error codes only
export type IdentityErrorCode =
  | "invalid_credentials"
  | "more_factors_required"
  | "invalid_code"
  | "challenge_expired"
  | "challenge_required"
  | "session_invalid"
  | "not_permitted"
  | "refused"
  | "not_found"
  | "unavailable"
  | "unknown_outcome";

export interface IdentitySession {
  readonly id: string;
  readonly userId: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly factors: readonly string[];
  readonly mfaUpdatedAt: string | null;
}
export interface IdentityUser {
  readonly id: string;
  readonly enabled: boolean;
  readonly mfa: boolean;
}
export interface AdminMembership {
  readonly id: string;
  readonly userId: string;
  readonly teamId: string;
  readonly confirmed: boolean;
  readonly mfa: boolean;
  readonly roles: readonly string[];
  readonly displayName: string;
}

export interface IdentityPort {
  // With the server key
  createPasswordSession(input: {
    email: string;
    password: string;
    durationSeconds: number;
  }): Promise<{ session: IdentitySession; secret: string }>;
  listMemberships(filter?: { userId: string }): Promise<readonly AdminMembership[]>;
  deleteUserSessions(userId: string): Promise<void>;
  // With the person's own session
  forSession(secret: string): SessionIdentity;
}
export interface SessionIdentity {
  current(): Promise<{ session: IdentitySession; user: IdentityUser }>;
  factors(): Promise<{ totp: boolean; recoveryCode: boolean }>;
  startAuthenticator(): Promise<{ setupKey: string; uri: string }>;
  confirmAuthenticator(code: string): Promise<void>;
  removeAuthenticator(): Promise<void>;
  enableMfa(): Promise<void>;
  completeChallenge(factor: "totp" | "recovery", code: string): Promise<void>;
  createRecoveryCodes(): Promise<readonly string[]>;
  replaceRecoveryCodes(): Promise<readonly string[]>;
  setMemberRoles(membershipId: string, roles: readonly string[]): Promise<void>;
  removeMember(membershipId: string): Promise<void>;
  signOut(scope: "current" | "others"): Promise<void>;
}
```

`listMemberships` always uses the fixed team ID. Errors are an `IdentityError` with a code and never carry Appwrite's message.

### Existing tests

Never weaken or skip one. One needs a precise adjustment: `tests/integration/migration-0006.test.ts` upgrades with _all_ migrations and expects `createdCount: 3`. Once `0007` exists, pass `migrations.filter((m) => m.order <= 6)` in that one case. Its assertions stay the same, and `migration-0007.test.ts` covers the next upgrade. Existing import rules in `tests/unit/boundaries.test.ts` stay: `apps/web` still may not import `node-appwrite` or `@arthaveda/database`.

## 11. Admin API (step 4 builds it, step 5 uses it)

All under `/api/admin`. Success: `{ ok: true, data }`. Failure: `{ ok: false, code, requestId }` plus `fields` for validation. No message text comes from Appwrite. Every change except the sign-in steps sends `idempotencyKey` (16 to 64 characters, created when the form opens and reused on retry).

| Method and path                               | Capability                       | Fresh                 | Body or query → data                                                                              |
| --------------------------------------------- | -------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------- |
| POST `session`                                | none                             |                       | `{email, password}` → `{next: "verify" \| "enrol"}`                                               |
| POST `session/verify`                         | pre-MFA                          |                       | `{factor: "totp" \| "recovery", code}` → `{next: "home"}`                                         |
| POST `enrolment/start`                        | pre-MFA + grant                  |                       | `{}` → `{setupKey, uri}`                                                                          |
| POST `enrolment/confirm`                      | pre-MFA + grant                  |                       | `{code}` → `{next: "verify_next_code"}`, then `session/verify`                                    |
| POST `recovery-codes`                         | `account.self`                   | yes, recovery allowed | `{}` → `{codes}`. Creates or replaces. Shown once                                                 |
| POST `authenticator/remove`                   | `account.self`                   | yes, recovery allowed | `{}` → `{next: "signin"}`                                                                         |
| POST `session/confirm`                        | `account.self`                   |                       | `{code}` → `{freshUntil}`                                                                         |
| POST `session/touch`                          | `account.self`                   |                       | `{}` → `{idleExpiresAt, absoluteExpiresAt}`                                                       |
| DELETE `session`                              | none                             |                       | → `{}`                                                                                            |
| POST `session/others/sign-out`                | `account.self`                   |                       | → `{recorded, serviceSessionsOpen?}`                                                              |
| GET `me`                                      | `account.self`                   |                       | → roles, capabilities, expiry times, `freshUntil`, `recoveryCodesMissing`                         |
| GET `overview`                                | `overview.read`                  |                       | → sections the capabilities allow                                                                 |
| GET `settings`                                | `config.read`                    |                       | → each registered key: active value, scope, open drafts, `locked`                                 |
| POST `settings/drafts`                        | by key                           |                       | `{scope, scopeId, key, value, isPublic}` → revision                                               |
| PATCH `settings/drafts/[id]`                  | by key                           |                       | `{expectedRev, value, isPublic}` → revision                                                       |
| POST `settings/drafts/[id]/submit`            | by key                           |                       | `{expectedRev}` → revision                                                                        |
| POST `releases/preview`                       | `config.publish`                 |                       | `{include, remove}` or `{toActivation}` → `{checksum, expectedActivation, changes, selfApproval}` |
| POST `releases/publish`                       | `config.publish`                 | yes                   | `{include, remove, approvedChecksum, expectedActivation}`                                         |
| POST `releases/rollback`                      | `config.publish`                 | yes                   | `{toActivation, approvedChecksum, expectedActivation}`                                            |
| POST `settings/revisions/[id]/retire`         | `config.publish`                 | yes                   | `{expectedRev, expectedActivation}`                                                               |
| GET `releases`                                | `config.read`                    |                       | `?before` → activation history                                                                    |
| GET and PUT `flags`, `languages`, `providers` | `config.read` / `controls.write` | to turn on            | `{expectedRev, ...record}`                                                                        |
| GET `members`                                 | `members.read`                   |                       | → members, differences, unfinished changes                                                        |
| PATCH and DELETE `members/[id]`               | `members.manage`                 | yes                   | `{role, expectedRoles}` / `{expectedRoles}`                                                       |
| POST `members/[id]/sign-out`                  | `members.manage`                 | yes                   | `{}`. All three member changes may answer `serviceSessionsOpen: true` (section 5)                 |
| POST `members/[id]/reconcile`                 | `members.manage`                 | yes                   | `{expectedRoles}`                                                                                 |
| GET `audit`                                   | `audit.read`                     |                       | `?group&actor&resource&cursor` → page of 50                                                       |

The two `enrolment` routes accept a session before MFA only, and need an open grant. Removing the authenticator ends every session, so replacing it starts with a new sign-in. Appwrite refuses to delete the last authenticator while its MFA switch is on (`user_authenticator_last_factor`, found in hosted check C20). Only on that exact answer, the adapter logs it, turns the switch off, deletes, and turns the switch back on if the deletion fails. Setting up the new authenticator turns it on again.

"By key" means `content.draft` for its three keys and `config.draft` for the rest. "Recovery allowed" means a challenge passed with a recovery code also counts.

| Status | Codes                                                                                                                                 |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `invalid_request`                                                                                                                     |
| 401    | `signin_failed`, `code_invalid`, `session_required`                                                                                   |
| 403    | `mfa_required`, `enrolment_closed`, `forbidden`, `fresh_auth_required`, `bad_origin`, `locked_setting`, `self_approval`, `last_owner` |
| 404    | `not_found`                                                                                                                           |
| 409    | `stale`, `idempotency_mismatch`, `invalid_transition`, `change_in_progress`, `duplicate_code`                                         |
| 422    | `config_invalid`, `limit`                                                                                                             |
| 429    | `throttled`, with `Retry-After`                                                                                                       |
| 502    | `service_refused` (added after hosted check C20)                                                                                      |
| 503    | `admin_unavailable`, `unavailable`, `unknown_outcome`                                                                                 |

## 12. Steps

Run in order. One person works in the folder at a time. Each step ends with its own tests and `npm.cmd run check`.

### Step 2 | Screen design (Designer)

**Writes** `docs/phase-04/design.md` and nothing else in the repository.

Screens: sign in; enter code (with "use a recovery code"); set up authenticator (key and link, first code, wait for next code); recovery codes; overview; settings list and editor; review and publish; release history and rollback; flags; languages; providers; members; activity; my account; admin unavailable; no permission.

**Done when**

- Every screen is described at 360 px and 1280 px, with its empty, loading, error, no-permission and unavailable states.
- There is final text for every code in section 11. Text for `signin_failed` does not hint whether the account exists.
- Conflict, expired session while editing, confirm-with-code, self-approval, recovery marker and "result unknown, check before retrying" each have a design.
- Navigation per role follows section 4. Keyboard order, focus after dialogs and errors, labels and contrast (WCAG 2.2 AA) are stated. Only installed packages are used.

### Step 3 | Audit log, owner provisioning, permission map (Backend)

| File                                                                                                    | Content                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/admin/capabilities.ts`                                                               | Roles, capabilities, `LATER_CAPABILITIES`, `capabilitiesFor(roles)`, `draftCapabilityFor(key)`, `LOCKED_SETTING_KEYS`                     |
| `packages/core/src/admin/identity.ts`, `limits.ts`                                                      | Section 10 contracts and section 2 and 7 numbers                                                                                          |
| `packages/core/src/admin/audit.ts`                                                                      | Action codes and `parseAuditDetail`                                                                                                       |
| `packages/core/src/ids.ts`, `errors.ts`, `redact.ts`, `index.ts`                                        | Prefix `aud_`, new error codes, and sensitive names `otp`, `setupKey`, `uri`, `recoveryCodes`, `session`, `sessionSecret`. Additions only |
| `packages/database/src/repositories/audit.ts`                                                           | `append`, `appendOp`, `get`, `list`, `latestMemberRecords`, `openEnrolmentGrant`, and `auditedStore(store, entry)` from section 6         |
| `packages/database/src/access.ts`                                                                       | Section 6 rules                                                                                                                           |
| `packages/database/src/memory/identity-members.ts`                                                      | In-memory member port for the mock CLI                                                                                                    |
| `infrastructure/appwrite/src/generate.ts`, `migrations/0007-audit.json`, `checksums.json`               | New migration, made with `npm.cmd run infra:generate`                                                                                     |
| `infrastructure/appwrite/src/members.ts`, `hosted/members.ts`, `gate.ts`, `cli.ts`, `resources/team.ts` | The four commands. The hosted adapter is tested with a stub only                                                                          |
| `docs/phase-04/owner-provisioning.md`                                                                   | First owner, recovery, outside changes, retention                                                                                         |

`resources/team.ts` keeps exporting `ADMIN_TEAM_ROLES`, now taken from core, so there is one list.

**Tests:** `tests/unit/admin-capabilities.test.ts`, `tests/unit/admin-audit.test.ts`, `tests/integration/audit.test.ts`, `tests/integration/migration-0007.test.ts`, `tests/integration/provisioning.test.ts`.

**Done when**

- The map equals section 4 for all six roles, and unknown roles give nothing.
- `0001` to `0006` are byte-for-byte unchanged. The upgrade from six migrations creates one table and one ledger row, and a repeat writes nothing.
- Updating, incrementing or decrementing an audit row is refused for every identity.
- For each engine write (draft, update, submit, publish, rollback, retire, flag, language, provider), an injected audit failure leaves no change, and an injected unknown outcome leaves exactly one change with one audit row.
- A repeated idempotency key gives one change. The same key with other content is refused.
- Provisioning twice changes nothing, a second owner is refused, and a member added outside is reported. Output contains no email, name or key.
- A detail value holding an email, phone number or free text is refused.

### Step 4 | Sign-in, sessions, MFA, guard, admin API (Backend)

| File                                                                                                      | Content                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/admin/package.json`                                                                             | `@arthaveda/admin`, depends on core and database. Exports `.` and `./contract`                                                                      |
| `packages/admin/src/contract.ts`                                                                          | Request, response and code types. No runtime import, safe for the browser                                                                           |
| `packages/admin/src/environment.ts`                                                                       | Section 9 rules, `resolveAdminRuntime(env, headers)`                                                                                                |
| `packages/admin/src/cookies.ts`, `origin.ts`, `throttle.ts`, `guard.ts`                                   | Sections 2, 3 and 7                                                                                                                                 |
| `packages/admin/src/services/sessions.ts`, `configuration.ts`, `members.ts`, `overview.ts`, `activity.ts` | Behaviour behind the routes                                                                                                                         |
| `packages/admin/src/handler.ts`                                                                           | `handleAdmin(route, Request): Promise<Response>`: one place for errors, headers and logging                                                         |
| `packages/admin/src/simulated/identity.ts`, `accounts.ts`, `totp.ts`                                      | Section 9                                                                                                                                           |
| `packages/database/src/appwrite/identity.ts`                                                              | Appwrite `IdentityPort`. Tested with a stub SDK only                                                                                                |
| `packages/database/src/repositories/configuration-admin.ts`                                               | Read-only lists for the screens, applying the "hidden" rule. Reads `updatedBy`                                                                      |
| `apps/web/src/app/api/admin/**/route.ts`                                                                  | A few lines each: call `handleAdmin`                                                                                                                |
| `apps/web/src/lib/admin-server.ts`                                                                        | `requireAdminPage(capability)` for step 5: redirects on 401 and `mfa_required`, returns a denied or unavailable state otherwise                     |
| `apps/web/next.config.ts`, `tsconfig.json`, `package.json`                                                | `transpilePackages`, `serverExternalPackages: ["node-appwrite"]`, section 7 headers, `allowImportingTsExtensions`, dependency on `@arthaveda/admin` |
| `scripts/admin-sim-state.ts`, `scripts/admin-sim-code.ts`                                                 | Builds the made-up state file with the mock CLI (apply, seed, seed-config, publish). Prints the current code of one simulated account               |
| `playwright.config.ts`, `tests/build.mjs`                                                                 | Random seed, state file, blank `APPWRITE_*` and `ARTHAVEDA_INFRA_*` values for the test server, and new marker checks                               |
| `docs/environment.md`, `.env.example`                                                                     | New variable names, no values                                                                                                                       |

Notes:

- Add the workspace with `npm.cmd install --offline --ignore-scripts`. Check that the lockfile difference is only the new workspace link and the web dependency. If npm wants a download, stop and report.
- Extend `boundaries.test.ts` with new rules: `packages/admin` may import only Node built-ins, `@arthaveda/core`, `@arthaveda/database` and `@arthaveda/database/appwrite`. In `apps/web`, a file with `"use client"` may import `@arthaveda/admin/contract` only. No web file may import `@arthaveda/database/*`.
- Pass the clock, ID source, identity port and store into every service. Tests must not wait for real time.
- Session clients are created per request. Never keep one in a module variable.

**Tests:** `tests/unit/admin-environment.test.ts`, `admin-cookies.test.ts`, `admin-origin.test.ts`, `admin-totp.test.ts` (RFC 6238 vectors), and `tests/integration/admin-signin.test.ts`, `admin-throttle.test.ts`, `admin-guard.test.ts`, `admin-api.test.ts`, `admin-members.test.ts`, `admin-leaks.test.ts`, `admin-identity-adapter.test.ts`.

**Done when**

- Test IDs marked 4 in section 13 pass.
- A test reads the route list from disk and proves that every route has a declared capability, refuses a request without a cookie, and refuses a wrong origin. A new route without a declaration fails this test.
- The same behaviour tests run against the simulated service and against the Appwrite adapter with a stub SDK, so the two cannot drift apart unnoticed.
- With no settings, the public page works and admin answers 503.
- A Playwright test signs in on the production build and shows the cookie attributes the browser stored.

**Settled while building step 4** (where these differ from the sections above, these apply)

- The session cookie has one more field: `tag` (keyed account tag, for the known-device counter at the second step).
- A correct code gives its attempt back, so only wrong codes count towards the code limits.
- The simulated `new-owner` and `late-owner` accounts have the role administrator, because there is only ever one owner.
- `DELETE session` without a cookie answers 401 `session_required` and still clears the cookie.
- A change to your own membership answers `forbidden`. The role `owner` cannot be given through the API.
- A replayed code answers `code_invalid`; `duplicate_code` is not used.
- The account security routes (`session/*`, enrolment, recovery codes, authenticator) take no `idempotencyKey`.
- A seeded in-review revision of a locked key can be published by ID (the parser fixes its value). Drafting, editing, submitting, retiring or removing a locked key is refused.

The exact endpoints, inputs and error codes are in `admin-api.md`.

**Changed at the final review (step 7)**

- `mfa.enrolled` is required, not best effort. The second step refuses a person whose record does not say that the authenticator was set up here.
- Removing the authenticator also ends the current session, so a copied cookie stops working.
- `access.denied` is written once per person, capability and hour. Every request is still refused.

### Step 5 | Screens (Frontend)

| File                                                                                                                         | Content                                                                |
| ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `apps/web/src/app/admin/(auth)/sign-in`, `verify`, `enrol`, `recovery-codes`                                                 | `page.tsx` each                                                        |
| `apps/web/src/app/admin/(console)/layout.tsx`, `page.tsx`                                                                    | Shell and overview                                                     |
| `apps/web/src/app/admin/(console)/settings`, `releases`, `flags`, `languages`, `providers`, `members`, `activity`, `account` | `page.tsx` each. Settings also has `[key]/page.tsx`                    |
| `apps/web/src/components/admin/*`                                                                                            | Shell, forms, confirm-with-code dialog, conflict view, status messages |
| `apps/web/src/lib/admin-client.ts`                                                                                           | `adminFetch`: headers, idempotency key, codes to text, timeout         |
| `tests/e2e/admin-*.spec.ts`                                                                                                  | Mobile and desktop                                                     |

Rules:

- Every `page.tsx` in `(console)` calls `requireAdminPage` itself. Pass only the fields a client component shows.
- Hide what the role cannot do, but never rely on hiding.
- Never put passwords, codes, setup keys or recovery codes in a URL, `localStorage`, `sessionStorage` or the console. Clear them from state after use.
- On `session_required` while editing, keep the form as it is and offer sign-in in a new tab. Then retry with the **same** idempotency key.
- After a timeout or `unknown_outcome`, say the result is unknown and retry with the same key. Never report a failure as certain.
- Disable a submit button while its request is running.

**Done when**

- Test IDs marked 5 in section 13 pass at 360 px and 1280 px, with no sideways scrolling and no request to another origin.
- Every screen and state from step 2 exists, or the difference is written down.
- All forms work by keyboard alone, errors are announced, and focus is visible.

### Step 6 | Security review and hosted plan (DevOps and Security)

**Writes** `docs/phase-04/security-review.md` and `docs/phase-04/hosted-verification-plan.md`. Corrects only small, clear defects, each with a test, and reports the rest.

The hosted plan covers: a read-only plan first; migration `0007`; the nine points in section 1; password policy (12 or more characters, dictionary, reject breached), session policy (8 hours, sessions end on password change), session limit and membership privacy; web key scopes; cookie and headers on the real domain; a way to undo each step. Order for sign-in, so that **public sign-up is never open without a limit**: turn email code and phone sign-in off; set policies; let the owner create the user in the Console; set the user limit to the current number of users; provision; only then turn email/password on, and test at once that public sign-up is refused. If it is accepted, turn email/password off again. An account made that way would still get nothing (section 1). Phase 06 must revisit that limit, because customers need accounts too. Each step has an ID, an exact command, the expected result and who does it. Nothing in it is run.

**Done when** each row of section 13 has been checked against the code and not only against test names, the production build is searched for seed, marker, accounts and secrets, `npm.cmd audit` is run if it works offline (otherwise recorded as not run), and owner steps are added to `docs/owner-actions.md`.

### Step 7 | Integration review and records (Lead)

Review the whole diff against this plan. Run `npm.cmd run check`, and development browser tests with `E2E_DEV=1`. Then update `ROADMAP.md` (only boxes proven locally, with hosted sign-off left open), `HANDOFF.md`, `docs/architecture.md`, `docs/folder-structure.md`, `docs/testing.md`, `docs/phase-02/permissions.md` (sections 4 and 5, wording for Phase 04) and `docs/phase-04/verification.md`.

**Done when** no high or critical finding is open, all Phase 3 tests still pass, and every record separates simulated results from hosted ones.

## 13. Test list

"Step" is where the test is written. QA (step 8) repeats the marked ones by hand.

| ID   | Case                                                                                                                                                           | Step | QA  |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --- |
| A-01 | Owner signs in, passes MFA, reaches every owner page and route                                                                                                 | 4, 5 | yes |
| A-02 | Wrong password, unknown account, ordinary user, unconfirmed member: same status, body, cookies and minimum time                                                | 4    | yes |
| A-03 | Password only: every page and route refused, including during first enrolment and after the authenticator is confirmed but before the challenge                | 4, 5 | yes |
| A-04 | Enrolment without a grant, with an expired grant, and interrupted at each stage                                                                                | 4    |     |
| A-05 | Wrong, expired and malformed codes. Same code twice, also at the same moment and in a second session                                                           | 4    | yes |
| A-06 | Recovery code works once. It does not allow member changes or publishing                                                                                       | 4    | yes |
| A-07 | Idle, absolute and pre-MFA expiry at the exact limit. Touch cannot extend the absolute limit                                                                   | 4    |     |
| A-08 | Sign-out, "sign out others" and a revoked session take effect on the next request. The old cookie stays useless                                                | 4, 5 | yes |
| A-09 | Changed, shortened, swapped or old-key cookie is refused                                                                                                       | 4    |     |
| B-01 | Guest: every page redirects or refuses, every route gives 401                                                                                                  | 4, 5 | yes |
| B-02 | Ordinary signed-in user with a valid Appwrite session is refused                                                                                               | 4    |     |
| B-03 | Each of the six roles against every route: allowed and refused exactly as in section 4                                                                         | 4    |     |
| B-04 | Removed membership, changed role, wrong team ID, unconfirmed membership, unknown role: next request                                                            | 4    | yes |
| B-05 | Direct API request without the page, with a capability the role lacks, or with a role or user ID in the body, header or cookie                                 | 4    | yes |
| B-06 | Privilege escalation: self-promotion, making an owner, editing another member, using a later-phase capability                                                  | 4    | yes |
| B-07 | Appwrite unreachable, slow or returning an unexpected shape: 503, never access                                                                                 | 4    |     |
| B-08 | Stale authentication on member changes, publish, rollback and turning on: refused, works after confirming                                                      | 4, 5 | yes |
| B-09 | Last owner, self-removal, and, if two owners ever existed, both removing each other at the same moment                                                         | 4    |     |
| B-10 | A second owner is refused by every command, also at the same moment. Replacing a locked-out owner, also when it stops half way                                 | R1   |     |
| B-11 | Email or phone as a factor, alone or next to an accepted one: refused                                                                                          | R1   |     |
| B-12 | Every way of ending sessions while Appwrite refuses: access ends, the message and both audit facts are right                                                   | R1   |     |
| B-13 | Member record missing, damaged, or disagreeing with its audit row: no access                                                                                   | R1   |     |
| E-05 | Every audit row older than 24 months deleted: sign-in, member checks, role changes and recovery still work                                                     | R1   |     |
| F-04 | The local hosted tool (section 16) against a stand-in for Appwrite                                                                                             | R1   |     |
| C-01 | Limits reached from one address, many addresses and in parallel. They hold after a restart and across two instances sharing one store                          | 4    | yes |
| C-02 | Attacker uses up the account and global limits. A known device still signs in                                                                                  | 4    |     |
| C-03 | Counters unavailable: sign-in refused                                                                                                                          | 4    |     |
| C-04 | No email or address in any row, log or error                                                                                                                   | 4    |     |
| C-05 | Forged requests: missing or other origin, `null` origin, form content type, missing header, GET with side effects                                              | 4    | yes |
| D-01 | Two people edit one draft: the second gets the conflict view and keeps their text                                                                              | 4, 5 | yes |
| D-02 | Approval after content, a flag, a language or the activation changed: refused                                                                                  | 4    | yes |
| D-03 | Publish and rollback submitted twice, in parallel, and after a lost answer: one activation, one audit row                                                      | 4, 5 | yes |
| D-04 | Locked settings, reserved keys, `system` rows and probes: not listed, not writable by ID or key                                                                | 4    | yes |
| D-05 | Ordering recovery marker: not writable here, and `restore-config` still works afterwards                                                                       | 4    |     |
| D-06 | Self-approval: single owner allowed and marked, refused when a second publisher exists, administrator always refused                                           | 4    | yes |
| E-01 | Every action in section 6 leaves the right audit row: actor, resource, outcome, allowed details                                                                | 3, 4 | yes |
| E-02 | Audit write fails at each point in section 6: behaviour as in the table                                                                                        | 3, 4 |     |
| E-03 | Canary password, code, setup key, recovery code, session secret and email: absent from logs, errors, audit rows, state file, HTML, RSC data and browser assets | 4, 5 |     |
| E-04 | Member changed outside the app is shown and can be acknowledged                                                                                                | 3, 4 |     |
| F-01 | Simulated mode refused with an `APPWRITE_` or `ARTHAVEDA_INFRA_` variable, a real data target, no seed or another host                                         | 4    |     |
| F-02 | Missing or wrong admin settings: unavailable, public page fine                                                                                                 | 4, 5 | yes |
| F-03 | Simulated code and accounts absent from browser assets                                                                                                         | 4    |     |
| G-01 | 360 px and 320 px wide: all screens usable, long keys and codes wrap                                                                                           | 5    | yes |
| G-02 | Connection lost before and after the server acted, double tap, back button, reload during enrolment                                                            | 5    | yes |
| G-03 | Session expires while editing: text kept, sign in, save once                                                                                                   | 5    | yes |
| G-04 | Back button after sign-out shows no admin data                                                                                                                 | 5    | yes |

## 14. Risks

| Risk                                                      | Handling                                                                                                                                                                                   |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Appwrite behaves differently from its documentation       | The guard treats anything unexpected as "not signed in". Section 1 lists what to verify before real use                                                                                    |
| Three Appwrite calls per request are slow or use up quota | Calls run in parallel where possible and are shared within a render. Measured in the hosted plan. Never solved by remembering access                                                       |
| A key with `rows.write` can change audit rows             | Known platform limit, already documented. Our code cannot, and the site key is short-lived                                                                                                 |
| An offline install changes the lockfile                   | Step 4 stops and reports                                                                                                                                                                   |
| The user limit blocks Phase 06 customers                  | Written into the hosted plan and the Phase 06 notes                                                                                                                                        |
| Counter and guard rows accumulate                         | Bounded by the global limit. Cleanup belongs to the retention job. Member guard rows may be deleted once older than an hour (a safe guess: a change takes seconds). Member records may not |
| Simulated results are mistaken for proof                  | Records and the interface label them. Roadmap boxes that need hosted proof stay open                                                                                                       |

## 15. Owner decisions

None blocks local work. Recommended defaults are built in:

1. **One owner account (decided 24 December 2026).** No second or recovery owner. Recovery uses recovery codes, and after a total lockout `replace-owner`. The owner's Appwrite Console account is therefore the last way back in.
2. **Session times:** 30 minutes idle, 8 hours in total. Recommended.
3. **Audit log visible to owners only.** Recommended until there is an administrator who needs it.
4. **Setup key instead of a QR code.** Recommended. A QR code would need one new dependency.

## 16. Hosted sign-in without a public site

**Yes, most of hosted sign-in can be checked without publishing anything.** `scripts/admin-hosted-local.ts` runs the production build on this computer and connects it to the hosted project. It is a tool for the operator, not part of the product, and **has only been run against a stand-in for Appwrite**. Hosted use needs the owner's approval.

```powershell
npm.cmd run build
node scripts/admin-hosted-local.ts --hosted --project $env:ARTHAVEDA_INFRA_PROJECT_ID
```

| Rule                                | How                                                                                                                                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reachable from this computer only   | Both the tool and the app listen on `127.0.0.1` only. Any other `Host` is refused                                                                                                                 |
| Only when asked in full             | `--hosted` and the project ID, which must equal `ARTHAVEDA_INFRA_PROJECT_ID`. The address comes from `ARTHAVEDA_INFRA_ENDPOINT` and must be Appwrite Cloud                                        |
| A separate, narrow, short-lived key | `sessions.write`, `teams.read`, `rows.read`, `rows.write`, shortest expiry offered. Typed at a hidden prompt in a terminal. Never in the command, a file, a setting or the output                 |
| Never the operator key              | Refused if equal to `ARTHAVEDA_INFRA_API_KEY`. A key that may read users, Functions or storage is refused too (three read-only calls)                                                             |
| No forged headers                   | Every `x-appwrite-*`, `x-forwarded-*`, `forwarded` and `x-real-ip` from a caller is removed. The tool then adds the key and the address `127.0.0.1`, for admin paths only                         |
| The app's rules stay                | The app is unchanged. Its cookies stay `__Host-` and `Secure`. It still accepts one https origin: the tool translates only its own exact address into the reserved name `admin.arthaveda.invalid` |
| It stops                            | On Ctrl+C, when the app stops, or after 60 minutes. The admin secret is new for each run, so old cookies are useless                                                                              |

**After use:** stop it, delete the key in the Console, turn email/password off unless the owner decides otherwise.

**It would prove, once approved and run:** the real password, authenticator and recovery-code flow; the factor names; that a key with `sessions.write` returns the session; whether that scope may end another user's sessions; the two-table transaction; role changes with the owner's own session.

**Only a real site can prove:** that Appwrite Sites supplies `x-appwrite-key` and the visitor's real address and replaces forged ones; that attempt limits work per real address; that the monorepo builds and runs on Sites; cookies and headers on the real https address. If that is approved later, the least exposure is one site, no custom domain, the same four scopes, up only for the check, then deleted.

**Unverified risk for hosted use (a guess):** if the owner's email or phone is verified in Appwrite, Appwrite may ask for another factor while the authenticator is being replaced. Leave both unverified.
