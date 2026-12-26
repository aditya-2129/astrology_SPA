# Phase 04 | Admin screen design

Build notes for step 5. Follows [implementation-plan.md](implementation-plan.md), called "the plan" below. If the two disagree, the plan wins: report it.

All text in quotation marks or in a "Text" column is final copy. `{braces}` are values. Never show a server message, a code name or a stack trace to a person.

**Draft pages.** Seven sample screens show the look. They are in the git-ignored folder `generated/phase-04-design/` (`*.html`, screenshots in `shots/`). They are not product code: do not copy their markup. Rebuild them with `node generated/phase-04-design/build.mjs`.

## 1. Rules for every screen

1. **The server decides.** Hiding a link or button is a convenience. Every screen must also handle a refusal.
2. **One comparison pattern.** "Live now" next to "After publishing" is how this admin explains itself. Overview, review, rollback and conflicts all use the same `Compare` block (section 3).
3. **No invented figures.** Show stored configuration, or say that nothing is there. No orders, customers, revenue, charts, trends or percentages.
4. **Everything external is simulated** and says so in words.
5. **Say what happened to the person's work** in every error on a form.
6. One main button per screen or dialog. A button keeps its verb through the flow: "Publish release 5", then "Release 5 published".
7. Sentence case. No all-capital labels.

### Words

| In code                                      | On screen                                                               |
| -------------------------------------------- | ----------------------------------------------------------------------- |
| release, activation                          | "Release {releaseNumber}". Never show an activation number as a release |
| revision                                     | "Version {version}"                                                     |
| rollback                                     | "Go back to release {n}"                                                |
| fresh authentication                         | "Enter a new code"                                                      |
| feature flag                                 | "Feature control"                                                       |
| audit log                                    | "Activity"                                                              |
| TOTP                                         | "6-digit code"                                                          |
| scope `global`, `product`, `product_version` | "Everywhere", "One product", "One product version"                      |

Dates: `24 Dec 2026, 14:05`, in the viewer's time zone, in a `<time datetime>` element.

## 2. Tokens

**Since Phase 13** these stand in one place with the values of the customer pages, `apps/web/src/app/globals.css`. The admin area looks as described here.

Add these to `globals.css` beside the existing three tokens, which stay as they are. Neutral text and background come from the project. The one new accent is a deep mulberry, chosen because it cannot be mistaken for a green, amber, red or blue status.

| Token                         | Value                | Use                                        | Contrast                |
| ----------------------------- | -------------------- | ------------------------------------------ | ----------------------- |
| `--background`                | existing             | Page                                       |                         |
| `--foreground`                | existing             | Text                                       | 19.8 on background      |
| `--muted-foreground`          | existing             | Secondary text                             | 7.8, and 7.1 on surface |
| `--surface`                   | `#F6F4F7`            | Setup key, recovery codes, loading blocks  |                         |
| `--border`                    | `#DAD5DC`            | Dividers only, never the edge of a control | Decorative              |
| `--input`                     | `#7A7480`            | Edges of fields, buttons and switches      | 4.5 on background       |
| `--primary`                   | `#5B2A4E`            | Main button, links, focus, current page    | 11.1 on background      |
| `--primary-foreground`        | `#FFFFFF`            | Text on primary                            | 11.1                    |
| `--primary-hover`             | `#451E3B`            | Hover and pressed                          | 14.0 with white         |
| `--primary-soft`              | `#F5ECF2`            | Current page, second half of `Compare`     | 9.6 with primary        |
| `--success`, `--success-soft` | `#17603A`, `#E8F4EC` | Published, live now                        | 6.7                     |
| `--warning`, `--warning-soft` | `#7A4300`, `#FFF3DC` | In review, warnings                        | 7.3                     |
| `--danger`, `--danger-soft`   | `#A3191B`, `#FDECEC` | Errors, destructive buttons                | 6.8, and 7.7 with white |
| `--info`, `--info-soft`       | `#1F4E79`, `#E9F1F9` | Simulated, information                     | 7.6                     |
| `--neutral`, `--neutral-soft` | `#3F3B45`, `#EEECF0` | Draft, retired, disabled                   | 9.3                     |

Light theme only in this phase.

**Type.** Noto Sans Variable (already installed, OFL licence) for everything, including keys and codes. No second font. Use `tabular-nums` for codes, versions and times.

| Style             | Phone | From 768 px | Weight |
| ----------------- | ----- | ----------- | ------ |
| Page title `h1`   | 24/30 | 28/36       | 600    |
| Section `h2`      | 18/26 | 18/26       | 600    |
| Body, fields      | 16/24 | 16/24       | 400    |
| Labels, buttons   | 16/24 | 16/24       | 600    |
| Small text, hints | 14/20 | 14/20       | 400    |
| Status label      | 14/20 | 14/20       | 600    |
| Setup key         | 20/32 | 20/32       | 600    |
| Recovery codes    | 18/30 | 20/30       | 600    |

Nothing is smaller than 14 px. Fields stay at 16 px so that iOS does not zoom. Noto Sans here covers Latin and Devanagari. Other native language names use the device's font: set `lang` on each.

**Spacing:** 4, 8, 12, 16, 24, 32, 40. Between sections 24. Inside a section 16. Label to field 4. **Corners:** controls and blocks 8, status labels 4, dialogs 12 (phone sheet: 16 on the top corners). **Shadows:** none.

**Icons:** `lucide-react`, 18 px, 14 px in status labels, stroke 2, always beside words and `aria-hidden`. `TriangleAlert` and `CircleCheck` are exported names in the installed version.

**Motion.** Dialog and phone menu open in 150 ms (fade, and 8 px upward for the phone sheet). Switch knob 120 ms. Nothing moves on page load. With `prefers-reduced-motion: reduce`, all of these are instant and the loading icon does not spin. Use `tw-animate-css` or plain CSS. `motion` is not needed.

## 3. Components

Everything below is built with plain elements and installed packages. No Radix or other new dependency.

| Component     | Design                                                                                                                                                                                                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`      | 44 px high at least, 18 px side padding. Main: primary fill. Secondary: white with `--input` edge. Destructive: danger fill. While running: `LoaderCircle` icon, the text changes ("Saving…"), `aria-disabled="true"`, second press ignored, focus stays on it               |
| `Field`       | Label above, hint below the field, error below the hint. 48 px high. Error state: 2 px danger edge, `CircleX` and text, `aria-invalid`, `aria-describedby`. Never use a placeholder as a label                                                                               |
| `CodeField`   | One field, not six. `inputmode="numeric"`, `autocomplete="one-time-code"`, paste allowed, spaces removed. Does not submit by itself                                                                                                                                          |
| `Switch`      | `<button role="switch" aria-checked>`, 48 by 28 px inside a 44 px target. The word "On" or "Off" is always beside it. It moves only after the server confirms                                                                                                                |
| `StatusLabel` | Icon, word and its own edge or fill, as below                                                                                                                                                                                                                                |
| `Notice`      | Icon, bold first line, one or two sentences, at most one action. Types: info, warning, error. Not dismissible while it is still true                                                                                                                                         |
| `Compare`     | Two parts in one 8 px frame. From 768 px side by side, below that stacked with the current value first. The second part has `--primary-soft` behind it and a primary heading. Long values wrap (`overflow-wrap: anywhere`). Each part has a heading, so colour is not needed |
| `List`        | Rows divided by `--border`, 16 px above and below. No boxes around rows                                                                                                                                                                                                      |
| `Dialog`      | Native `<dialog>` with `showModal()`. Phone: sheet at the bottom, full width, scrolls inside, buttons stacked full width. From 640 px: centred, 480 px wide, buttons in a row. Main button first, then "Cancel", in the page order as well as on screen                      |
| `Toast`       | Success only. Bottom of the content, stays 6 seconds, pauses on hover or focus. It repeats what the page already shows. Errors are never toasts                                                                                                                              |

### Status labels

| Status                             | Text                  | Icon           | Look                |
| ---------------------------------- | --------------------- | -------------- | ------------------- |
| `draft`                            | "Draft"               | `PencilLine`   | Dashed neutral edge |
| `in_review`                        | "In review"           | `Hourglass`    | Warning fill        |
| `published`, in the active release | "Published, live now" | `CircleCheck`  | Success fill        |
| `published`, not in it             | "Published, not live" | `CircleCheck`  | Neutral fill        |
| `retired`                          | "Retired"             | `Archive`      | Neutral fill        |
| off or `disabled`                  | "Disabled"            | `CircleOff`    | Solid neutral edge  |
| any provider                       | "Simulated"           | `FlaskConical` | Info fill           |
| cannot be edited                   | "Fixed"               | `Lock`         | Text and icon only  |

A disabled provider shows both "Simulated" and "Disabled".

## 4. Page frame and navigation

**Simulated strip.** At the top of every admin page, sign-in included, while the identity service is simulated: "Simulated sign-in. Made-up accounts only." Info colours, `FlaskConical`, cannot be closed.

**Phone and tablet (below 1024 px).** 56 px header: "ArthaVeda admin" on the left, a "Menu" button (icon and word) on the right. It opens a full-height dialog from the right, at most 320 px wide: person's name and role, then the links below, then "Sign out". Each row is 48 px. Side padding of pages is 16 px at 320 to 767 px and 32 px from 768 px. Buttons sit in the page, never in a bar fixed over the content.

**Desktop (1024 px and up).** Same header with the name, role and "Sign out" at the right. Links in a 232 px column on the left. Content is at most 1000 px wide including its 40 px side padding, aligned left. Text lines stay under 75 characters.

The current page has `aria-current="page"`, a soft fill, a heavier weight and a 3 px mark on its left edge.

| Link                            | owner | administrator | content                   | support | reviewer | analyst |
| ------------------------------- | ----- | ------------- | ------------------------- | ------- | -------- | ------- |
| Overview `/admin`               | yes   | yes           | yes                       | yes     | yes      | yes     |
| Settings `/admin/settings`      | edit  | edit          | edit three, read the rest |         |          |         |
| Releases `/admin/releases`      | yes   | yes           | read                      |         |          |         |
| Feature controls `/admin/flags` | yes   | yes           | read                      |         |          |         |
| Languages `/admin/languages`    | yes   | yes           | read                      |         |          |         |
| Providers `/admin/providers`    | yes   | yes           | read                      |         |          |         |
| Members `/admin/members`        | yes   |               |                           |         |          |         |
| Activity `/admin/activity`      | yes   |               |                           |         |          |         |
| My account `/admin/account`     | yes   | yes           | yes                       | yes     | yes      | yes     |

Someone with several roles sees everything any of them allows. The `content` role edits "Website notice", "Report chapters" and "Report rules" only. In read-only views, leave the controls out and show one line under the title: "You can look at this page. An owner or administrator can change it."

**Role names:** "Owner", "Administrator", "Content", "Support", "Reviewer", "Analyst".

## 5. Signing in

These pages have the header without a menu, and one column at most 440 px wide, centred, 32 px from the top. At 1280 px nothing is added beside it.

After success, go to the page the person first asked for. Accept only a path that starts with `/admin/` or equals `/admin`, checked on the server.

### 5.1 Sign in, `/admin/sign-in`

Title "Sign in". Fields "Email" (`type="email"`, `autocomplete="username"`) and "Password" (`autocomplete="current-password"`), a checkbox "Show password", and the button "Sign in" ("Signing in…"). No sign-up link, no "forgot password" link. Below, small: "Forgot your password or lost your phone? Ask the owner of this website."

A notice above the fields explains why the person is here:

| Situation                    | Type  | Text                                                                                                               |
| ---------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------ |
| Signed out                   | info  | "**You are signed out**" "Close this browser window if other people use this device."                              |
| Session expired              | info  | "**Sign in again**" "Your session has ended. This happens after 30 minutes without activity, or 8 hours in total." |
| Sent back from the code page | info  | "**Sign in again**" "The sign-in ran out of time, or there were too many wrong codes."                             |
| `signin_failed`              | error | "Email or password is not correct, or this account can't use the admin area."                                      |
| `throttled`                  | error | "**Too many attempts**" "Try again in {n} minutes."                                                                |
| `unavailable`                | error | "**Sign-in is not working right now**" "Nothing is wrong with your account. Try again in a few minutes."           |

- The reason in the address is one of the fixed words `signed-out`, `expired`, `restart`. Ignore anything else, and never print it.
- After an error, keep the email, clear the password, and put focus on the notice. The next Tab reaches "Email".
- Empty fields, checked before sending: "Enter your email." "Enter your password."
- `throttled`: round up to whole minutes, "1 minute" when under one. No live countdown. The text is the same whether or not the account exists.

### 5.2 Enter code, `/admin/verify`

Title "Enter your code". Text: "Open your authenticator app and enter the 6-digit code for ArthaVeda." Field "6-digit code". Button "Continue" ("Checking…"). Below, two text buttons, each 44 px high: "Use a recovery code instead" and "Cancel and sign out".

| Case               | Text                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Not 6 digits       | "Enter all 6 digits."                                                                                                     |
| `code_invalid`     | "That code is not correct. Wait for a new code in the app, then enter it. After 5 wrong codes you need to sign in again." |
| `duplicate_code`   | "That code has already been used. Wait for the next one, up to 30 seconds."                                               |
| `throttled`        | "Too many wrong codes. Try again in {n} minutes."                                                                         |
| `session_required` | Go to sign in with reason `restart`                                                                                       |

After an error, clear the field and put focus back in it.

### 5.3 Use a recovery code

Same page, the form is replaced and the title takes focus. Title "Use a recovery code". Text: "Enter one of the codes you saved when you set up your authenticator app. Each code works once." Field "Recovery code": `autocomplete="off"`, `autocapitalize="none"`, `spellcheck="false"`. Button "Continue". Text button "Use my authenticator app instead".

Empty: "Enter a recovery code." Wrong or used (`code_invalid`): "That recovery code is not correct or has already been used. Try another one."

After success, every page shows this notice until a code from the app is entered: "**You signed in with a recovery code**" "You can work as usual, but publishing, turning things on and changing members need a code from your authenticator app." Actions: "Enter a code" and the link "I lost my phone" to `/admin/account#authenticator`.

### 5.4 First enrolment, `/admin/enrol`

"Step {n} of 4" sits above the title because this is a real sequence. No admin link appears until step 3 is done.

**Step 1 of 4, "Set up your authenticator app".** "You need an authenticator app on your phone. It creates a new 6-digit code every 30 seconds." Button "Show my setup key". The key is created only when this is pressed.

Then, on the same page:

- "Setup key" as text in groups of four on `--surface`. It wraps between groups. Hint: "In the app, add an account and choose to type a key. Pick “time based” if it asks."
- "Copy key" ("Copied" for 3 seconds, announced). If copying fails: "Couldn't copy. Select the key and copy it yourself."
- "Open in authenticator app", the `otpauth:` link. Hint: "Use this only if the app is on this device."
- "Keep this key private. Anyone who has it can create your codes."
- **Step 2 of 4** begins at the field "6-digit code from the app", with the button "Continue". The heading "Enter the first code" and "Step 2 of 4" stand above the field.

**Step 3 of 4, "Now enter the next code".** "The app is connected. Wait until it shows a new code, then enter that one. The code you just used won't work again." Field "New 6-digit code". Button "Finish setup". `duplicate_code`: "That is the code you already used. Wait for the next one, up to 30 seconds."

| Case                             | Behaviour and text                                                                                                                                                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reload in step 1 or 2            | The key is gone. Show "Show my setup key" with: "Setup was interrupted. You will get a new key. Delete any older ArthaVeda entry from your app first."                                                                          |
| Reload in step 3                 | The app is already connected, so the person continues at `/admin/verify`                                                                                                                                                        |
| `enrolment_closed`               | Page "Setup is not open". "Your password is correct, but setting up an authenticator app is closed for this account. It stays open for 60 minutes at a time. Ask the owner of this website to open it again." Button "Sign out" |
| `unavailable`, `unknown_outcome` | "We couldn't finish this step. Try again. If the app shows two ArthaVeda entries, keep the newest one."                                                                                                                         |

Clear the key and link from the page state as soon as step 2 succeeds.

### 5.5 Recovery codes, shown once, `/admin/recovery-codes`

"Step 4 of 4" only during enrolment. Title "Save your recovery codes". "If you lose your phone, one of these codes lets you sign in. Each code works once." Warning: "**You will not see these codes again**" "Write them down, or save them in a password manager."

The codes are an ordered list in two columns, one column if a code would wrap. "Copy all codes". Checkbox "I have saved these codes somewhere safe". Button "Continue to overview". No download: a plain text file is easily left behind on a shared computer.

- Continue without the tick: "Tick the box once you have saved the codes." Focus goes to the checkbox.
- Leaving or reloading asks first (section 9).
- After a reload: "**These codes can't be shown again**" "If you did not save them, create new ones. The old ones stop working." Button "Create new codes".
- `unavailable`: "Your sign-in is set up, but the recovery codes could not be created. Try again now, or later on My account." Buttons "Try again" and "Continue to overview".
- `unknown_outcome`, or no answer: "Codes may have been created, but we could not show them. Create new ones. Any earlier codes stop working." **Use a new idempotency key here.** Repeating the old request could only confirm the result, not show the codes.

### 5.6 Entering a new code before an important action

There is no separate page. The confirmation dialog (section 8) contains the code field whenever `freshUntil` has passed, or when the server answers `fresh_auth_required`.

Field "6-digit code from your authenticator app". Hint "You need a new code for this. It then covers the next 10 minutes." Pressing the main button first sends `session/confirm`, then the action itself with the idempotency key that was made when the dialog opened. A wrong code changes nothing: "That code is not correct. Nothing has been changed. Enter a new code." The other code errors use the texts in 5.2.

For "Replace recovery codes" and "Replace authenticator app" only, add: "No phone? Sign out, then sign in with a recovery code and come straight back here." A recovery code cannot be entered in the dialog.

### 5.7 Access denied, not available, not found

| Page                | Where                               | Text                                                                                                                                              |
| ------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| No permission       | Inside the frame, with navigation   | "You don't have access to this page". "Your role is {role}. If you need this page, ask the owner of this website." Button "Go to overview"        |
| No known role       | Without navigation                  | "Your account has no role yet". "Ask the owner of this website to give you one." Button "Sign out"                                                |
| `admin_unavailable` | Without navigation, no sign-in form | "Admin is not available". "The admin area is not set up on this server. The public website is not affected."                                      |
| `unavailable`       | Without navigation                  | "We can't check your access right now". "To keep things safe, nothing is shown until we can. Your saved work is not affected." Button "Try again" |
| Not found           | Inside the frame                    | "This page doesn't exist". "It may have been removed, or the address is wrong." Button "Go to overview"                                           |

Never say which capability is missing or what the hidden page contains.

## 6. Dashboard screens

Phone and desktop differ only where stated. Every page starts with its `h1`.

### 6.1 Overview

Order: notices, "Settings on the website", "Feature controls", "Languages", "Providers", then for owners "Members". Each section links to its page. All sections are one column at every width. Leave out sections the role cannot read, without a gap or a message.

**Notices, most urgent first:**

| When                      | Text                                                                                          | Action                  |
| ------------------------- | --------------------------------------------------------------------------------------------- | ----------------------- |
| Unfinished change (owner) | "**{n} member changes have no recorded result**" "Check Members to see what really happened." | "Open members"          |
| Changed outside (owner)   | "**Members were changed outside this app**" "{n} differences need your attention."            | "Open members"          |
| Ordering recovery marker  | "**Taking orders is locked off**" "A technical check did not finish restoring it."            | "Open feature controls" |
| No recovery codes         | "**You have no recovery codes**" "If you lose your phone, you could be locked out."           | "Create recovery codes" |

**Settings on the website** is a `Compare`: "Live now" ("Release 4", "Published 24 Dec 2026, 14:05 by {name}") and "Waiting" ("2 changes in review", "1 draft is still being written", link "Review changes"). Nothing waiting: "No changes are waiting." Nothing published: "Nothing is published yet. New orders are refused until the first release is published."

**Feature controls:** the four names with "On" or "Off". **Languages:** "On: English. In review: Hindi. Disabled: 7." **Providers:** "1 simulated, 5 disabled. No real service is connected." **Members:** "{n} members, {n} without an authenticator app."

At the end, small: "Orders, customers and sales are not shown because this admin does not handle them yet."

Support, reviewer and analyst see the recovery notices that apply to them, and:

| Role     | Text                                                                                                                  |
| -------- | --------------------------------------------------------------------------------------------------------------------- |
| Support  | "**Your tools are not ready yet**" "Looking up orders and sending reports again will appear here in a later version." |
| Reviewer | "**Your tools are not ready yet**" "Reports to review will appear here in a later version."                           |
| Analyst  | "**Your tools are not ready yet**" "Figures will appear here in a later version."                                     |

### 6.2 Settings list

Text under the title: "Changes go through three steps: draft, review, publish. Nothing changes on the website until it is published."

Groups with an `h2`, one row per setting:

| Group     | Settings (key)                                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Website   | Website notice (`site.notice`), Languages offered (`language.policy`)                                                                |
| Orders    | Currencies (`commerce.currencies`), Highest price (`commerce.maxPriceMinor`), Family profiles per customer (`limits.familyProfiles`) |
| Reports   | Report chapters (`report.chapters`), Report rules (`report.rules`), Report maker (`report.renderer`)                                 |
| Delivery  | Delivery (`delivery.policy`), Repeat attempts (`retry.jobs`)                                                                         |
| Protected | Spending (`spend.policy`), Privacy (`privacy.policy`)                                                                                |

**Row.** Name (link), live value in one line, and a status label if a version is a draft or in review. Phone: stacked. Desktop: three columns, 240 px, flexible, 180 px. The live value is a readable summary ("INR only", "13 chapters", "30 days, website first"), cut after two lines. When no value has been published: "Built-in default: {summary}".

A value for one product appears as an extra row beneath, "One product: {name or short ID}".

### 6.3 Setting editor, `/admin/settings/[key]`

Top to bottom: link "Back to settings"; title; status label and "Version 3, last saved by {name}, 24 Dec 2026, 14:05"; "Live now" value; the form; buttons; "Versions".

**Where it applies:** a radio group, "Everywhere" selected. Offer products only if the server lists them. If there is one choice, show it as plain text. It cannot change after the draft exists.

**Public:** a checkbox only for `site.notice`, `commerce.currencies` and `language.policy`: "Visitors may see this value". Hint: "Without this, the value is used by the system only."

| Setting           | Controls and limits                                                                                                                                                                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Website notice    | Text area, "{n} of 500 characters". Hint: "Plain text only. No links, contact details or code."                                                                                                                                                                                      |
| Currencies        | Checkboxes INR and USD, then radio "Main currency" from the ticked ones                                                                                                                                                                                                              |
| Highest price     | Amount in rupees, 0 to 1,00,000, two decimals allowed. Convert to paise for the server. Hint: "A product that costs more cannot be published."                                                                                                                                       |
| Family profiles   | Whole number, 1 to 20                                                                                                                                                                                                                                                                |
| Languages offered | Checkbox per language that is on, then radio "Main language". Languages that are not on are listed as "Not on. Change this on Languages."                                                                                                                                            |
| Report chapters   | Ordered list, 1 to 40. Each row has "Move up", "Move down" and "Remove" buttons, 44 px each. "Add chapter" takes a short name: small letters, numbers, - and _. No drag-only control. Announce "{name} is now {n} of {total}"                                                        |
| Report rules      | Up to 50 rows, each a group "Rule {n}" with "Field", "Condition" and "Value". Conditions: equals, does not equal, is one of, exists, is more than, is less than. The value control follows the condition: text or number, list of up to 50, yes or no, number. Phone: fields stacked |
| Report maker      | One registered choice, so plain text: "Simulated report maker" with the "Simulated" label. No form                                                                                                                                                                                   |
| Delivery          | Radio "Deliver first by": "Website" or "WhatsApp". Checkbox "Offer email as an extra". "Keep reports for", 1 to 365 days. "Delivery attempts", 1 to 10. Below, with "Fixed": "Website download is always available", "Email is never required", "No paid fallback"                   |
| Repeat attempts   | "Attempts" 1 to 10. "First wait" and "Longest wait", 10 to 3,600 seconds each                                                                                                                                                                                                        |
| Spending          | "Fixed". "These protections are built in and can't be changed here." Rows: "Paid AI: off", "Paid messages: off", "Paid sign-in codes: off", "Automatic upgrades: off", "Spending limit: ₹0"                                                                                          |
| Privacy           | "Fixed", same sentence. Rows: "Birth details in AI requests: never", "Contact details in AI requests: never", "Personal data in logs: never", "Customer email required: no"                                                                                                          |

**Actions by state:**

| State                             | Shown                                                                                                                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No draft                          | Form filled with the live value, button "Save draft"                                                                                                                                                               |
| Draft, saved last by me           | "Save draft", then "Send for review". With unsaved edits, "Send for review" stays visible and answers: "Save your draft first."                                                                                    |
| Draft, saved last by someone else | Notice: "**{name} saved this draft last**" "If you save it, you become its author, and only you can send it for review." Only "Save draft"                                                                         |
| In review                         | Read-only. "This version is waiting to be published and can't be edited. To change it, start a new version." Button "Start a new version" (copies the value). People who can publish also see "Review and publish" |
| Read-only role                    | Values as text, no form                                                                                                                                                                                            |

Saved: "Draft saved". Sent: "Sent for review", and the page changes to the read-only view. Sending needs no confirmation, because nothing goes live.

**Versions:** newest first, "Version {n}", status label, name and date. "Retire" on drafts, in-review versions and "Published, not live" versions, for people who can publish. For the live version, small text replaces the button: "This version is live, so it can't be retired."

### 6.4 Releases: review and publish, `/admin/releases`

Two links under the title act as page tabs (`<nav aria-label="Releases">`, `aria-current`): "Waiting" and "History" (`?view=history`).

**Waiting.** "Choose what to publish, then check the result." One row per version in review: checkbox with the setting name, "Version 3, by {name}", and a `Compare` with "Live now" and "After publishing". Nothing is ticked at first. Two versions of the same setting: ticking one unticks the other and announces it.

Below, a closed `<details>` "Go back to a built-in default": live settings, each with a checkbox. "The published value is removed. The next broader value, or the built-in default, is used instead."

Button "Check {n} changes" ("Checking…"). With nothing ticked: "Choose at least one change." The content role sees the rows without checkboxes or button, and "An owner or administrator publishes these."

**Checked result.** Replaces the list, the title "Check release {n}" takes focus. `{n}` is `expectedActivation + 1`. It shows:

1. A `Compare` for every setting that changes.
2. "Feature controls, languages and providers in this release", with a `Compare` for each that differs from the live release. If none: "No differences."
3. The approval notice, if one applies (below).
4. Closed `<details>` "Technical details": checksum and expected activation.
5. Buttons "Publish release {n}" and "Change selection". The selection is kept.

| Approval case                                    | Text                                                                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Own work, another person can publish             | Warning, no publish button: "**Someone else has to publish this**" "You saved {setting}. Another owner or administrator needs to check it."            |
| Own work, administrator, nobody else can publish | Warning, no publish button: "**You can't publish your own change**" "Ask the owner to publish it, or to add another administrator."                    |
| Own work, owner, nobody else can publish         | Warning, publish allowed: "**You are approving your own work**" "Nobody else can publish right now. Activity will show that you approved it yourself." |

If only some ticked items are the person's own, name them and say: "Take it out of the selection to publish the rest."

**Stale approval** (`stale` on publish): the dialog closes and focus goes to this warning: "**This is no longer what you checked**" "Something was changed after you checked it. Nothing has been published. Check the result again." Button "Check again", which makes a new preview with the same selection and a new idempotency key.

`config_invalid` on check or publish: "**These settings don't fit together**" plus the reason for each field from section 7.3. "Nothing has been published."

After publishing: "Release 5 published" and the History view with that entry first. Focus on its heading.

### 6.5 Releases: history, going back, retiring

Newest first, 25 per page, "Show older". Phone: stacked. Desktop: event, person, date, action.

| Entry    | Text                                  |
| -------- | ------------------------------------- |
| publish  | "Release 4 published"                 |
| rollback | "Went back to release 3"              |
| retire   | "Retired version 2 of Website notice" |

The entry whose release is active now has "Published, live now", once, on the newest matching entry. Entries with a different release have the button "Go back to release {n}". Send the entry's **activation** number to the server. Retire entries have no button. Two entries of the same release: offer the button on the newest only.

**Going back** opens a check page like 6.4, title "Check release {n}": a `Compare` with "Live now" and "After going back" for each difference, and the notice: "**Switches still apply**" "Anything turned off since then stays off." Button "Go back to release {n}". The same approval, stale and invalid texts apply, with "Nothing has changed" instead of "Nothing has been published".

`invalid_transition` here: "**Release {n} can't be used again**" "It contains something that has been retired since. Choose another release, or publish a new one."

Success: "Went back to release 3".

### 6.6 Feature controls

Under the title: "Turning something off works straight away. Turning something on reaches customers with the next published release that has it on."

| Key                 | Name                | Description                                                                                     |
| ------------------- | ------------------- | ----------------------------------------------------------------------------------------------- |
| `ordering.enabled`  | "Taking orders"     | "Customers can place new orders."                                                               |
| `delivery.whatsapp` | "WhatsApp delivery" | "Reports can be sent on WhatsApp. Simulated for now."                                           |
| `delivery.email`    | "Email delivery"    | "Reports can be sent by email. Simulated for now."                                              |
| `ai.writing`        | "AI writing"        | See the [Phase 10 plan](../phase-10/implementation-plan.md#13-what-you-see-as-admin). Fixed off |

Row: name, description, switch with "On" or "Off". A second line appears when the switch and the active release disagree: "On here, but off in release {n}. Customers see it after the next publish." Values for one product or language are extra rows beneath: "Only for {name}". Rows are not created here.

**Recovery marker.** The switch is replaced by "Off" and `Lock`, with the warning: "**Locked until the technical check is finished**" "A technical check turned this off and did not finish restoring it. The person who runs the technical setup needs to run the command `restore-config`. It can't be turned on here."

### 6.7 Languages

Row: native name (with `lang`), English name, state, and "Fallback: English". States: "On" (`CircleCheck`, success fill), "In review", "Disabled". Button "Change". Phone: stacked. Desktop: four columns.

The dialog "Change {English name}" has a radio group "State": "Disabled", "In review: not shown to customers", "On". Then "If text is missing, use", a select of other languages plus "Nothing". Button "Save". Other fields (script, direction, font, order) appear as text under a closed "Technical details". If the new state is "On", the code field appears when needed.

- "On" adds: "Customers can choose {language} after two more steps: add it to Languages offered, then publish."
- Turning off a language that the live release offers: "Customers can't choose {language} from now on. Remove it from Languages offered before the next publish, or that publish will be refused."
- Fallback loop: "{A} and {B} would point at each other. Choose another language."

### 6.8 Providers

Info notice, always first: "**Every provider here is simulated**" "Nothing on this page contacts a real service or spends money."

| Key             | Name               | Kind                     |
| --------------- | ------------------ | ------------------------ |
| `astrologyapi`  | "AstrologyAPI"     | "Astrology calculations" |
| `gemini`        | "Gemini"           | "AI writing"             |
| `groq`          | "Groq"             | "AI writing"             |
| `meta-whatsapp` | "WhatsApp (Meta)"  | "Messages"               |
| `resend`        | "Resend"           | "Email"                  |
| `meta-capi`     | "Meta conversions" | "Analytics"              |

Row: name with "Simulated" and, if off, "Disabled"; kind; "Key name `{secretRef}`. The value is never shown here."; switch "Simulation on" or "Simulation off"; button "Edit limits". Never use "Connected", "Active", "Healthy" or "Live", and never say whether a key is present.

"Edit limits" dialog: "Longest wait" 100 to 60,000 milliseconds, "Repeat attempts" 0 to 5, and "Model name" for AI only. As text: "Spending limit: ₹0", with "Fixed". Button "Save limits". Hint: "Customers get new limits with the next published release."

### 6.9 Members (owner)

Under the title: "New members are added by the person who runs the technical setup, not here."

Row: display name and "You" where it applies, role, "Authenticator app: set up" or "not set up", and buttons "Change role", "Sign out everywhere", "Remove". Phone: name, details, then the buttons stacked full width inside a closed `<details>` "Manage {name}". Desktop: buttons in the row. Two people with the same name: add the last 6 characters of the user ID.

- Own row: no buttons. "You can't change your own membership. Use My account to sign out other devices."
- Last owner with an authenticator app: "The only owner can't be changed or removed." No buttons.
- Not confirmed: "Not confirmed yet. This person can't sign in."

**Change role dialog.** Radio group with a sentence each: "Administrator: settings, publishing and switches", "Content: writes notices, chapters and rules", "Support: no tools yet", "Reviewer: no tools yet", "Analyst: no tools yet". "Owner" is not offered: there is one owner.

**Changed outside this app.** A warning above the row: "**Changed outside this app**" "Last recorded: {role}. Now: {role}." or "Last recorded: no access. Now: {role}." If this was expected, "Accept this change". If not: "If you did not expect this, remove the person or change the role."

**Unfinished change.** "**No recorded result**" "A change to this member started on {date}, but its result was not saved. The role shown here is the current one."

**Success but not recorded** (`recorded: false`): "**The change was made, but Activity could not record it**" "It is listed on Overview as unfinished."

### 6.10 Activity (owner)

Newest first, 50 per page, "Show older" adds rows, puts focus on the first new one and announces "50 more shown". Filters above: "Type" (All, Sign-in, Authenticator, Access, Members, Settings and controls), "Person". On the phone they are inside a closed "Filter" section. Applied filters are kept in the address with IDs only. "Clear filters" appears when one is set.

Row: sentence, person, time, and "Refused" or "Failed" with `CircleX` where it applies. Details open under the row and list only the allowed keys: "Setting", "Where", "Version", "Release", "Changed fields", "From role", "To role", "Reason", "Approved own work". Nothing else is shown.

| Code                                                        | Text                                                                                      |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `signin.password`                                           | "Password accepted", or "Sign-in failed" when refused                                     |
| `signin.mfa`                                                | "Signed in with a code", or "Wrong code"                                                  |
| `signin.recovery`                                           | "Signed in with a recovery code", or "Wrong recovery code"                                |
| `signin.throttled`                                          | "Sign-in blocked after too many attempts"                                                 |
| `session.confirmed`                                         | "Entered a new code"                                                                      |
| `session.signed_out`, `session.others_signed_out`           | "Signed out", "Signed out other devices"                                                  |
| `mfa.enrolment_opened`, `mfa.enrolled`                      | "Authenticator setup opened", "Authenticator app set up"                                  |
| `mfa.recovery_codes_created`, `mfa.recovery_codes_replaced` | "Recovery codes created", "Recovery codes replaced"                                       |
| `mfa.authenticator_removed`                                 | "Authenticator app removed"                                                               |
| `access.denied`                                             | "Tried to use something their role doesn't allow"                                         |
| `member.provisioned`, `member.role_changed`                 | "Member added", "Role changed from {role} to {role}"                                      |
| `member.removed`, `member.signed_out`                       | "Member removed", "Member signed out everywhere"                                          |
| `member.reconciled`                                         | "Outside change accepted"                                                                 |
| any `.requested`                                            | The same text with "Started: " before it                                                  |
| `config.draft_created`, `config.draft_updated`              | "Draft started: {setting}", "Draft saved: {setting}"                                      |
| `config.submitted`                                          | "Sent for review: {setting}"                                                              |
| `config.published`, `config.rolled_back`                    | "Release {n} published", "Went back to release {n}"                                       |
| `config.retired`                                            | "Version {n} retired: {setting}"                                                          |
| `flag.changed`, `language.changed`, `provider.changed`      | "Feature control changed: {name}", "Language changed: {name}", "Provider changed: {name}" |

Unknown codes show "Other activity". A failed sign-in has the person "Not known". Note at the end: "Activity can't be edited or deleted here."

### 6.11 My account

- **Your role**: name and role as text.
- **This session**: "Ends after 30 minutes without activity, and at {time} at the latest." Buttons "Sign out" and "Sign out other devices".
- **Authenticator app** (`#authenticator`): "Set up." Button "Replace authenticator app".
- **Recovery codes**: "Created. They can't be shown again." with "Replace recovery codes", or "You have no recovery codes." with "Create recovery codes".

"Sign out" needs no confirmation unless there is unsaved work. If the request gets no answer: "**We couldn't reach the server**" "You may still be signed in on this device. Try again before you leave it." After sign-out, the back button must not show admin data.

## 7. States

### 7.1 Loading, empty, slow

- Page loading: keep the frame and title, and show three `--surface` blocks the size of the first rows. After 1 second announce "Loading". No full-page spinner. After 10 seconds: "This is taking longer than usual."
- A section that fails on Overview shows its own message, and the other sections stay: "This part could not be loaded." Button "Try again". Never show a zero or "Off" for a value that could not be read.

| Empty list                             | Text                                                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Waiting                                | "**Nothing is waiting**" "To change something, open a setting, save a draft and send it for review." Link "Open settings" |
| History                                | "**Nothing has been published yet**" "New orders are refused until the first release is published."                       |
| Versions                               | "No versions yet. The website uses the built-in default."                                                                 |
| Feature controls, languages, providers | "**Nothing is set up here yet**" "The person who runs the technical setup needs to add the starting data."                |
| Members, only the owner                | The owner's row, then "You are the only member."                                                                          |
| Activity                               | "No activity yet." With filters: "Nothing matches these filters." Button "Clear filters"                                  |

### 7.2 Text for every server code

Where a screen above has its own text, use that. Otherwise:

| Code                       | Text                                                                                                                                    | Next step                             |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `invalid_request`          | "Something in this form can't be sent. Check the marked fields."                                                                        | Focus the first marked field          |
| `signin_failed`            | Section 5.1                                                                                                                             |                                       |
| `code_invalid`             | Sections 5.2, 5.3 and 5.6                                                                                                               |                                       |
| `session_required`         | Page: go to sign in with `expired`. Form with edits: section 7.5                                                                        |                                       |
| `mfa_required`             | No message. Go to `/admin/verify` or `/admin/enrol`                                                                                     |                                       |
| `enrolment_closed`         | Section 5.4                                                                                                                             |                                       |
| `forbidden`                | On an action: "**You can't do this with your role**" "Nothing has been changed. Your role may have changed since you opened this page." | "Reload page"                         |
| `service_refused`          | "**The sign-in service refused this**" "It was not refused because of your role. Reload the page to see the current state."             | "Reload page"                         |
| `fresh_auth_required`      | Show the code field in the dialog, section 5.6                                                                                          |                                       |
| `bad_origin`               | "**This request was blocked for safety**" "Nothing has been changed. Open the admin area from its normal address and try again."        |                                       |
| `locked_setting`           | "This setting is fixed and can't be changed."                                                                                           |                                       |
| `self_approval`            | "**Someone else has to publish this**" "You saved one of these changes, so you can't approve it."                                       | "Change selection"                    |
| `last_owner`               | "**There must always be an owner**" "Nothing has been changed. Another owner with an authenticator app is needed first."                |                                       |
| `not_found`                | "**This no longer exists**" "It may have been changed by someone else."                                                                 | Link back to the list                 |
| `stale`                    | Drafts and controls: section 7.4. Approvals: section 6.4                                                                                |                                       |
| `idempotency_mismatch`     | "**This form is out of date**" "Nothing new has been saved. Check your entries and save again."                                         | New idempotency key on the next press |
| `invalid_transition`       | "**This can't be done any more**" "Its status has changed since you opened this page."                                                  | "Reload page"                         |
| `change_in_progress`       | "**Another owner is changing members right now**" "Nothing has been changed. Try again in 2 minutes."                                   | "Try again"                           |
| `duplicate_code`           | "That code has already been used. Wait for the next one, up to 30 seconds."                                                             | Focus the code field                  |
| `config_invalid`           | Section 7.3                                                                                                                             | Focus the summary                     |
| `limit`                    | Publishing: "You can publish up to 40 changes at once. Choose fewer." Value: "This is too long to save. Make it shorter."               |                                       |
| `throttled`                | "Too many attempts. Try again in {n} minutes."                                                                                          |                                       |
| `admin_unavailable`        | Section 5.7                                                                                                                             |                                       |
| `unavailable`              | On an action: "**The server is not available**" "This has not been saved. What you entered is still here."                              | "Try again", same key                 |
| `unknown_outcome`, timeout | "**We don't know if this worked**" "The answer didn't arrive. Press Check result. It won't be done twice."                              | "Check result", same key              |
| Anything else              | "**Something went wrong**" "Reload the page to see the current state." Small: "Reference: {requestId}"                                  | "Reload page"                         |

"Check result" repeats the same request with the same key. Success then shows the normal result. While the result is unknown, keep the form locked, so that the content cannot change under the same key.

### 7.3 Validation

Check when the person leaves a field that has been filled in, and again on submit. Do not show errors while someone types for the first time. The server's `fields` are shown in the same way.

On submit with two or more errors, a summary above the form takes focus: "**{n} things need fixing**", with a link to each field. With one error, focus goes to that field.

| Problem                       | Text                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------ |
| Empty                         | "Enter {label in small letters}."                                                    |
| Number out of range           | "Enter a whole number from {min} to {max}."                                          |
| Price                         | "Enter an amount from ₹0 to ₹1,00,000."                                              |
| Too long                      | "Use {max} characters or fewer. You have {n}."                                       |
| Markup, link code or symbols  | "Use plain text only. Remove < > ` and code."                                        |
| Contact detail or key found   | "This looks like contact details or a secret key. Remove it."                        |
| Short name                    | "Start with a small letter. Use only small letters, numbers, - and _."               |
| Duplicate                     | "{value} is already in the list."                                                    |
| Nothing chosen                | "Choose at least one."                                                               |
| Main choice not ticked        | "The main {currency or language} must be one of the ticked ones."                    |
| Longest wait below first wait | "The longest wait must be at least as long as the first wait."                       |
| Release: language not on      | "{language} is offered but not on. Turn it on, or remove it from Languages offered." |
| Release: price                | "A product costs more than the highest price allowed."                               |
| Release: currency             | "A product uses a currency that is not ticked."                                      |
| Release: no shared language   | "A product has none of the offered languages."                                       |
| Any other release problem     | "{setting name} doesn't fit with the rest of this release."                          |

### 7.4 Someone changed this

`stale` on a draft: the form stays exactly as it is. A warning appears above it and takes focus: "**Someone else changed this**" "Your text has not been saved, and it is still here. Compare the two, then choose." Then a `Compare`: "Latest saved, by {name} at {time}" and "Yours, not saved". The field stays editable below.

- "Save mine" saves the field's content over the latest version, using its new revision number and a new idempotency key. It can become stale again, and the same view returns.
- "Use latest" asks first: "Discard your text?" "The latest saved version replaces it." Buttons "Discard my text" and "Keep my text".
- If the latest version is in review or retired, there is no "Save mine". Text: "**This version can't be edited any more**" "It was sent for review or retired. Your text is still here." Button "Start a new version with my text".

`stale` on a switch, language or provider: "**Someone else changed this**" "It is now {state}. Nothing was changed by you." The row shows the new state. In "Edit limits" and "Change {language}", keep the entries and show the current values beside them.

`stale` on a member: "**This member was changed by someone else**" "The role is now {role}. Nothing was changed by you." Button "Reload page".

### 7.5 Session ends while editing

**Before.** 2 minutes before the idle limit, ask `GET me` for the current times, because another tab may have been used. If the limit is still near, show a non-blocking notice at the top of the content and announce it politely: "**You will be signed out in 2 minutes**" "Press the button to continue working." Button "Stay signed in", which calls `session/touch`. 10 minutes before the 8-hour limit: "**Your session ends at {time}**" "Save your work. You will need to sign in again." This one cannot be extended.

**After.** With unsaved edits, the page stays. A dialog opens: "**Sign in to save your work**" "Your session has ended. What you entered is still on this page. Sign in in a new tab, then come back here." Buttons "Sign in in a new tab" and, after it was pressed, "I'm signed in, save now". Text button "Close" keeps the page readable, with the notice "Not saved. Sign in to save."

- "Save now" repeats the request with the **same** key. Still not signed in: "You are not signed in yet."
- If a different person signed in, do not send it: "**You are signed in as {name}**" "This text was written by {name}. Sign in with that account, or copy the text."
- Without unsaved edits, go to sign in with reason `expired`.
- If the account lost its role or membership meanwhile, show the `forbidden` text and keep the entries readable, so they can be copied.

### 7.6 Offline

When the browser reports no connection, or a request cannot be sent, a notice appears at the top: "**You are offline**" "What you entered is still here. It is not saved yet." When connected again it changes for 5 seconds to "You are online again. Save your work." Nothing is sent automatically.

Save and action buttons stay visible with `aria-disabled` and answer "Connect to the internet first." If the connection broke **after** sending, use the `unknown_outcome` text, not "not saved".

## 8. Confirmations

Title and buttons name the action. Focus starts on the code field if there is one, otherwise on the title, never on a destructive button. If the server refuses, the message appears inside the dialog above the buttons.

"Code" means that the new-code rule in 5.6 applies.

| Action                       | Title and text                                                                                                                                                                                                                                     | Buttons                                           | Code |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ---- |
| Publish                      | "**Publish {n} changes?**" "Release {new} replaces release {old} on the website straight away. You can go back to release {old} later." "Changes: {names}." First release: "This is the first release. The website starts using it straight away." | "Publish release {new}", "Cancel"                 | yes  |
| Publish own work             | Adds: "You are approving your own work. Activity will show this."                                                                                                                                                                                  | "Approve and publish release {new}", "Cancel"     | yes  |
| Go back                      | "**Go back to release {n}?**" "Release {n} replaces release {old} on the website straight away. Release {old} stays in the history. Anything turned off since then stays off."                                                                     | "Go back to release {n}", "Cancel"                | yes  |
| Retire                       | "**Retire version {n} of {setting}?**" "It can never be published again. Older releases that contain it can't be used again either. This can't be undone. The website does not change."                                                            | "Retire version {n}" (destructive), "Cancel"      | yes  |
| Turn on                      | "**Turn on {name}?**" "Customers see it after the next published release that has it on." If the active release already has it on: "Customers see it straight away."                                                                               | "Turn on", "Cancel"                               | yes  |
| Turn off                     | "**Turn off {name}?**" "This works straight away. Turning it on again needs a new code." For orders: "Customers can't place new orders from now on. Existing orders are not changed."                                                              | "Turn off" (destructive), "Cancel"                | no   |
| Change role                  | "**Change {name} from {old} to {new}?**" "This works straight away. {name} may lose or gain access while working." To owner: "An owner can do everything, including removing you."                                                                 | "Change to {new}", "Cancel"                       | yes  |
| Remove member                | "**Remove {name}?**" "{name} loses all admin access straight away. Drafts and activity stay. To come back, they have to be added again by the person who runs the technical setup."                                                                | "Remove {name}" (destructive), "Cancel"           | yes  |
| Sign a member out everywhere | "**Sign {name} out everywhere?**" "All their devices are signed out straight away, and work they have not saved may be lost. They can sign in again."                                                                                              | "Sign out everywhere", "Cancel"                   | yes  |
| Accept outside change        | "**Accept this change?**" "{name} keeps the role {role}. Activity will show that you accepted it."                                                                                                                                                 | "Accept change", "Cancel"                         | yes  |
| Sign out my other devices    | "**Sign out your other devices?**" "You stay signed in here. Work you have not saved on other devices is lost."                                                                                                                                    | "Sign out other devices", "Cancel"                | no   |
| Replace recovery codes       | "**Replace your recovery codes?**" "Your current codes stop working straight away. Have a place ready to save the new ones."                                                                                                                       | "Create new codes", "Cancel"                      | yes  |
| Replace authenticator app    | "**Replace your authenticator app?**" "Your current app stops working straight away. You are signed out. Sign in again with your password to set up the new one. This has to be done within 60 minutes."                                           | "Remove and set up again" (destructive), "Cancel" | yes  |
| Sign out with unsaved work   | "**Sign out without saving?**" "{setting} has changes that are not saved. They will be lost."                                                                                                                                                      | "Sign out" (destructive), "Stay here"             | no   |

Success texts: "Release {n} published", "Went back to release {n}", "Version {n} retired", "{name} is on", "{name} is off", "Role changed to {role}", "{name} removed", "{name} signed out everywhere", "Outside change accepted", "Other devices signed out".

A second press while a request runs does nothing. Esc and "Cancel" are ignored while it runs, because closing would not stop it. The text then reads "Working. Please wait."

## 9. Protecting unsaved work

- Edits stay in the memory of the open page. They are not saved in `localStorage` or `sessionStorage`, because admin computers may be shared. Nothing is saved automatically.
- "Not saved" with `PencilLine` appears beside "Save draft" as soon as the content differs from the saved version, and goes away after saving or changing it back.
- A link inside the admin asks: "**Leave without saving?**" "Your changes to {setting} will be lost." Buttons "Leave" (destructive) and "Stay here".
- Closing, reloading or leaving the site uses the browser's own question (`beforeunload`), attached only while there is unsaved work or while recovery codes are on screen.
- No error, conflict, offline notice or expired session ever clears a form.
- Passwords, codes, setup keys and recovery codes are the exception. They are cleared after use and never kept.

## 10. Accessibility

Target: WCAG 2.2 AA.

**Order and focus**

- Page order: skip link "Skip to content", simulated strip, header, navigation, `main`. Tab order equals reading order. No positive `tabindex`.
- After moving to another page, focus goes to the `h1` (`tabindex="-1"`). The document title is "{page title} | ArthaVeda admin", with "Error: " in front after a failed submit.
- Dialogs: focus stays inside, Esc closes (except while running), focus returns to the button that opened it. If that button is gone, to the page title.
- After removing a member or a list row, focus goes to the next row's first control, otherwise to the list heading.
- Focus ring: 2 px `--primary`, 2 px away from the element, on `:focus-visible`. Never removed. It is never covered, because nothing is fixed over the page.

**Names and messages**

- Repeated buttons carry their object in the accessible name, starting with the visible words: "Change role, Dev Content".
- Switches are named after the feature. Groups use `fieldset` and `legend`.
- Errors after an action: `role="alert"`, and focus moves there if the person must act. Progress and success: `role="status"`. One live region of each kind lives in the frame and exists before it is filled.
- `Compare` parts are labelled by their headings. A screen reader hears "Live now", then the value.
- Read a setup key in groups of four and each recovery code as one item. Do not put them in a live region.

**Touch, zoom, colour, time**

- Every button, link in a list, checkbox row, radio row and switch is at least 44 by 44 px, 8 px apart. Links inside sentences are exempt.
- Works at 320 px width and at 200% text size without sideways scrolling. At 320 px, button pairs stack if their text would wrap.
- Status is always a word with an icon. Edges and fills only support it. In Windows high contrast mode, keep real borders on buttons, fields and switches.
- Paste and password managers work in every sign-in field. No puzzles, no memory tests.
- The idle warning can be extended with one press. The 8-hour limit is a security limit and is announced 10 minutes ahead.

## 11. What the screens need from the server

The plan's API table does not spell out these fields. Step 4 should include them. If one is missing, leave that text out. Never guess it.

| Route                             | Needed for the screens                                                                                                                    |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `me`                              | Own display name and user ID (section 7.5 compares them), identity mode for the simulated strip, whether the sign-in used a recovery code |
| `settings`                        | Per key: versions with ID, number, status, `rev`, whether live, author name and "is me", saved time. Names of products that can be chosen |
| `409 stale` on a draft            | The latest value, `rev`, status, author name and time, or a read that returns them                                                        |
| `releases/preview`                | `changes` with before and after values, including controls. `selfApproval` with the three cases in 6.4 and the affected settings          |
| `releases`                        | Entry kind, activation, release number, person's name, time, and for retire the setting and version                                       |
| `flags`, `languages`, `providers` | The value in the active release, and for flags whether the recovery marker applies                                                        |
| `members`                         | Which rows are me, the last owner, or not confirmed                                                                                       |
| `audit`                           | Person's display name, resolved on the server                                                                                             |

People without `members.read` see a name only as the author or publisher of configuration, never a member list. If the owner prefers, show "Another member" instead.

## 12. Notes for step 5 and QA

- Plan section 12 lists the files. The frame, `Compare`, `StatusLabel`, `Notice`, `Dialog` and the text for server codes are worth building first, because every screen uses them.
- Keep the texts of sections 7.2 and 7.3 in one file, so that a test can prove that every code has one.
- Check by hand at 320, 360, 430, 768 and 1280 px: long setup key, long chapter names, long display names, native names of all languages, two status labels in one row.
- Not designed, because it is outside this phase: customer sign-in, orders, reports, figures, live providers, adding a member, a QR code, a dark theme.
