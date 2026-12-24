# Phase 04 | Hosted verification proposal (revision 2)

**Finished on 24 December 2026, except the next-day reading of C15** (usage page, on or after 25 December; no charge on 24 December). Parts 1 to 7 were approved and run, including the temporary account. Part S was not run. Results: [verification](verification.md#hosted-results). The text below is the plan as approved, so it speaks of these steps as still to come. Running any of it again needs new approval. Project: `arthaveda-dev`. Made-up data only, apart from your own owner email. Written 24 December 2026.

## What Part A found

Read only, nothing changed. **Expected:** 0 users, 0 admin team members, 0 sites, 10 tables with no permissions, 2 Functions; the migration plan creates only `audit_logs`, with no drift. Email/password, magic link, anonymous, invites, passkey and JWT are off. Sessions end on a password change, and the breached-password check is on.

**Problems:**

| #   | Found                                                                        | Fixed by                                                         |
| --- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| A1  | **Email one-time code and phone sign-in are on**: a sign-up window may exist | Part 1                                                           |
| A2  | No user limit                                                                | Part 3                                                           |
| A3  | Email and phone are allowed as second factors                                | Part 1                                                           |
| A4  | Password minimum 8, common-password list off                                 | Part 1                                                           |
| A5  | Session length 1 year                                                        | Part 1                                                           |
| A6  | The only API key, `dev`, has 132 permissions and no expiry                   | Your choice, not a condition ([below](#the-dev-key-your-choice)) |

Appwrite's own activity log lasts 1 hour on Free (documented).

## What you are approving

Each part is approved on its own. The order matters.

| Part | What                                                            | Changes hosted state         | Needs         |
| ---- | --------------------------------------------------------------- | ---------------------------- | ------------- |
| 1    | Close the open sign-in methods and tighten rules                | Settings                     | None          |
| 2    | Migration `0007-audit`                                          | One table                    | None          |
| 3    | Create your owner user, then set the user limit                 | One user, one setting        | 1             |
| 3T   | Also create **one temporary restricted user** (separate yes/no) | One user                     | 1             |
| 4    | Prove sign-up is refused, turn email/password on, prove again   | One setting                  | 3             |
| 5    | Provision the accounts and set up authenticators                | Team rows, member rows       | 2, 4          |
| 6    | Checks, through the local runner. **No public site**            | Test rows                    | 5             |
| 7    | Close down                                                      | Removes the temporary things | Any of 3 to 6 |
| S    | **Optional, not recommended now:** a short public test site     | Publishing                   | Separate      |

Part 1 comes before the migration (the suggested order had it after) because the open methods in A1 are a window **today**, and closing them depends on nothing.

**Cost: zero.** Appwrite Free, no email, SMS or WhatsApp sent by us. If any screen asks for a card or an upgrade, stop.

## Rules for every part

- **You** make every Console change, type every password and create every key. The team never does. Send the team user IDs only: no passwords, keys, codes or screenshots of them.
- **The team** runs the repository commands, each only after your yes for that part, and may not change Console settings.
- **The sign-up rule:** while **Email/Password is on, the number of users must equal the user limit**. Before deleting a user or raising the limit, turn Email/Password **off**.
- Anything that differs from "expected": stop, change nothing more, report.

Console menu names come from Appwrite's documentation and SDK. None has been tried on this project.

### Team commands

The team uses the operator settings already in Paperclip. In the project folder, `CLI` means `node infrastructure/appwrite/src/cli.ts`, and `HOSTED` means `--target hosted --project $env:ARTHAVEDA_INFRA_PROJECT_ID`.

- Read: `$env:ARTHAVEDA_INFRA_ALLOW = "read"`, then `CLI plan HOSTED`. It prints `planHash`.
- Write: `$env:ARTHAVEDA_INFRA_ALLOW = "apply"`, and add `--plan-hash <hash from a fresh plan>`.

If the stored key is refused, stop and report. A new operator key is your step.

## Part 1 | Close the sign-in methods and tighten rules

Email/Password stays **off** throughout. **Who:** you, in the Console. **Command:** none. Write down every "before" value you see.

| #   | Setting (Console → **Auth**)                               | Before             | After                                               | Undo          |
| --- | ---------------------------------------------------------- | ------------------ | --------------------------------------------------- | ------------- |
| 1.1 | **Settings** → Email OTP                                   | On                 | Off                                                 | Turn on       |
| 1.2 | **Settings** → Phone                                       | On                 | Off                                                 | Turn on       |
| 1.3 | **Settings** → magic URL, anonymous, invites, JWT, passkey | Off                | Off (confirm)                                       | None needed   |
| 1.4 | **Settings** → every OAuth2 provider                       | Note it            | Off                                                 | Back to noted |
| 1.5 | **Security / Policies** → MFA factors                      | TOTP, email, phone | **TOTP only** (and no custom factor)                | Back to noted |
| 1.6 | **Policies** → **Passwords** → minimum length              | 8                  | 12 or more                                          | 8             |
| 1.7 | **Policies** → **Passwords** → dictionary; personal data   | Off; note it       | On; On                                              | Back to noted |
| 1.8 | **Policies** → **Sessions** → session length               | 1 year             | **8 hours** (28,800 seconds), what the app asks for | 1 year        |
| 1.9 | Sessions end on password change; breached-password check   | On; On             | Unchanged                                           | None          |

- **Expected:** reload each screen and see the "after" value. No method at all is on.
- **Stops halfway:** each setting stands alone. Carry on with the rest later. Do not start Part 3 until all are done.
- **If a setting is not in the Console** (likeliest for 1.5, whose screen the documentation does not name): stop and report. Appwrite's API has it (`mfa-factors` policy), but changing it needs a key with `project.write`, which would be a new, separate request. **Do not skip 1.5**: see [D10](security-review.md#open).

## Part 2 | Migration `0007-audit`

**Before:** 10 tables. **After:** 11, adding `audit_logs` (9 columns, 3 indexes, no permissions) and one ledger row. **Who:** team.

1. `CLI plan HOSTED` with `read`. Expected: creates only `audit_logs` and its ledger entry, no drift.
2. `CLI apply HOSTED --plan-hash <hash>` with `apply`.
3. `CLI verify HOSTED`, then `CLI plan HOSTED`. Expected: nothing to create, no drift.

- **Stops halfway:** run `plan` again (the hash changes), then `apply` with the new hash. It continues. A failed or stuck column or index: stop, delete nothing by hand.
- **Undo:** leaving the empty table is harmless. Removing it means you delete `audit_logs` and the `0007-audit` ledger row in the Console, separately approved. While it is missing, hosted data commands, including `restore-config`, refuse to run from this code.

## Part 3 | Users first, then the limit

Every sign-in method is still **off**, so the public cannot sign up. **Who:** you.

| Step | Setting                                                  | Before  | After                                                         |
| ---- | -------------------------------------------------------- | ------- | ------------------------------------------------------------- |
| 3.1  | **Auth** → **Users** → **Create user**: you              | 0 users | 1 user. Leave phone empty, email unverified. Copy the user ID |
| 3T   | Create user `temp-check@example.test` (only if approved) | 1 user  | 2 users. Copy the user ID                                     |
| 3.2  | **Auth** → **Policies** → **Users** → user limit         | None    | **Exactly the number of users:** 2, or 1 without 3T           |

- **Expected:** the Users list and the limit show the same number.
- **Undo:** delete the new user or users, then remove the limit.
- **Stops halfway:** with no sign-in method on, nothing is exposed. Finish before Part 4.
- **If the Console cannot create a user at the limit:** this order avoids it, because users are created first. Later (a new member, or the temporary user if you approve it afterwards): turn Email/Password **off**, raise the limit by one, create the user, set the limit to the new count, turn it on, probe again. Whether the Console is blocked by the limit is not documented.
- **Before customer accounts (Phase 06) the limit must be raised or removed.** That reopens public sign-up, so Phase 06 has to design for it.

## Part 4 | Turn email/password on without a window

### The sign-up probe

**You** run this in your own PowerShell window. It asks Appwrite, as a stranger would, to create an account. It uses no key.

```powershell
$base = "<API endpoint from Console, Overview>"
$project = "<project ID from Console, Overview>"
$s = Read-Host "Type a throwaway password of 16+ characters" -AsSecureString
$body = @{ userId = "unique()"; email = "signup-probe@example.test"
  password = [Net.NetworkCredential]::new("", $s).Password } | ConvertTo-Json
try {
  $r = Invoke-RestMethod -Method Post -Uri "$base/account" -ContentType "application/json" `
    -Headers @{ "X-Appwrite-Project" = $project } -Body $body
  "ACCEPTED - STOP. User ID: $($r.'$id')"
} catch { "Refused: $($_.ErrorDetails.Message)" }
```

A refusal counts only if its message is about the **sign-in method being disabled** or the **user limit**. A refusal for bad input, too many requests or no network proves nothing: stop.

| Step | Do                                              | Expected                                                     |
| ---- | ----------------------------------------------- | ------------------------------------------------------------ |
| 4.1  | Probe, with Email/Password still off            | Refused (method disabled or limit)                           |
| 4.2  | Check limit = number of users                   | Equal                                                        |
| 4.3  | **Auth** → **Settings** → **Email/Password on** | Before: off. After: on                                       |
| 4.4  | **At once**, probe again                        | Refused, **because of the user limit**. User count unchanged |

- **If 4.4 is not refused, or refused for any other reason:** turn Email/Password **off** immediately, delete the probe user if one was made, **stop** and report.
- **Undo:** Email/Password off.
- **Stops halfway** (on, but 4.4 not run): run 4.4 now, or turn it off.

## The local runner

`scripts/admin-hosted-local.ts` runs the built app on your computer against `arthaveda-dev`. It listens on `127.0.0.1` only. It has been tested against a stand-in, never against Appwrite.

1. **You, Console → API keys → Create API key:** scopes **exactly** `sessions.write`, `teams.read`, `rows.read`, `rows.write`. Set the shortest expiry offered. The tool refuses a key that can read users, Functions or storage, but **cannot detect every extra scope**, so choose only these four.
2. **You**, in your own PowerShell window in the project folder:

   ```powershell
   npm.cmd run build
   $env:ARTHAVEDA_INFRA_ENDPOINT = "<API endpoint>"
   $env:ARTHAVEDA_INFRA_PROJECT_ID = "<project ID>"
   node scripts/admin-hosted-local.ts --hosted --project $env:ARTHAVEDA_INFRA_PROJECT_ID
   ```

3. Paste the key at the hidden prompt. Open the address it prints, plus `/admin`, in a **private window of Chrome or Edge**.
4. It stops after 60 minutes or on Ctrl+C. Each new run signs everyone out. Sign out before stopping it.

Never paste the key into a chat, a file or the command line.

## Part 5 | Provision and set up

**5.1 Owner.** Start the runner first. Then the **team**: `CLI provision-owner HOSTED --plan-hash <hash> --user-id <your id>`.

- **Before:** user with no membership. **After:** confirmed member of `arthaveda-admins`, role `owner`; our member record; setup window open for 60 minutes. No email is sent.
- **Expected:** `status: provisioned`, `recorded: true`, `enrolmentOpen: true`.
- Then **you** sign in, set up the authenticator and store the recovery codes in two places ([guide](recovery.md#storing-and-replacing-recovery-codes)).

**5.2 Temporary account** (3T only), after the owner works. **Team:** `CLI provision-member HOSTED --plan-hash <fresh hash> --user-id <temp id> --role support`. Then run check **C16 before** setting up its authenticator in the app.

- **Stops halfway, or `recorded: false`:** run the same command again. `open-enrolment --user-id <id>` reopens a window that ran out.
- **`unexpected_member`:** stop. You remove that membership in the Console, then the command is run again.
- **If the command is refused because invites are off:** not expected (it uses the server key), not verified. Stop and report. Do not turn invites on.
- **Undo:** you turn Email/Password off, remove the membership and delete the user. Member and audit rows stay, so a **new** owner user then needs `replace-owner`, not `provision-owner`.

## Part 6 | Checks

Record each result, without codes, passwords or keys. "Item" is the Phase 04 roadmap line: **R1** first owner and no public admin sign-up, **R2** password and authenticator, recovery, expiry, revocation, **R3** roles, **R5** audit, **EX** exit check. No check needs a second owner. **T** = needs the temporary account.

| No. | T   | Steps                                                                                                                 | Expected                                                                             | Item   |
| --- | --- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------ |
| C1  |     | Probe 4.1                                                                                                             | Refused                                                                              | R1     |
| C2  |     | Probe 4.4                                                                                                             | Refused by the limit                                                                 | R1     |
| C3  |     | Signed out: open `/admin`, then `/api/admin/me`                                                                       | Sign-in screen with no "Simulated" label; 401                                        | EX     |
| C4  |     | First sign-in: set up the authenticator, enter the next code, save recovery codes                                     | Completes. Shows MFA works on Free and the key returns a session                     | R1, R2 |
| C5  |     | New private window: password only, then open `/admin/members` and `/api/admin/members`                                | Sent to the code step; the API refuses                                               | EX     |
| C6  |     | Enter an authenticator code; open Overview                                                                            | Allowed. Confirms Appwrite's factor names match                                      | R2     |
| C7  |     | Enter that same code in a second private window                                                                       | Refused                                                                              | R2     |
| C8  |     | Sign out, press Back, reload                                                                                          | Sign-in screen                                                                       | R2     |
| C9  |     | 6 wrong passwords for a made-up address                                                                               | "Too many attempts". Your signed-in browser still works                              | R2     |
| C10 |     | Website notice: draft, submit, publish, roll back; open Activity                                                      | All work and are listed                                                              | R5     |
| C11 |     | Sign in on two private windows; **Sign out other devices** in one                                                     | The other is signed out on its next click                                            | R2     |
| C12 |     | Leave one window idle 31 minutes, then click (start early; the runner stops at 60)                                    | Signed out                                                                           | EX     |
| C13 |     | **Team:** `CLI check-members HOSTED` (read)                                                                           | `ok: true`, one owner                                                                | R1     |
| C14 |     | Read Activity, the runner window and the browser's network and page files                                             | No password, code, key, cookie value in the body, or other admin's email             | R5, EX |
| C15 |     | Next day: Console usage page                                                                                          | No charge; a tiny share of the limits                                                | None   |
| C16 | T   | Add an authenticator to the temporary account **straight at Appwrite** (script below), then sign in at `/admin`       | "Setup is not open". Appwrite itself may accept the authenticator                    | R2, EX |
| C17 | T   | Set it up properly in a second browser profile; open Members, Settings and `/api/admin/members`                       | Support sees only Overview and My account; others denied                             | R3, EX |
| C18 | T   | Owner: **Members** → **Sign out everywhere** on it                                                                    | It is signed out. Record whether the app says the sign-in service did not confirm it | R2     |
| C19 | T   | Sign it in again; owner changes its role to `content`                                                                 | Its session ends; after sign-in it has the content screens                           | R3     |
| C20 | T   | On it: sign in with a recovery code, replace the authenticator, replace recovery codes, try an old one and a used one | Each works; old and used codes refused                                               | R2     |
| C21 | T   | Owner removes it while it is signed in; it tries to sign in again                                                     | Signed out; then the same answer as a wrong password                                 | R1, EX |

**If you refuse the temporary account:** C16 to C21 are not run. Then these are never proven on Appwrite: a restricted role being refused, role change and removal with the owner's own session, ending another person's session (the D7 answer), and the block on an authenticator added outside the app. **The exit check's "restricted role" would rest on local tests only.** Recovery (C20) could be tried on your own account instead, with the risk of needing [an owner replacement](recovery.md#lost-phone-and-recovery-codes).

**Any failure in C1 to C9, C12, C14, C16, C17 or C21:** turn Email/Password off, stop the runner, report.

### Script for C16

You run it, with the temporary account only, never yours. Set `$base` and `$project` as for the probe. **Never tried.**

```powershell
$h = @{ "X-Appwrite-Project" = $project }
$p = Read-Host "Temporary account password" -AsSecureString
$login = @{ email = "temp-check@example.test"
  password = [Net.NetworkCredential]::new("", $p).Password } | ConvertTo-Json
Invoke-RestMethod -Method Post "$base/account/sessions/email" -Headers $h `
  -ContentType "application/json" -Body $login -SessionVariable w | Out-Null
$a = Invoke-RestMethod -Method Post "$base/account/mfa/authenticators/totp" -Headers $h -WebSession $w
$a.secret   # add this to your authenticator app
$otp = @{ otp = (Read-Host "6-digit code") } | ConvertTo-Json
Invoke-RestMethod -Method Put "$base/account/mfa/authenticators/totp" -Headers $h `
  -ContentType "application/json" -Body $otp -WebSession $w | Out-Null
```

Now do the `/admin` sign-in. Then, in the same window, remove that authenticator so C17 can set it up properly, and delete the entry from your app:

```powershell
Invoke-RestMethod -Method Delete "$base/account/mfa/authenticators/totp" -Headers $h -WebSession $w
Invoke-RestMethod -Method Delete "$base/account/sessions/current" -Headers $h -WebSession $w
```

If the removal is refused: Email/Password off, delete and recreate the temporary user, probe again, provision it again.

## Part 7 | Close down

In this order. Run it also if you stop early.

| Step | Who  | Do                                                                                 | Before → after                          |
| ---- | ---- | ---------------------------------------------------------------------------------- | --------------------------------------- |
| 7.1  | You  | Sign out, stop the runner (Ctrl+C)                                                 | Running → stopped                       |
| 7.2  | You  | **Delete the temporary API key**                                                   | Exists → gone                           |
| 7.3  | You  | **Email/Password off**                                                             | On → off                                |
| 7.4  | You  | Lower the user limit to **1**                                                      | 2 → 1. Existing users stay (documented) |
| 7.5  | You  | Remove the temporary membership if C21 did not, then **delete the temporary user** | 2 users → 1                             |
| 7.6  | You  | Delete all sessions of the owner user                                              | Any → none                              |
| 7.7  | Team | `CLI check-members HOSTED`                                                         | `ok: true`                              |

Email code and phone sign-in **stay off**. The limit stays at 1. The owner user, membership, `audit_logs` and its rows stay.

- **Undo:** none needed. To use admin again: turn Email/Password on (limit = users), probe, start the runner with a new key.
- **Stops halfway:** 7.2 and 7.3 matter most. Do them first.

## Revocation, in both cases

Admin access ends in **our own check**: every request compares a session number on the member's record.

- **Appwrite accepts the call:** admin access ends and Appwrite's sessions are deleted. The screen reports success.
- **Appwrite refuses it, or does not answer:** admin access **still ends at once**. The screen says the sign-in service did not confirm ending its own sign-ins, and Activity holds both facts. What remains is an Appwrite session held by no browser, which ends within 8 hours. You can delete it in the Console.

Whether `sessions.write` is enough to end **another** user's sessions is not documented (one Appwrite page uses `users.write` for a project-wide sign-out). C18 finds out. **Whatever the answer, no permission is added.** `users.write` would let a leaked key change any password.

## Is a public site needed?

**No, not for Phase 04's checklist.** The runner checks the real password, authenticator, recovery codes, roles, revocation and audit writes on the real project. Phase 04 can close without a site, if you accept that the Sites behaviour below is checked when something is first published.

**Only a real site can prove:** the project builds and runs on Appwrite Sites; Appwrite supplies `x-appwrite-key` and the visitor's real address and replaces forged ones; attempt limits work per real address; cookies and headers on a real https address.

## Part S | Optional public test site (not recommended now)

- **Minimum exposure:** one site, no custom domain, scopes exactly `sessions.write`, `teams.read`, `rows.read`, `rows.write`; owner account only; made-up data.
- **Safeguards:** Parts 1 to 5 done and the probe passing. Variables: `ARTHAVEDA_MODE=synthetic`, `ARTHAVEDA_ADMIN_IDENTITY=appwrite`, `ARTHAVEDA_ADMIN_ORIGIN` = the site's https address, `ARTHAVEDA_ADMIN_SECRET` (secret, created by you: 32 random bytes in base64). No `ARTHAVEDA_ADMIN_SIM_` value, no API key.
- **Build:** upload `code.tar.gz` made from `git ls-files -co --exclude-standard`, after checking the only `.env` file listed is `.env.example`. Next.js, server rendering, root `./`, install `npm install`, build `npm run build --workspace @arthaveda/web`, output `./apps/web/.next`, runtime `node-24`.
- **Checks:** C3 to C6; 6 wrong passwords with a forged `X-Forwarded-For` and `x-appwrite-client-ip` each time (still limited); no key or secret in the browser.
- **Maximum time online: 2 hours**, in one sitting.
- **Shutdown:** delete the site, Email/Password off, delete all sessions, confirm the address no longer answers. To close it in a hurry, delete the site.

## Use against Free limits

| Item     | Expected                                  | Free limit (documented)           |
| -------- | ----------------------------------------- | --------------------------------- |
| Users    | 1, at most 2                              | 75,000 monthly active             |
| Tables   | One more, same one database               | No new bucket or Function         |
| Database | Guess: under 5,000 reads and 1,000 writes | About 500,000 and 250,000 a month |
| Sites    | None (Part S: one, deleted)               | 5 GB bandwidth                    |
| Money    | **Zero**                                  |                                   |

Free projects pause after a week without activity; resume it first if paused.

## Documented or assumed, but unproven

Written before the run. See the [results](verification.md#hosted-results) for what was proved.

- `sessions.write` returns the session secret, and may or may not end another user's sessions.
- The names Appwrite gives the factors (C6). A difference refuses sign-in; it never allows it.
- The user limit refuses public sign-up (C2). Its effect on Console-created users is not documented.
- MFA and teams work on Free. Only TOTP as a factor still leaves recovery codes working.
- Turning invites off does not block adding a member with a server key.
- An owner's session can change and remove memberships. The two-table transaction works.
- The `127.0.0.1` runner behaves as it did against the stand-in.

## The `dev` key (your choice)

Not a condition for any part. `dev` can do almost anything and never expires, and it is probably the key the team's commands use (a guess, not checked). You could replace it with one that expires and holds only `databases.*`, `tables.*`, `columns.*`, `indexes.*`, `rows.read`, `rows.write`, `buckets.*`, `teams.read`, `teams.write`, then enter it in Paperclip yourself and delete `dev`. The site and the runner must never use it.
