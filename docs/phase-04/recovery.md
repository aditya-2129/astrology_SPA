# Phase 04 | Admin recovery guide

For the owner. There is **one** admin account: yours. Screen names match the app. Recovery codes and replacing the authenticator were [checked on `arthaveda-dev`](verification.md#hosted-results) with a temporary account, on 24 December 2026. **The total-lockout steps, `replace-owner` and the compromised-account steps have not been tried there**, and Console names may differ.

## Your two lines of defence

1. **Admin recovery codes**, for a lost or broken phone.
2. **Your Appwrite Console account**, for everything else. It can block users, set passwords, create a new admin user and override this app. With one owner it is **the only way back in** after a total lockout.

## Set this up before you need it

- Turn MFA on for your **Appwrite Console** account and save that account's own recovery codes.
- Use a password manager. Every password long, random and used nowhere else.
- Keep the email and phone on your admin user **unverified**, and keep email and phone codes off as second factors ([why](security-review.md#open), D10).

## Storing and replacing recovery codes

- **Keep two copies in two separate places**, for example your password manager and a sheet of paper in a locked place. Never only on the phone that holds the authenticator. Never in email, chat or this project folder.
- Keep the Console account's codes apart from the admin codes, and label both.
- Each code works **once**. They are shown **once**.
- **Replace them:** **My account** → **Replace recovery codes** → **Create new codes**. You are asked for a fresh authenticator code first. Then destroy both old copies. The old codes stop working at once, checked on hosted Appwrite (C20).
- Replace them after using one, after losing a device, or if anyone may have seen them.

## Lost or replaced phone, and you have a recovery code

Do step 3 within 10 minutes of step 2.

1. Sign in with email and password.
2. Choose **Use a recovery code instead** and enter one.
3. **My account** → **Replace authenticator app** → **Remove and set up again**. You are signed out everywhere.
4. Sign in again with email and password, set up the new phone, then enter the next code. You have 60 minutes for this step.
5. New recovery codes appear after the set-up. Store both copies again. If they could not be created, the overview says **Replace your recovery codes**: do that, because until then the old codes may still work.

If the 10 minutes pass before step 3, sign out, sign in with another recovery code and continue. If the phone was stolen, also change your password.

This was checked on hosted Appwrite (C20). Between steps 3 and 4 your password alone opens the setup screen, so do step 4 straight away. It opens nothing else. If step 3 fails, nothing is lost: reload, look at **My account**, and try again. If it keeps failing, use [the next section](#lost-phone-and-recovery-codes).

## Lost phone and recovery codes

Your old admin user cannot be rescued. You make a new one. Ask the team first: two of these steps are team commands that need your approval.

1. **You, Console:** **Auth** → **Settings** → turn **Email/Password off**. Nobody can sign up or sign in while you work.
2. **You, Console:** **Auth** → **Teams** → **arthaveda-admins** → remove your old membership.
3. **You, Console:** **Auth** → **Users** → copy the old **user ID**, then delete that user. This cannot be undone. It frees the one place under the user limit, so the limit stays as it is.
4. **You, Console:** **Create user** with a new password. Leave phone empty and the email unverified. Copy the new user ID.
5. **Team:** `replace-owner --user-id <new> --previous-user-id <old>` ([how](owner-provisioning.md#commands)). It opens a 60-minute setup window.
6. **You, Console:** check the user count equals the user limit, turn **Email/Password on**, and at once [check that sign-up is refused](hosted-verification-plan.md#the-sign-up-probe).
7. **You:** sign in, set up the authenticator and store new recovery codes. Without a public site this is done through the [local runner](hosted-verification-plan.md#the-local-runner), with a new temporary key.
8. **Team:** `check-members`. Expect `ok: true` and one owner.

## Forgotten password

Console → **Auth** → **Users** → your user → set a new password (12 characters or more). All your sessions end (the policy for this is on). Your authenticator still applies. The app has no "forgot password" link on purpose.

## Compromised account

Someone may know your password, have your phone or codes, or you see changes you did not make.

1. **Console → Auth → Settings: Email/Password off.** This stops every new sign-in and sign-up.
2. **Auth → Users** → your user → **Block**, then delete all its sessions.
3. **API keys:** delete every temporary key. Look for keys you did not make.
4. **Teams → arthaveda-admins:** remove any member you do not know.
5. Replace the owner: [Lost phone and recovery codes](#lost-phone-and-recovery-codes), from step 2. Use a new password and a new authenticator. Never unblock and reuse the old user.
6. Look at **Activity** for what was done: publications, switches, member changes. Undo releases with rollback on **Releases**. Check switches, languages and providers one by one.
7. If a public site ever exists: set a new `ARTHAVEDA_ADMIN_SECRET` and redeploy.

Secure the Console account first if it might be affected too: new password, check its MFA, sign out its other sessions.

## If you lose the Appwrite Console account too

Be clear about this: **there is then no recovery route built into this product.**

- No second owner exists, and the app cannot create users or reset passwords.
- If you still have your admin sign-in and authenticator, the admin screens keep working, but nobody can change users, settings or keys in Appwrite.
- If you have lost both, you depend on Appwrite's own account recovery and support. What they can restore is not known to us.
- A server API key that is still stored somewhere (today the `dev` key, with 132 permissions) could technically change users. Do not treat that as a recovery plan.

So protect the Console account: MFA on, its recovery codes in two places, and an email address you will keep.

## Revoking sessions

| Whose                   | How                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------- |
| Yours, on other devices | **My account** → **Sign out other devices**                                                                   |
| Another member's        | **Members** → **Sign out everywhere**                                                                         |
| Everything in Appwrite  | Console → **Auth** → **Users** → the user → **Sessions** → delete all                                         |
| Everyone's in this app  | Change `ARTHAVEDA_ADMIN_SECRET`. The local runner does this every time it starts. It does not delete sessions |

The first two always end **admin access** at once, because the app's own check does it. The app then also asks Appwrite to end its sessions. If Appwrite refuses or does not answer, the screen says the sign-in service did not confirm it, and Activity records both facts. The leftover Appwrite session is held by no browser and ends within 8 hours. No permission is added to fix this.

Admin sessions end by themselves after 30 minutes without activity, and after 8 hours at most.

## Lockout messages

| Message             | What to do                                                                                                                                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Too many attempts" | Wait for the time shown, at most one hour. A browser you signed in with before has its own limit                                                                                                           |
| "Setup is not open" | The 60-minute setup window closed: ask for `open-enrolment`. If that answers `already_enrolled`, an authenticator was added that this app has no record of. Treat it as a [break-in](#compromised-account) |

## Activity log retention

- **Delete everything older than 24 months.** No row has to be kept: access does not depend on the log.
- **Today nothing is deleted.** The planned `retention_cleanup` job is not built. The app can only add and read these rows, so the job will need its own narrow permission to delete.

## What the activity log cannot show

It records what is done **through this app and its commands**. It does not record:

- anything done in the Appwrite Console: users, passwords, blocking, MFA, team members, rows, tables, settings, keys, deployments;
- anything done with a server key outside the app;
- calls made straight to Appwrite, including password guessing, or adding an authenticator there;
- deletion or editing of the log itself by someone with Console access or a key with `rows.write`.

`check-members` catches differences in **who is a member and with what role**. It does not catch a changed password, authenticator, table row or setting. Do not edit or delete rows in the `settings` table whose ID starts with `adm_`: they hold who has access.
