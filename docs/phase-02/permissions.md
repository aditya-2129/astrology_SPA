# Phase 02 | Permissions and private access

Companion to [architecture.md](architecture.md) and [database-schema.md](database-schema.md). Phase 02 creates an empty permission surface, a private bucket and an administrator team without members. It does not build login, MFA, guest checkout, downloads or the admin interface.

## 1. Platform rules this relies on

- No permission is granted by default. Table or bucket permissions apply to every row or file in it, and row or file permissions can only add access, never remove it.
- API keys bypass permissions. Only their scopes limit them.
- Scopes are project-wide per service. **Appwrite cannot limit a key to one table or to one owner's rows.** Every table or ownership boundary for server code below is an application control.
- Any signed-in Appwrite user may be able to create a team through the client API. Being an `owner` of some team proves nothing. Always compare the exact team ID.

## 2. Invariants

| ID   | Invariant                                                                                                                                           |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| I-01 | Every table has permissions `[]` and row security off. The bucket has permissions `[]` and file security off                                        |
| I-02 | No code grants `any`, `guests`, `users`, `user`, `team`, `member` or `label` roles on a table, row, bucket or file                                  |
| I-03 | Browsers never call TablesDB or Storage. The web server checks access, then reads                                                                   |
| I-04 | An entered phone number proves nothing. It never reveals, prefills, merges or claims a record                                                       |
| I-05 | A guest token opens one order for one purpose. It cannot list orders or reach a customer or profile                                                 |
| I-06 | A verified customer reaches rows only through their own customer ID, taken from the session and never from the request                              |
| I-07 | Administrator access needs the exact team, a role with the capability, a confirmed membership and a completed MFA session, checked on every request |
| I-08 | A denied request and a missing record give the same response to customers and guests                                                                |
| I-09 | Access tokens are stored as keyed hashes, expire, have a use limit and can be revoked. Viewing an order checks the token without counting a use     |
| I-10 | Secrets, tokens, contact data and birth data never appear in logs, errors, metrics, file names or URLs that are logged                              |
| I-11 | Function execute access is `[]`. Only server code with a scoped key, or the schedule, starts a Function                                             |
| I-12 | No key or secret is in the repository, a browser bundle, `NEXT_PUBLIC_*` or a database row                                                          |

Phase 02 proves I-01, I-02, I-10, I-11 and I-12 for what it builds. The others are requirements for the phase named in the matrix.

## 3. Access matrix

Direct Appwrite access is **none** for every person in every row. "Via server" is what the web server or a Function may do for them.

| Actor                      | Via server                                                                       | Evidence required                      | Built in |
| -------------------------- | -------------------------------------------------------------------------------- | -------------------------------------- | -------- |
| Anonymous visitor          | Read published P0 content                                                        | None                                   | 14       |
| Guest with an order        | Read status and download the report of that order. Request its delivery          | Valid token for that order and purpose | 05, 15   |
| Provisional customer       | Nothing beyond the guest order. The record is internal                           | Not a login state                      | 05       |
| Verified customer          | Own orders, reports, consents and saved profiles. Edit profiles as new revisions | Session plus server ownership check    | 06, 16   |
| Family member in a profile | Nothing. Being a report subject gives no access                                  | Not applicable                         | 05       |
| `owner`                    | Everything an administrator can do, plus team membership and recovery            | Team, role, MFA                        | 04       |
| `administrator`            | Configuration, catalogue, providers, orders, job recovery                        | Team, role, MFA                        | 04, 18   |
| `content`                  | Draft and submit content, rules, prompts, templates. No customer data            | Team, role, MFA                        | 04, 18   |
| `support`                  | Look up one order, resend, revoke tokens. Contact data masked                    | Team, role, MFA, audit entry           | 18       |
| `reviewer`                 | Read assigned reports, record decisions. No contact data                         | Team, role, MFA, audit entry           | 18       |
| `analyst`                  | Aggregated figures only                                                          | Team, role, MFA                        | 19       |

The `owner` role in Appwrite can add and remove team members through the client API, outside our audit trail. Keep it to the business owner, the only owner. Never give it to an administrator.

## 4. Service identities

Table lists are enforced by the repositories each service receives, and tested.

| Identity           | Credential                                       | Scopes                                                                                                                                     | Tables in Phase 02                                                              |
| ------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Web server         | Per-request Sites key                            | None in Phase 02. Later `rows.*`, `files.read`, `files.write` (Phase 12, for cancelling), `executions.write`, plus Auth scopes when needed | None                                                                            |
| Report engine      | Per-execution Function key                       | `rows.read`, `rows.write`, `executions.write`, since Phase 12 `files.read`, `files.write`                                                  | Read and write `orders`, `jobs`, `usage_counters`. Read `product_versions`      |
| Delivery engine    | Per-execution Function key                       | `rows.read`, `rows.write`, `executions.write`, since Phase 12 `files.read`                                                                 | Read and write `orders`, `jobs`, `usage_counters`, `access_tokens`              |
| Migration operator | Separate key with an expiry, made in the Console | `databases.*`, `tables.*`, `columns.*`, `indexes.*`, `rows.read`, `rows.write`, `buckets.*`, `teams.read`, `teams.write`                   | Structure of all. Rows only in `settings` scope `system` and synthetic fixtures |

- `x.*` means the read and write scope of that service. The migration key has no `users`, `files`, `functions`, `sites`, `keys` or `project` scope.
- Both engines have the same Appwrite scopes, so a compromised engine could reach every table. Splitting this natively would need separate projects, which the approved architecture does not use. Keep the engines small and unreachable from the public.
- Deploying Functions needs a different credential and a separate approval.
- **Added in Phase 04, tested locally only.** For the admin area the web server's Sites key needs `sessions.write`, `teams.read`, `rows.read` and `rows.write`. Inside it, `config_admin` may use the configuration tables and `audit_logs`, `admin_security` may use only `audit_logs` and `usage_counters`, and `admin_members` may use `audit_logs` and only the member records (`adm_` rows) in `settings`, which no other identity can write. For every identity, `audit_logs` accepts new rows only.
- **Added in Phase 05.** `guest_checkout` may create customer, profile and consent rows and can never read, list or change them. It reads orders by ID only and finds an access token only by its exact digest. `guest_privacy` serves one opened order: removing access, or cancelling and deleting. `retention` empties rows by date. The exact lists are in `packages/database/src/access.ts`. On Appwrite these limits are in our code: the server key itself can reach every table.
- **Added in Phase 06.** `whatsapp_webhook` may change a sign-in it finds by ID, and nothing else. `account_signin` signs customers in. `account_service` serves a signed-in account and sees an order by its ID only. None of the three can list or search customers, read a birth profile or reach admin data. No scope beyond `rows.read` and `rows.write` is needed.
- **Added in Phase 07.** `calculation` reserves money and saves answers for one held job. It opens orders and jobs by ID only, reads the two settings tables without changing them, and cannot see a customer or a birth profile. `calculation_review` lets a person release one held job, with an activity entry. `retention` and `guest_privacy` may also empty saved answers. `retention` can also end a paid call that nobody settled by the latest date. It finds that row by ID only.
- **Added in Phase 09.** `content_import` adds rules and texts as `draft` or `ai_checked` and can never approve. `content_admin` changes only the fields of a decision and writes the `cnt_` rows in `settings`, which no other identity can write. `content_reader` reads content. `content_impact` only counts unfinished orders with a release. In the admin area only the owner may approve (`content.approve`), publish, go back and withdraw (`content.publish`).
- **Added in Phase 11.** `definition_import` adds definitions as `in_review` and can never publish. `definition_admin` publishes or retires them; no screen exists yet. `definition_reader` only reads them. `report_reader` reads the one report of an order for its customer. `report_review` holds what the admin area needs to list, decide and make a new version. Only the roles `reviewer` and `owner` read and decide (`reviews.read`, `reviews.decide`). Deciding needs a fresh code.
- **Added in Phase 15, tested locally only.** `guest_transfer` makes and uses up the one-use code for a second device. It works on `access_tokens` and `usage_counters`, finds a token only by its ID or exact digest, and opens orders by ID only. `order_progress` only lists the jobs of one order and writes nothing. `consent_reader` only reads the `data_processing` and `profile_saving` choices of one order. The website now also starts `report-engine` after an order and after some admin decisions, so its Sites key needs `executions.write` on Appwrite. That was not tried there yet.

## 5. Administrator team

```text
teamId      arthaveda-admins
name        ArthaVeda administrators
roles       owner, administrator, content, support, reviewer, analyst
members     none in Phase 02
```

- The migrator creates the team with an API key. The repository names no members. The first owner is added with [`provision-owner`](../phase-04/owner-provisioning.md), and the web server enforces MFA. Neither has been used on a hosted project yet.
- Capabilities are a code-owned map from role to capability (`packages/core/src/admin/capabilities.ts`). Editing a database row can never create a capability.
- Before any public release, Phase 04 and Phase 06 must review the project's enabled Auth methods and user limit. An open sign-up endpoint must never lead to administrator access.

## 6. Private bucket

```text
bucketId               private-files
name                   Private files
permissions            []
fileSecurity           false
enabled                true
maximumFileSize        10485760 (10 MiB)
allowedFileExtensions  pdf, json, svg
compression            none
encryption             true
antivirus              true
transformations        false
```

If the hosted project refuses or changes a setting, report drift and stop. Do not weaken it silently.

| Topic           | Rule                                                                                                                                                      |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ownership       | The report engine writes report files. The delivery engine reads them, and deletes expired ones from Phase 17. The web server reads after an access check |
| File ID         | `rpt_` plus the first 32 hex characters of SHA-256 over report ID, revision and file kind. An upload retry finds the first result                         |
| File name       | `report.pdf`, `content.json` or `chart.svg`. The file ID carries identity. No names, phone numbers, order numbers or birth data                           |
| Content checks  | Extension, signature bytes and size before upload. SVG is sanitised and never served to a browser as active content                                       |
| Revisions       | Every report revision gets new files. Never overwrite                                                                                                     |
| Upload recovery | Upload, verify size and checksum, then set the file ID by compare-and-set. After an unknown result, read by the deterministic ID                          |
| Download        | Phase 15 streams through the web server with `Cache-Control: private, no-store` and `Content-Disposition: attachment`. No public URLs, no file tokens     |
| Listing         | No route lists files. No user holds a read permission                                                                                                     |
| Expiry          | `reports.retainUntil` decides. Delete the file, confirm it is gone, then mark the row. Orphans are reported, not deleted, until a reviewed cleanup exists |
| Recovery        | Free has no backup. A lost PDF is rendered again from the frozen snapshot and saved content, without new paid calculations                                |
| Capacity        | 2 GB includes deployments and may be shared with other projects. Warn at 70% and stop new non-essential files at 85%, both configurable from Phase 03     |

Phase 02 defines and tests this configuration. It uploads nothing.

## 7. Required tests

Use synthetic identities only. [verification.md](verification.md) lists the test IDs.

**Local:** every table and the bucket match I-01; adding any role to a definition fails validation; each service can use only its listed tables; the Function definitions have empty execute access and exactly the listed scopes; seeded secrets, phone numbers, emails and birth data never reach log output; no built bundle contains the marker secret.

**Hosted, after approval:** without a key, reading and listing each Phase 02 table and the bucket is refused; creating a row is refused; starting either Function is refused; a signed-in synthetic user who is not in the team is refused as well; the scoped Function key works for its listed purpose.

Phases 04, 05, 06 and 16 add the ownership, token, MFA and cross-customer tests when those features exist.
