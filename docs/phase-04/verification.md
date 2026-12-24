# Phase 04 | Verification

Recorded 24 December 2026. **Phase 04 is built, tested on this computer and checked on `arthaveda-dev`. 20 of 21 hosted checks passed. C15, usage and cost, shows no charge so far; its planned next-day reading is due on or after 25 December.** Current results: [hosted results](#hosted-results) and [final local run](#final-local-run). The sections in between are records of earlier moments and are kept as written.

## Checks run

Windows, Node 24. All parts of `npm.cmd run check` were run on the final code as separate commands, with independent parts side by side, not as the single command.

| Check                                               | Result                                                                                   |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Lint, formatting, types                             | Pass                                                                                     |
| Unit and integration tests                          | Pass: 663 tests in 62 files (after the Q1 fix)                                           |
| Mock infrastructure plan, Function packaging        | Pass                                                                                     |
| Production build and search of browser files        | Pass. No private marker, simulator marker, made-up email or server SDK                   |
| Browser tests, production build, 360 px and 1280 px | Pass: 25 passed, 1 skipped on purpose (first setup runs once per server, at phone width) |
| Browser tests, development mode (`E2E_DEV=1`)       | Pass: 25 passed, 1 skipped, after one fix (below)                                        |
| `npm.cmd audit`                                     | Not run. It sends the package list to an outside service                                 |

## Fixed at the final review

- D1, D3 and D6 from the [security review](security-review.md). With each fix taken out, its test failed.
- Email typed on the sign-in page before it finished loading was wiped. Fields are now read-only until the page is ready.
- Two test gaps closed: every dashboard page calls the guard, and eight audit actions had no test.

One Phase 04 test (A-04, setup interrupted between the code and the switch) was changed. It confirmed the authenticator behind the app's back, which is now the refused D1 case. It now interrupts the app itself.

## Plan tests

Local results are simulated. **The last column is from before the hosted run** and is kept as a record. For hosted results see [below](#hosted-results). Its C numbers are those of the first proposal; the checks to run now are in [the revised proposal](hosted-verification-plan.md#part-6--checks), which names what each one proves.

| ID   | Case                                        | Test                                                                             | Local                                                                                                                     | Hosted              |
| ---- | ------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| A-01 | Owner reaches everything                    | `admin-signin`, `admin-screens.spec`                                             | Pass                                                                                                                      | Not done (C3, C5)   |
| A-02 | Same answer for every wrong sign-in         | `admin-signin`                                                                   | Pass                                                                                                                      | Not done            |
| A-03 | Password only gives nothing                 | `admin-signin`, `admin-identity-adapter`                                         | Pass                                                                                                                      | Not done (C4)       |
| A-04 | Setup window and interruptions              | `admin-signin`, `admin-security`                                                 | Pass                                                                                                                      | Not done (C3, C17)  |
| A-05 | Wrong, expired, malformed and reused codes  | `admin-signin`                                                                   | Pass                                                                                                                      | Not done (C6)       |
| A-06 | Recovery codes                              | `admin-signin`                                                                   | Pass                                                                                                                      | Not done (C8, C9)   |
| A-07 | Time limits                                 | `admin-signin`                                                                   | Pass, with a controlled clock                                                                                             | Not done (C19)      |
| A-08 | Sign-out and revocation                     | `admin-signin`, `admin-screens.spec`                                             | Pass                                                                                                                      | Not done (C7, C14)  |
| A-09 | Tampered cookies                            | `admin-signin`, `admin-cookies`                                                  | Pass                                                                                                                      | Not done            |
| B-01 | Guest                                       | `admin-guard`, `admin-screens-server`, `admin-screens.spec`                      | Pass. Every route was called. Pages: one opened in a browser, the guard call checked in all                               | Not done (C1, C2)   |
| B-02 | Ordinary user                               | `admin-guard`                                                                    | Pass                                                                                                                      | Not done            |
| B-03 | Six roles against every route               | `admin-guard`, `admin-capabilities`                                              | Pass                                                                                                                      | Not done            |
| B-04 | Changed or removed membership               | `admin-guard`                                                                    | Pass                                                                                                                      | Not done (C13)      |
| B-05 | Direct requests with invented roles         | `admin-guard`                                                                    | Pass                                                                                                                      | Not done            |
| B-06 | Raising privileges                          | `admin-members`                                                                  | Pass                                                                                                                      | Not done            |
| B-07 | Identity service failing                    | `admin-guard`                                                                    | Pass                                                                                                                      | Not done            |
| B-08 | Fresh authentication                        | `admin-guard`, `admin-signin`                                                    | Pass                                                                                                                      | Not done (C8)       |
| B-09 | Last owner                                  | `admin-members`                                                                  | Pass                                                                                                                      | Not done            |
| C-01 | Attempt limits                              | `admin-throttle`                                                                 | Pass                                                                                                                      | Not done (C10, C11) |
| C-02 | Known device during an attack               | `admin-throttle`                                                                 | Pass                                                                                                                      | Not done (C10)      |
| C-03 | Counters unavailable                        | `admin-throttle`                                                                 | Pass                                                                                                                      | Not done            |
| C-04 | No email or address stored                  | `admin-throttle`                                                                 | Pass                                                                                                                      | Not done (C20)      |
| C-05 | Forged requests                             | `admin-origin`, `admin-guard`                                                    | Pass. That GET changes nothing was checked by reading the code, not by a test                                             | Not done            |
| D-01 | Two editors                                 | `admin-api`, `admin-screens.spec`                                                | Pass                                                                                                                      | Not done            |
| D-02 | Out-of-date approval                        | `admin-api`                                                                      | Pass                                                                                                                      | Not done            |
| D-03 | Repeated publish and rollback               | `admin-api`, `audit`                                                             | Pass                                                                                                                      | Not done (C12)      |
| D-04 | Locked and hidden settings                  | `admin-api`                                                                      | Pass                                                                                                                      | Not done            |
| D-05 | Ordering recovery marker                    | `admin-api`                                                                      | Pass                                                                                                                      | Not done            |
| D-06 | Approving your own work                     | `admin-api`                                                                      | Pass                                                                                                                      | Not done            |
| E-01 | Right audit row for every action            | `audit`, `admin-signin`, `admin-members`, `admin-screens-server`, `provisioning` | Pass                                                                                                                      | Not done (C12)      |
| E-02 | Audit write fails                           | `audit`, `admin-signin`, `admin-members`, `admin-security`, `provisioning`       | Pass                                                                                                                      | Not done            |
| E-03 | Secrets stay out                            | `admin-leaks`, `admin-screens.spec`, `tests/build.mjs`                           | Pass                                                                                                                      | Not done (C18, C20) |
| E-04 | Changes made outside the app                | `admin-members`, `provisioning`                                                  | Pass                                                                                                                      | Not done (C15)      |
| F-01 | Simulated mode refused beside real settings | `admin-environment`                                                              | Pass                                                                                                                      | Not applicable      |
| F-02 | Missing settings                            | `admin-environment`, `admin-guard`                                               | Pass for routes and the page check. The closed screen was not opened in a browser                                         | Not done (C1)       |
| F-03 | Simulator absent from browser files         | `tests/build.mjs`, `admin-screens.spec`                                          | Pass                                                                                                                      | Not done (C18)      |
| G-01 | 360 px and 320 px                           | `admin-screens.spec`                                                             | Pass. At 320 px five pages were checked, not all                                                                          | Not done            |
| G-02 | Lost connection, double tap, Back, reload   | `admin-screens.spec`, `admin-signin`                                             | **Partly.** Lost answer after saving: pass. Not tested in a browser: loss before sending, double tap, reload during setup | Not done            |
| G-03 | Session ends while editing                  | `admin-screens.spec`                                                             | Pass                                                                                                                      | Not done            |
| G-04 | Back after sign-out                         | `admin-screens.spec`                                                             | Pass                                                                                                                      | Not done (C7)       |

Provisioning, migration `0007` and the member commands passed against the mock target and stubs (`provisioning`, `migration-0007`, `hosted-cli`). The Appwrite sign-in adapter passed the same two behaviour tests as the simulator, using a stub.

## Scope check

- No later-phase feature: later capabilities are names only, with no route or page.
- Still two Functions and Appwrite Free. No third-party package was added; the lockfile gained only the `@arthaveda/admin` workspace.
- Migrations `0001` to `0006` are unchanged. Existing Phase 02 and 03 tests changed only where they count migrations, and the import rules gained new cases.
- The upload command in the hosted proposal was tried locally and gives a complete file with no private settings file. Nothing was uploaded.

## Still open

- All hosted checks, including whether Appwrite's MFA, scopes, headers and transactions behave as documented ([facts to verify](implementation-plan.md#1-appwrite-facts)).
- D7 and D10 in the [security review](security-review.md#open).
- The G-02 cases above, for QA to try by hand.

## Independent QA, 24 December 2026

**Result for the local work: FAIL**, on item 8 only. **Q1 is since fixed and passed [QA retest](#qa-retest-24-december-2026), so the local work now passes.** The fix is described [below](#q1-fix-24-december-2026-awaiting-qa-retest). The results in this section are QA's, from before the fix. Made-up accounts and simulated services. No hosted access. No product code was changed. Hosted items are waiting for the owner and are not counted as failures.

### Failure

**Q1 (medium): refused publications and refused member changes leave no Activity record.** Refusals for a missing permission are recorded as `access.denied`. These are not recorded at all:

- publishing your own work when another publisher exists (`self_approval`);
- publishing or rolling back with an out-of-date approval (`stale`);
- trying to change a locked setting (`locked_setting`);
- an owner trying to give the owner role, or to remove their own membership (`forbidden`).

To repeat: run `node scripts/admin-sim-dev.ts`. As `administrator`, save and send a website notice for review, then call `POST /api/admin/releases/publish` for it (the answer is `self_approval`). As `owner`, open Activity: there is no new row. Scripts: `dist/qa/refused.mjs` and `dist/qa/refused-members.mjs` (rows 27 to 27, and 22 to 22). The [implementation plan](implementation-plan.md#6-audit) lists only denied access and failed sign-in, so the code follows the plan but not the task's requirement.

### Done-when list

| #   | Item                              | Result | Evidence                                                                                                                                                                          |
| --- | --------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | No public administrator sign-up   | Pass   | Guessed sign-up addresses answer 404, 405 or a redirect to sign-in. Ordinary user gets the same answer as a wrong password, no cookie, and all 28 protected routes refuse         |
| 2   | Authenticator step required       | Pass   | Password only: all 28 routes answer `mfa_required`, 10 pages redirect to the code step, the existing authenticator cannot be replaced                                             |
| 3   | Old and incomplete sessions       | Pass   | Idle 30 minutes, absolute 8 hours, password-only 10 minutes (controlled clock). Signed-out, revoked, removed-member and forged cookies refused                                    |
| 4   | Six roles enforced                | Pass   | Each role against every route except the two that would remove its own authenticator or codes. Denied screen checked in a browser for the content role                            |
| 5   | Direct requests                   | Pass   | Guest, ordinary user, restricted roles, removed member. Forged origin, header, content type and fetch metadata refused                                                            |
| 6   | Screens at 360 px and desktop     | Pass   | 24 addresses at each width: no sideways scroll, no unnamed controls, no page errors. Forms, validation, lost request, offline, double tap, reload, revoked session mid-edit       |
| 7   | Phase 3 safeguards                | Pass   | Existing tests changed only for the added migration. Locked, reserved and probe keys refused. A simulated recovery hold could not be changed by switch or rollback                |
| 8   | Audit of events, no secrets       | FAIL   | Q1. Sign-in, permission-denied and successful publication events are present. No password, secret, email or cookie in the log or server output                                    |
| 9   | Hostile and repeated input        | Pass   | Wrong, malformed, replayed and simultaneous codes, lockouts, simultaneous edits, stale approval, repeated publish and rollback                                                    |
| 10  | Recovery and retention documented | Pass   | [Recovery guide](recovery.md). The command and retention parts use technical terms and need the person who runs the setup                                                         |
| 11  | `npm.cmd run check`               | Pass   | Single command, exit 0, about 3 minutes: 651 tests in 61 files, 25 browser tests passed, 1 skipped on purpose. No Windows browser crash. Gemini and Groq keys removed for the run |
| 12  | Hosted proposal                   | Pass   | States nothing has been run. Waiting for owner                                                                                                                                    |
| 13  | Records accurate                  | Pass   | Local and hosted separated, no Phase 04 box ticked                                                                                                                                |
| 14  | Scope                             | Pass   | Still two Functions, no new third-party package, providers shown as simulated, no new business figures                                                                            |

The G-02 cases listed as not tested above (loss before sending, double tap, reload during setup) passed at both widths. After a reload in the last setup step, the person signs in with the next code and is not shown the recovery-code screen; Overview asks for codes instead.

**Not tested:** anything hosted; development mode (`E2E_DEV=1`); `npm.cmd audit`; a real phone or authenticator app; browsers other than the test browser; a screen reader or full accessibility audit; historical order settings beyond the existing automated tests.

## Q1 fix, 24 December 2026, awaiting QA retest

Refused and failed changes are now recorded as `<action>.refused` and shown in Activity in words. What is recorded and what is left out: [implementation plan](implementation-plan.md#refused-and-failed-changes). The answer the person sees is unchanged. `tests/integration/admin-refusals.test.ts` covers the recorded refusals, submitted values, the hourly limit and an audit write failure.

- `npm.cmd run check`, single command: exit 0. 663 tests in 62 files, 25 browser tests passed, 1 skipped on purpose.
- QA's scripts against that build: `dist/qa/refused.mjs` 7 of 7 (Activity rows 28 to 30), `dist/qa/refused-members.mjs` 1 of 1 (rows 22 to 24).
- Not checked: the Activity screen by eye in a browser (the wording is covered by one test), anything hosted, development mode.

## QA retest, 24 December 2026

**Result for the local work: PASS (14 of 14 items).** Q1 is closed. Items 1 to 7, 9, 10 and 12 to 14 rest on the first QA run above; only what the fix could affect was repeated. Made-up accounts and simulated services. No hosted access. No product code was changed.

- `npm.cmd run check`, single command: exit 0, 161 seconds. 663 tests in 62 files, 25 browser tests passed, 1 skipped on purpose. No Windows browser crash.
- `dist/qa/retest.mjs` against that build: 119 of 119. The earlier `refused.mjs` (7 of 7) and `refused-members.mjs` (1 of 1) also pass.
- Each refusal left exactly one row with the right action, outcome and reason, saved nothing, and gave the usual answer: own work, out-of-date publish and rollback approval, reused request key, locked setting (draft and removal), reserved scope, language and provider, out-of-date switch, giving the owner role, changing or removing yourself, out-of-date role change and reconcile, unknown member sign-out, publish and removal after a recovery-code sign-in, and authenticator setup while closed. Repeats added no rows.
- 120 invented targets added 2 rows. No submitted value, email, password, key, code or cookie in the rows or server output.
- Publish, rollback and retirement each recorded once. Role change, removal and sign-out each left one "started" and one result row. Repeating the same request added nothing.
- Activity shows the refusals in words at 360 px and 1280 px, with no sideways scroll or page errors.

Not tried over HTTP by QA: `last_owner`, `not_an_owner`, `change_in_progress` and a failed audit write (the automated tests in `admin-refusals.test.ts` passed in the run above). Also not tested: anything hosted, development mode, `npm.cmd audit`, a real phone or authenticator app, other browsers, a screen reader.

## Revision 1, 24 December 2026: owner's decisions, awaiting QA

Local only. No hosted access. The code and rules are in the [implementation plan](implementation-plan.md), sections 5 and 16.

- `npm.cmd run check`, single command: exit 0. 709 tests in 64 files, 32 browser tests passed, none skipped.
- With each safeguard taken out one at a time, its test failed: one owner, 24-month retention, record and log disagreeing, session number, accepted factors, caller headers. The files were then restored exactly.
- Migrations `0001` to `0007`, both Functions and the table list are unchanged by this revision.

Existing tests changed, and why:

| Test                                            | Change                                                                                                                                                                 |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `provisioning`: second owner                    | A second owner used to be allowed with a switch. It is now always refused                                                                                              |
| `admin-members`: two owners at once             | The second owner is made by hand in the test, because nothing in the product can make one                                                                              |
| `admin-members`: role change                    | The old session now ends (`session_required`). The refusal by role is checked after a new sign-in                                                                      |
| `audit`: 60-minute enrolment grant              | Removed. The setup window is no longer read from the log. `admin-signin` "closes a grant after an hour" covers it                                                      |
| `audit`: function list and identities           | Three functions that read access from the log are gone. One narrow identity, `admin_members`, was added                                                                |
| `admin-guard` and the shared fixture            | Cookies carry the session number. Members are recorded in the new place                                                                                                |
| `admin-screens`, `admin-api`, `shell` (browser) | One server for each screen size, since there is one owner. Setup now runs at both sizes. `shell` also allows the second local port, 3188. `admin-api` uses one account |

## Part A, hosted, read only, 24 December 2026

Approved by the owner and finished. Only read commands; nothing on `arthaveda-dev` was created, changed or deleted.

| Item                                                         | Found                                                                |
| ------------------------------------------------------------ | -------------------------------------------------------------------- |
| Users, admin team members, sites                             | None                                                                 |
| Tables                                                       | 10, none with permissions                                            |
| Functions                                                    | 2, no public execute access                                          |
| Migration plan                                               | Creates only `audit_logs`; no drift, nothing unmanaged               |
| Email/password, magic link, anonymous, invites, passkey, JWT | Off                                                                  |
| **Email one-time code and phone sign-in**                    | **On**                                                               |
| **User limit**                                               | **None**                                                             |
| **Second factors allowed**                                   | **Email and phone, besides the authenticator app**                   |
| **Password rules**                                           | **Minimum 8, common-password list off** (breached-password check on) |
| **Session length**                                           | **1 year** (sessions end on password change: on)                     |
| **API keys**                                                 | **One, `dev`: 132 permissions, no expiry**                           |

Not checked: usage figures, whether the user limit blocks Console-created users, which permission ends another person's sessions.

## Revision 2, 24 December 2026: security check and revised proposal

Local only. No hosted access. Public Appwrite documentation was read.

- [Second security check](security-review.md#second-check-revision-1): one defect fixed (F4, a revoked session could be revived by its own in-flight request). Its test, added to `admin-member-state`, failed before the fix. No existing test changed. Risks D10 to D12 added.
- [Recovery guide](recovery.md) and [hosted proposal](hosted-verification-plan.md) rewritten for one owner. The PowerShell probe, the C16 script and every Console step are untried.
  - `npm.cmd run check`, single command: exit 0. 710 tests in 64 files, 32 browser tests passed, none skipped. The one `admin_key` log line is the runner test calling the app without a key, on purpose.
- Not verified: anything hosted beyond Part A, `npm.cmd audit`, development mode. QA has not yet tested this revision.

## Revision 3 local QA after handover, 24 December 2026

Codex ran `npm.cmd run check` in the Paperclip checkout. Exit 0. All 710 tests in 64 files and all 32 production browser tests passed. This included phone and desktop layouts, configuration recovery, admin permissions and local runner checks with a simulated Appwrite service.

All five additional offline cases in the uncommitted QA scratch file `dist/qa/rev3.test.ts` passed separately. They covered duplicate owners, concurrent owner replacement immediately and after 800 days, access and rollback after old audit rows were removed, and ending a password-only session when the provider refused revocation. The scratch file is outside the regular suite.

The revised plan uses one owner and a loopback server. The temporary restricted account needs separate approval. Only Part A has hosted evidence. No hosted access, public deployment or live identity checks were performed in this QA run.

## Hosted Parts 1 and 2

On `arthaveda-dev`, the CLI confirmed all listed sign-in methods disabled, authenticator-only MFA, a 12-character minimum, dictionary and personal data checks enabled, and 28,800-second sessions. Migration `0007-audit` was the only planned table addition. Plan hash `212bfc2eb2eee5146c34b2552210132026fc0680fb2ca50de57bd58e09a8c3e6`. Apply and verify exited 0. The repeat plan found 172 matches, zero creations and no drift. After migration there were zero users and zero administrator memberships. Parts 3–7 including the temporary restricted user are approved and pending. No public site approved.

## Hosted Parts 3 and 4

Two active users, neither flagged for a breached password after the temporary password change. The owner account includes a phone number. Phone authentication remained off. Email/password was found enabled after account creation and was disabled before setting the user limit to two. The public registration check returned HTTP 501 (method disabled), then HTTP 400 (user count exceeded) immediately after enabling email/password. The verified user count and limit both remained two. No probe user was created. Owner enrolment has not started.

## Hosted Part 5 and initial access checks

Owner provisioning and setup grant succeeded. The owner reported reaching the dashboard. Appwrite confirmed MFA enabled and exactly one owner. The separate temporary account was provisioned as support only. Both membership checks passed before and after adding support. Signed-out requests redirected to sign-in without the simulated label. Both the identity and members APIs returned 401. C16 and remaining interactive checks are pending.

## C16 and C17 preparation

C16 passed. The temporary support account received “Setup is not open” after enrolling directly through Appwrite. The subsequent check found zero sessions but a remaining TOTP factor. The operator removed it from the temporary account only and verified TOTP was false. Membership verification passed. C17 awaits sign-in through the application.

## C17 passed

Owner-supplied screenshots showed the support dashboard with only Overview and My account in navigation. Direct visits to Members and Settings were denied. The members API returned forbidden without member data. Appwrite confirmed MFA, only the support role and one active test session before C18. The membership check passed.

## C18 passed

The owner reported the sign-out confirmation and showed the support browser back at sign-in. Appwrite confirmed zero sessions for the temporary user, down from one, and the support role was unchanged.

## C5 passed

With the owner password accepted and MFA pending, a separate tab in the same browser context redirected Members to verification. The members API returned HTTP 403 with mfa_required and no member data.

## C6 and C10 passed

After the owner completed MFA, Members and Overview loaded. Through the local runner connected to Appwrite, Website notice version 3 was drafted, submitted and published alone in release 6. Release 1 was restored. The history confirmed the rollback. Activity showed sign-in, draft, submission, publication and rollback. No credentials or email addresses were visible in the displayed events. This is partial evidence for C14.

## C19 and C8 passed

The owner changed the temporary member from Support to Content. Appwrite showed zero sessions, the new role and a successful membership check. The previous session returned to sign-in on its next action. After a fresh sign-in, Content had the notice draft editor, no publishing action, read-only feature controls, and denial on Members and its API. No draft was saved as Content. Sign out, Back and Reload each ended at sign-in.

## C20 first attempt, incomplete

Appwrite reported password and TOTP on the temporary Content session. The account page offered replacement, but confirmation returned a role denial. The account.self route permits Content. The adapter maps several provider errors to the same refusal, so the cause is unconfirmed. TOTP remained enabled and membership checks passed. Recovery-code sign-in and replacement still need verification.

## C20 recovery-code session

Appwrite confirmed password and recoveryCode on the temporary session. Replacing the authenticator was refused again. TOTP and MFA remained enabled and check-members passed. Appwrite upstream Account/MFA/Authenticators/Delete.php rejects removal of the last factor. This is a likely cause, not a confirmed hosted error type. The app mapped the refusal to an incorrect role message. C20 remains open.

## C20 recovery-code replacement

The temporary member reported saving the replacement set. The hosted audit log confirms a successful recovery sign-in and subsequent successful recovery-code replacement. An earlier failed sign-in predates replacement and cannot establish rejection of old codes. No code values were inspected.

## Hosted results

`arthaveda-dev`, 24 December 2026, through the local runner. Times are UTC. "Owner saw" means the owner reported it; the rest was read from Appwrite, the audit log or the responses. No public site was used.

| ID  | Result                                     | Evidence                                                                                                                                                                                                                                                                                                                                                             |
| --- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | Pass                                       | Public sign-up refused, HTTP 501, method off                                                                                                                                                                                                                                                                                                                         |
| C2  | Pass                                       | With email/password on, refused by the user limit, HTTP 400. User count unchanged                                                                                                                                                                                                                                                                                    |
| C3  | Pass                                       | Signed out: sign-in page without the simulated label, APIs 401                                                                                                                                                                                                                                                                                                       |
| C4  | Pass                                       | Owner set up the authenticator and saw the dashboard. Appwrite showed MFA on                                                                                                                                                                                                                                                                                         |
| C5  | Pass                                       | Password only: sent to the code step, APIs 403 `mfa_required`                                                                                                                                                                                                                                                                                                        |
| C6  | Pass                                       | After the code, Overview and Members opened                                                                                                                                                                                                                                                                                                                          |
| C7  | Pass                                       | Code accepted 09:35:21, the same code refused 09:35:26                                                                                                                                                                                                                                                                                                               |
| C8  | Pass                                       | Sign out, Back and Reload each ended at sign-in                                                                                                                                                                                                                                                                                                                      |
| C9  | Pass                                       | Five 401, then 429 with `Retry-After`. The signed-in owner browser kept working                                                                                                                                                                                                                                                                                      |
| C10 | Pass                                       | Notice drafted, submitted, published (release 6) and rolled back (release 1), all in Activity                                                                                                                                                                                                                                                                        |
| C11 | Pass, after a fix                          | First run also signed out the browser that asked. After the fix it stayed in, with exactly one session left, and the other got `session_required` (09:44:48)                                                                                                                                                                                                         |
| C12 | Pass                                       | Last active 09:40:57, refused at 10:28:59 with 401, no sign-out recorded. Appwrite's own session had already gone shortly before the click, so our 30-minute limit was not seen on its own here. It is tested locally                                                                                                                                                |
| C13 | Pass                                       | `check-members` `ok: true`, one owner. Again after the close-down                                                                                                                                                                                                                                                                                                    |
| C14 | Pass                                       | 9 API answers, 10 pages, 20 page files, 50 Activity rows and the runner output: no password, code, key, cookie value, email or phone                                                                                                                                                                                                                                 |
| C15 | **No charge so far. Next-day reading due** | Read in the Console on 24 December, soon after the tests. [Details](#usage-and-cost-24-december-2026)                                                                                                                                                                                                                                                                |
| C16 | Pass                                       | Authenticator added straight at Appwrite: "Setup is not open"                                                                                                                                                                                                                                                                                                        |
| C17 | Pass                                       | Support saw only Overview and My account. Members, Settings and the API refused                                                                                                                                                                                                                                                                                      |
| C18 | Pass                                       | Signed out everywhere, zero Appwrite sessions, Appwrite confirmed it                                                                                                                                                                                                                                                                                                 |
| C19 | Pass                                       | Role change ended the session. Content got the content screens only                                                                                                                                                                                                                                                                                                  |
| C20 | Pass, after a fix                          | First refused by Appwrite. After the fix: replaced-set code refused (09:43:59), new code worked (09:44:24), authenticator removed (09:45:08), all sessions ended, password alone refused on 6 of 6 endpoints, new authenticator set up (10:35:25), MFA on again, codes replaced (10:35:41), a code worked once (10:40:44) and was refused the second time (10:41:13) |
| C21 | Pass                                       | Removed while signed in: 401 on the next request (10:42:55), zero sessions. Signing in again gave the same answer as a wrong password (owner saw)                                                                                                                                                                                                                    |

**Two defects were found and fixed**, each with tests that failed first: F5 and F6 in the [security review](security-review.md#fixed). The misleading role message was corrected as well (F7).

**Limits of this evidence**

- Replacing the authenticator was checked on hosted after a sign-in with a recovery code. After a sign-in with the authenticator it was tested locally only, with the fix.
- One `guard_unavailable` at 10:35:57 is unexplained (D14). Access was refused.
- `replace-owner` was not tried on hosted Appwrite.

### Close-down, Part 7

Read back afterwards: only the `dev` key, one user, one owner membership, zero sessions, user limit 1, every sign-in method off, authenticator as the only second factor, `audit_logs` and its rows in place, no sites. The owner's MFA, authenticator and recovery codes are unchanged. The plan shows 172 matches, nothing to create and no drift.

The temporary key and user were already gone, and email/password already off, when the approved clean-up command ran. That command had stopped without changing anything. The remaining steps, the user limit and the owner's sessions, were then done.

### Usage and cost, 24 December 2026

Read in the Appwrite Console, about 30 minutes after the last hosted test. Appwrite says these figures can be up to 4 hours late. The plan asks for a reading on the next day, so C15 stays open until then.

- The organisation is on the **Free** plan. No invoices, no payments and **no payment method on file**. Billing cycle 30 November to 30 December.
- `arthaveda-dev` in the last 24 hours: 8,300 requests.

| Organisation, this cycle | Used     | Free limit   |
| ------------------------ | -------- | ------------ |
| Database reads           | 6,600    | 500,000      |
| Database writes          | 2,000    | 250,000      |
| Bandwidth                | 26.52 MB | 5 GB         |
| Storage                  | 17.14 MB | 2 GB         |
| Monthly users            | 2        | 75,000       |
| Function runs            | 25       | 750,000      |
| Function compute         | 0        | 100 GB-hours |

### Delivery audit, 24 December 2026

Before the pull request, the sign-in, guard, member, attempt-limit, cookie and audit code was read again against the roadmap, and the hosted state was read again. No new defect was found.

| Roadmap item                                                   | Code                                                  | Local tests                                                | Hosted                                                                |
| -------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------- |
| First owner, no public registration                            | `members.ts` refuses a second owner in every path     | `provisioning`, `admin-member-state`                       | C1, C2, C4, C13                                                       |
| MFA, recovery codes, expiry, revocation, owner recovery        | `sessions.ts`, `guard.ts`, `appwrite/identity.ts`     | `admin-signin`, `admin-security`, `admin-identity-adapter` | C4 to C8, C11, C12, C18, C20. `replace-owner` is local only           |
| Server-enforced roles                                          | `capabilities.ts`, one guard applied from `routes.ts` | `admin-guard`, `admin-capabilities`, `admin-api`           | C5, C17, C19, C21. Administrator, reviewer and analyst are local only |
| Navigation, overview, settings, providers, languages, features | `apps/web/src/app/admin`                              | `admin-screens.spec` at 360 px and 1280 px                 | C6, C10. A real phone was not used                                    |
| Redacted audit entries                                         | `audit.ts` refuses anything but listed codes          | `audit`, `admin-audit`, `admin-leaks`                      | C10, C14                                                              |
| Attempt limits                                                 | `throttle.ts`, counted before Appwrite is asked       | `admin-throttle`                                           | C9                                                                    |

**Retention.** The rule is to delete audit rows older than 24 months. A test proves sign-in, member checks, role changes and recovery still work with every old row gone. The job that deletes them is not built, so nothing is deleted today.

**Hosted state, read again:** one user, one owner membership, zero sessions, user limit 1, every sign-in method off, authenticator the only second factor, only the `dev` key (132 permissions, no expiry, unchanged), no sites, no webhooks, no messaging providers, two Functions, 122 audit rows, 172 infrastructure matches with no drift.

**Appwrite Console account:** its own MFA was checked. The result was given to the owner directly and is not published, because this repository is public. It is separate from the owner's admin account, where MFA is on. See [owner actions](../owner-actions.md).

## Final local run

After the last code change, on Windows with Node 24, as separate commands.

| Check                                                      | Result                                                   |
| ---------------------------------------------------------- | -------------------------------------------------------- |
| Lint, formatting, types                                    | Pass                                                     |
| Unit and integration tests                                 | Pass: 724 tests in 64 files                              |
| Mock infrastructure plan, Function packaging               | Pass                                                     |
| Production build and search of browser files               | Pass: 35 page files and 12 server files                  |
| Browser tests, production build, 360 px and 1280 px        | Pass: 32 (13 phone, 13 desktop, 6 local runner)          |
| Browser tests, development mode                            | Pass: 26 (13 phone, 13 desktop)                          |
| Search for the real keys, owner's user ID, email and phone | None in the changed files, page files or `dist`          |
| `npm.cmd audit`                                            | Not run. It sends the package list to an outside service |

The first try at the build check failed because it was started without npm, which it needs. Some later builds through `npm exec -- node` passed but used another Node version (27 alpha) that npm had fetched. The build was then repeated on Node 24.15.0, and the results above are from that build. No test failed or was skipped.

**GitHub Actions.** On the first commit of the pull request, one of two runs failed in the browser test for first setup. The fault was in the test: it typed the next code before the screen had cleared the refused one, so nothing was sent. Holding back the refusal by half a second gave the same error, and the corrected test passed under the same delay. The application was not changed.
