# Phase 04 | Owner provisioning and admin members

How an admin account is created, recovered and checked. The commands are tested with the mock target and a stub of the Appwrite Teams API. On 24 December 2026 all of them except `replace-owner` were also run on `arthaveda-dev` ([results](verification.md#hosted-results)). **`replace-owner` has never been run on a hosted project.** Hosted use needs the owner's separate approval.

The commands never ask for, accept or print a password, email address or name. They take the user ID shown in the Appwrite Console, and they refuse any other argument without repeating it.

## Commands

`node infrastructure/appwrite/src/cli.ts <command> ...`

| Command            | Arguments                               | Does                                                               |
| ------------------ | --------------------------------------- | ------------------------------------------------------------------ |
| `provision-owner`  | `--user-id`                             | Adds the one owner and opens enrolment                             |
| `replace-owner`    | `--user-id` (new), `--previous-user-id` | After a total lockout: closes the old owner, then adds the new one |
| `provision-member` | `--user-id`, `--role`                   | Adds a non-owner member and opens enrolment                        |
| `open-enrolment`   | `--user-id`                             | Reopens enrolment for a known member without an authenticator      |
| `check-members`    | none                                    | Compares the live members with our own record. Read only           |

- **Local (mock):** add `--target mock --state dist/mock-infra-state.json`, after `npm.cmd run infra:apply:mock`.
- **Hosted:** `--target hosted --project <id>`, through the same gate as other commands. Writes also need `ARTHAVEDA_INFRA_ALLOW=apply` and `--plan-hash` from a `plan` run. The operator key needs `teams.read`, `teams.write`, `rows.read` and `rows.write`.
- **Apply migration `0007-audit` first.** Until it is applied, hosted data commands refuse to run, including `check-config` and `restore-config`, because they require a schema with nothing left to create.

Enrolment stays open for 60 minutes. Without an open enrolment, a password alone cannot add an authenticator in this app. One added by calling Appwrite directly is refused at the second step, because our record does not know it.

## First owner

1. In the Appwrite Console, create the user and type the email and password there.
2. Copy the user ID.
3. Run `provision-owner --user-id <id>`. It adds a confirmed membership with role `owner` (no email is sent) and opens enrolment.
4. Sign in within 60 minutes and set up the authenticator.

Running it again for the same person changes nothing and reports `already_provisioned`. If an earlier run stopped half way, running it again finishes it. `recorded: false` means the member was added but our record of it could not be saved, so they cannot sign in yet: run the command again.

**There is only ever one owner.** A second is refused (`owner_exists`), whether the first is still in the team or only in our record. There is no switch to allow one. Only one member change runs at a time, here and in the app: `change_in_progress` means wait 2 minutes.

## Recovery

| Lost                           | Way back                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Phone, codes available         | Sign in with a recovery code, then replace the authenticator on the account page. This opens enrolment again |
| Phone and codes, or everything | [Replace the owner](#replace-the-owner-after-a-total-lockout)                                                |
| Password                       | The owner sets a new one in the Console. MFA still applies                                                   |

Console access is the final authority, and with one owner it is the only way back after a total lockout. The Console account needs its own MFA and its own recovery codes, stored apart from the admin ones.

### Replace the owner after a total lockout

There are never two owners, not even for a moment. The old account is closed before the new one is added.

Follow [Lost phone and recovery codes](recovery.md#lost-phone-and-recovery-codes). It turns Email/Password off first, and deletes the old user before creating the new one, so the user limit is never raised while the public could sign up. The operator's steps are:

1. `replace-owner --user-id <new> --previous-user-id <old>`. It refuses while the old membership still exists.
2. After the owner has signed in: `check-members`. Expect `ok: true` and one owner.

If `replace-owner` stops half way, run the same command again. Activity shows `member.removed` with the reason `owner_replaced`, then `member.provisioned`. A replaced account cannot be used again.

## Changes made outside the app

Someone with the Appwrite `owner` role or Console access can change members without the audit log. This cannot be prevented. Such a change gives no access here: a role counts only when the team and our own record both have it. Never give the Appwrite `owner` role to an administrator.

`check-members` prints counts, codes and user IDs only. It exits with an error for:

| Code                   | Meaning                                                                         |
| ---------------------- | ------------------------------------------------------------------------------- |
| `no_confirmed_owner`   | There is no confirmed owner                                                     |
| `too_many_owners`      | More than one owner                                                             |
| `unknown_role`         | A member has no role, or a role we do not use                                   |
| `unconfirmed_member`   | A membership is not confirmed                                                   |
| `unexpected_member`    | A member not in our record                                                      |
| `unexpected_role`      | Roles differ from our record                                                    |
| `member_missing`       | A recorded member is no longer in the team                                      |
| `member_state_invalid` | Our record is damaged or disagrees with the audit log. The person has no access |

It warns with `member_without_mfa`. These commands never adopt a member who was added outside them. The **Members** screen lets the owner acknowledge a difference, but never a second owner. Otherwise remove the member in the Console and provision them again.

## Audit log and retention

- Table `audit_logs` has no permissions. The app can only add and read rows. A key with `rows.write` could still change them: this is a platform limit.
- Details hold safe codes, numbers and changed field names only. Anything else is refused.
- **Retention: 24 months, decided.** The rule is: delete every row older than 24 months. None has to be kept: who has access is held in our own record of each member (one row per person in `settings`), not in the log. The clean-up job is not built, so nothing is deleted now.
