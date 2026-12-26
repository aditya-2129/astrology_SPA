# Phase 04 | Admin API for the screens

Built in step 4. Types are in `@arthaveda/admin/contract`, the only admin import a `"use client"` file may use.

## Calling it

- Base path `/api/admin`. Success: `{ ok: true, data }`. Failure: `{ ok: false, code, requestId }`, plus `fields` for `config_invalid`.
- Every request except GET sends `Content-Type: application/json`, header `x-arthaveda-admin: 1` and a JSON body (`{}` when empty). The browser adds `Origin` itself.
- Bodies must hold exactly the listed fields. An extra or missing field is `invalid_request`.
- `key` below is `idempotencyKey`: 16 to 64 of `A-Z a-z 0-9 _ -`. Create it when the form opens and reuse it on retry.
- On `session_required` the server clears the cookie. On `throttled` read `Retry-After` (seconds).
- `recorded: false` means the change was made but Activity could not record it.
- `serviceSessionsOpen: true` means admin access has ended, but the sign-in service did not confirm ending its own sessions. It is left out otherwise. Say both facts, never "failed".

## Pages

`requireAdminPage(capability)` in `apps/web/src/lib/admin-server.ts`. Every page calls it itself, never only a layout. It redirects to `/admin/sign-in` (not signed in) or `/admin/verify` (password step only), and otherwise returns `{ status: "ok" | "denied" | "unavailable", simulated }`, with `actor` (`userId`, `roles`, `capabilities`, `via`, `freshUntil`, `displayName`) when `ok`. A person who still has to enrol is also sent to `/admin/verify`: use `next` from sign-in to open `/admin/enrol`. `adminStatus(headers)` from `@arthaveda/admin` gives `{ available, simulated }` for the sign-in page. Show "Simulated sign-in" when `simulated`.

## Sessions

| Method and path                | Who           | Body → data                                                                                                                                                                                       |
| ------------------------------ | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST `session`                 | anyone        | `{email, password}` → `{next: "verify" \| "enrol"}`                                                                                                                                               |
| DELETE `session`               | anyone        | `{}` → `{}`. Always clears the cookie. `session_required` if there was none                                                                                                                       |
| POST `session/verify`          | password step | `{factor: "totp" \| "recovery", code}` → `{next: "home"}`                                                                                                                                         |
| POST `enrolment/start`         | password step | `{}` → `{setupKey, uri}`                                                                                                                                                                          |
| POST `enrolment/confirm`       | password step | `{code}` → `{next: "verify_next_code"}`. Then `session/verify` with the next code                                                                                                                 |
| POST `session/confirm`         | signed in     | `{code}` → `{freshUntil}`                                                                                                                                                                         |
| POST `session/touch`           | signed in     | `{}` → `{idleExpiresAt, absoluteExpiresAt}`. Call after real input, at most every 5 minutes                                                                                                       |
| POST `session/others/sign-out` | signed in     | `{}` → `{recorded, serviceSessionsOpen?}`. This browser stays signed in                                                                                                                           |
| POST `recovery-codes`          | signed in *   | `{}` → `{codes, recorded}`. Creates or replaces. Shown once                                                                                                                                       |
| POST `authenticator/remove`    | signed in *   | `{}` → `{next: "signin", recorded}`. Every session of the person ends, this one too. While it runs, Appwrite's own MFA switch is turned off for that person ([why](security-review.md#open), D13) |
| GET `me`                       | signed in     | → `Me` in the contract                                                                                                                                                                            |

\* Needs a challenge in the last 10 minutes. A recovery code counts for these two only.

`session/verify` answers `enrolment_closed` when the authenticator was not set up through this app. Authenticator codes are 6 digits, each accepted once. Five wrong codes end the session. No other factor is offered or accepted: a session that also passed an email or phone code is refused with `mfa_required`.

## Overview, settings and releases

| Method and path                       | Capability                         | Body or query → data                                                                                                                      |
| ------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| GET `overview`                        | `overview.read`                    | → `{recoveryCodesMissing, hasLaterTools, configuration?, members?}`. A section is null if unreadable                                      |
| GET `settings`                        | `config.read`                      | → `{activation, releaseNumber, publishedAt, publishedBy, settings[]}`                                                                     |
| POST `settings/drafts`                | by key                             | `{scope, scopeId, key, value, isPublic, key*}` → `{revision, replayed}`                                                                   |
| PATCH `settings/drafts/[id]`          | by key                             | `{expectedRev, value, isPublic, idempotencyKey}` → `{revision, replayed}`                                                                 |
| POST `settings/drafts/[id]/submit`    | by key, author only                | `{expectedRev, idempotencyKey}` → `{revision, replayed}`                                                                                  |
| POST `releases/preview`               | `config.publish`                   | `{include?, remove?}` or `{toActivation}` → `{checksum, expectedActivation, changes[], selfApproval}`                                     |
| POST `releases/publish`               | `config.publish`, fresh            | `{include?, remove?, approvedChecksum, expectedActivation, idempotencyKey}` → activation                                                  |
| POST `releases/rollback`              | `config.publish`, fresh            | `{toActivation, approvedChecksum, expectedActivation, idempotencyKey}` → activation                                                       |
| POST `settings/revisions/[id]/retire` | `config.publish`, fresh            | `{expectedRev, expectedActivation, idempotencyKey}` → activation                                                                          |
| GET `releases`                        | `config.read`                      | `?before=` → `{releases[], nextBefore}`                                                                                                   |
| GET `flags`, `languages`, `providers` | `config.read`                      | → the list. `inActiveRelease` is what customers have now. Flags have `locked` (ordering recovery) and `fixedOff` (can only be turned off) |
| PUT `flags`                           | `controls.write`, fresh to turn on | `{expectedRev, flagKey, scope, scopeId, isEnabled, idempotencyKey}` → `{replayed}`                                                        |
| PUT `languages`                       | `controls.write`, fresh to turn on | `{expectedRev, code, englishName, nativeName, script, direction, fontKey, fallbackCode?, status, sortOrder, idempotencyKey}`              |
| PUT `providers`                       | `controls.write`, fresh to turn on | `{expectedRev, providerKey, kind, adapterKey, mode, config, currency, idempotencyKey}`                                                    |

- `key*` in the first draft row is `idempotencyKey`; `key` there is the setting key.
- `expectedRev` is `null` to create a flag, language or provider.
- "by key": `content.draft` for `site.notice`, `report.chapters`, `report.rules`; `config.draft` for the rest. `report.chapters` and `report.rules` are marked "not used" since Phase 11.
- `selfApproval`: `none`, `allowed` (the owner, while nobody else can publish: say so before publishing. A support, analyst, reviewer or content member does not change this; an administrator does) or `refused` (publish answers `self_approval`).
- Each setting has `locked`, `canDraft`, `fixedFields`, `live`, `liveSources[]` and `revisions[]` (with `mine`).
- `publishedBy`, `updatedBy` and `actorId` are user IDs. Match them to names from GET `members` (owners only).

## Pages and products (Phase 14)

A page always has its English and Hindi words together. `[id]` of a page is its key, such as `home` or `report-dhan-yog`. Pages and products reach visitors only through a release: `releases/preview` and `releases/publish` also take `pages: [{key, version}]`, `products: [{id, versionId}]` and `categories`, and answer with `findings[]`. A finding of the level `stop` prevents publishing. Policies, notices, contact details, prices and names of categories can be published by the owner only (`owner_only`). An owner may publish their own work of that kind unless there is a second owner. `releases/rollback` needs `acceptNoPages: true` when the older release has no pages (`no_pages`). The two addresses that take page words accept up to 192 KB, all others less.

| Method and path                          | Capability               | What it does                                                                                                                               |
| ---------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| GET `pages`, `pages/[id]`                | `config.read`            | List, or one page with its shown version and what visitors see now                                                                         |
| POST `pages`                             | `content.draft`          | Starts a version                                                                                                                           |
| PATCH `pages/[id]`                       | `content.draft`          | Changes a draft                                                                                                                            |
| POST `pages/[id]/submit`                 | `content.draft`          | Hands it in. After this the words are fixed                                                                                                |
| POST `pages/[id]/approve`                | `content.approve`, fresh | Needs the checksums of the words that were shown                                                                                           |
| POST `pages/[id]/retire`                 | `content.approve`        | Puts a version away. Refused while visitors see it                                                                                         |
| GET `products`                           | `catalogue.manage`       | Products, versions, categories and what a version can be made of                                                                           |
| POST `products`, `categories`            | `catalogue.manage`       | Creates one. Its address never changes                                                                                                     |
| PATCH `products/[id]`, `categories/[id]` | `catalogue.manage`       | Changes place, category or names                                                                                                           |
| POST `products/[id]/versions`            | `catalogue.manage`       | A new price in rupees or new definitions. Refused above the highest price in Settings                                                      |
| POST `products/[id]/status`              | `catalogue.manage`       | Pausing works at once. Selling again and ending for good need a new code. A product that was on the website can be ended by the owner only |

## Members and activity (owner only)

| Method and path               | Capability              | Body or query → data                                                                                                                             |
| ----------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET `members`                 | `members.read`          | → `{members[], differences[], unfinished[]}`                                                                                                     |
| PATCH `members/[id]`          | `members.manage`, fresh | `{role, expectedRoles, idempotencyKey}` → `{recorded, replayed, serviceSessionsOpen?}`. `owner` cannot be given. The person has to sign in again |
| DELETE `members/[id]`         | `members.manage`, fresh | `{expectedRoles, idempotencyKey}` → `{recorded, replayed, serviceSessionsOpen?}`                                                                 |
| POST `members/[id]/sign-out`  | `members.manage`, fresh | `{idempotencyKey}` → `{recorded, replayed, serviceSessionsOpen?}`                                                                                |
| POST `members/[id]/reconcile` | `members.manage`, fresh | `{expectedRoles, idempotencyKey}`. For `member_missing`, `[id]` is the user ID. An owner made outside this app is refused (`forbidden`)          |
| GET `audit`                   | `audit.read`            | `?group=&actor=&resource=type:id&cursor=` → `{records[], nextCursor}`, 50 per page                                                               |

`[id]` is the membership ID.

## Error codes

| Status | Codes                                                                                                                                               |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `invalid_request`                                                                                                                                   |
| 401    | `signin_failed`, `code_invalid`, `session_required`                                                                                                 |
| 403    | `mfa_required`, `enrolment_closed`, `forbidden`, `fresh_auth_required`, `bad_origin`, `locked_setting`, `self_approval`, `last_owner`, `owner_only` |
| 404    | `not_found`                                                                                                                                         |
| 409    | `stale`, `idempotency_mismatch`, `invalid_transition`, `change_in_progress`, `no_pages`, `fixed_off` (AI writing), `duplicate_code` (not used yet)  |
| 422    | `config_invalid`, `limit`, `site_problems`, `product_incomplete`                                                                                    |
| 429    | `throttled`                                                                                                                                         |
| 502    | `service_refused`: Appwrite refused the request itself. Not a role problem. Nothing is claimed about what changed                                   |
| 503    | `admin_unavailable`, `unavailable`, `unknown_outcome`                                                                                               |

## Trying it by hand (simulated, made-up accounts)

```powershell
node scripts/admin-sim-dev.ts
# In a second window, then open /admin on the address the first window shows:
node scripts/admin-sim-code.ts owner --sign-in
```

The first command prepares made-up data, blanks any real Appwrite setting for that run only, and starts the app. The second prints a made-up email, password and current code; run it again for a new code. They work only in the simulator.

Accounts: `owner`, `administrator`, `content`, `support`, `reviewer`, `analyst`, `new-owner` (to enrol), `late-owner` (grant expired), `unconfirmed`, `outsider`. `new-owner` and `late-owner` hold the administrator role. Changes last until the server restarts.

## What the screens added to the server

- `authStep` (server pages only) says which sign-in page comes next. It grants nothing.
- Settings, releases, overview and activity answers carry people's names and saved times; a release preview says whether another publisher exists.
- Store and identity errors are recognised by name, so they keep their meaning across the separate page and API bundles.

## Where the screens differ from the design

- "Where it applies" is plain text; the server lists no products. A product's value opens with `?scope=&id=` in the address.
- "Owner" is not offered in Change role, because the server refuses to grant it there.
- The browser Back button inside the app does not ask "Leave without saving?"; links, sign-out, reload and closing do.

## Rules and texts of the report (Phase 09)

Reading needs `config.read`. `content.approve` and `content.publish` belong to the owner alone.

| Method and path                     | Capability               | Body → data                                                                                                            |
| ----------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| GET `content`                       | `config.read`            | → `ContentOverview` in the contract: chapters, cards, every version                                                    |
| GET `content/releases`              | `config.read`            | → `{releases[]}`, the newest 25                                                                                        |
| POST `content/approve`              | `content.approve`, fresh | `{items: [{id, expectedRev, checksum}], idempotencyKey}` → `{approved, replayed}`. At most 45, all or none             |
| POST `content/items/[id]/send-back` | `content.approve`        | `{expectedRev, note, idempotencyKey}` → `{replayed}`. `config_invalid`: the note holds a date, a long number or a link |
| GET `content/items/[id]/use`        | `content.publish`        | → `{orders, stopsOrders}`: how many unfinished orders keep a release with it, and whether every report needs it        |
| POST `content/items/[id]/withdraw`  | `content.publish`, fresh | `{expectedRev, reason, idempotencyKey}` → `{replayed}`. Cannot be undone                                               |
| POST `content/preview`              | `content.publish`        | `{}` or `{toRelease}` → `ContentPreview`                                                                               |
| POST `content/publish`              | `content.publish`, fresh | `{approvedChecksum, expectedActivation, idempotencyKey}` → `{activation, releaseNumber}`                               |
| POST `content/rollback`             | `content.publish`, fresh | `{toRelease, approvedChecksum, expectedActivation, idempotencyKey}` → the same                                         |

Every release is marked `test`. No other mark exists yet, so nothing here can reach a real customer.

## Reports (Phase 11)

For the roles owner and reviewer. A list shows an order number, never a name, contact or birth detail. Opening a report shows chart values, so each opening is written to the activity first.

| Method and path            | Capability              | Body or query → data                                                                                                      |
| -------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| GET `reports`              | `reviews.read`          | → `ReportList` in the contract: what waits, the newest others                                                             |
| GET `reports/[id]`         | `reviews.read`          | `?version=` → `ReportDetail`: the versions, one report, why it waits, decisions, what may be done                         |
| POST `reports/[id]/decide` | `reviews.decide`, fresh | `{version, decision, note?}` → `{decision}`. `approved` or `rejected`. The note refuses numbers, dates, links and emails  |
| POST `reports/[id]/remake` | `reviews.decide`, fresh | `{after}` → `{version}`. Today's published texts and chapters, saved answers, no new call. It waits for an approval again |

`[id]` is the order ID. More error codes: `report_blocked` (409), `nothing_published` and `reports_closed` (503: this website has no key for saved reports).
