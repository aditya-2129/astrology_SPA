# Phase 05 | Implementation plan

Guest checkout and provisional profiles. Written 24 December 2026.

**Status: approved for local work on 24 December 2026.** The owner accepted every recommendation in [section 15](#15-owner-decisions). The owner later approved the merge, migration `0008` and the checks on `arthaveda-dev`. Not approved: deployment, spending or real data. Results are in [verification](verification.md).

**Scope: local work with made-up data only.** No deployment, spending, real customers or messages. The hosted checks of [section 13](#13-stages) were approved separately and are done. If a decision here changes during the work, update this file in the same step.

## 0. The design in brief

- A visitor fills in one form, reviews it and places an order. No account, code, password or email is needed.
- **Every order creates a new, separate customer record.** The typed number is never looked up. The checkout code is not able to search customers, so it cannot reveal, link or overwrite an earlier record.
- Access to the order is a random secret in a protected cookie, created **before** the order is sent. It becomes valid in the same database transaction as the order. A lost answer or a double tap therefore neither loses access nor creates a second order.
- The secret is never in a web address, page, log or API answer.
- Names, numbers, emails and birth details are encrypted by our code before they reach the database.
- An abandoned form leaves no personal data on our server.
- All server logic is in a new workspace, `packages/checkout`. Web routes and pages stay thin. No third-party package is added.

```text
browser ── /order/[slug], /my-order/[ref], /api/checkout/*, /api/orders/* ──> apps/web (thin)
                                                    │ imports only @arthaveda/checkout
                                                    v
                                           packages/checkout
                     input rules · cookies · limits · place order · view · cancel
                                    │                               │
                                    v                               v
                          packages/core                     packages/database
              phone, birth details, sealing, notices   repositories, scopedStore, RowStore
```

## 1. Roadmap checklist

| Roadmap item                                                                                  | How it is built                                                                                                           | Section | Main tests       |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------- |
| Orders without login, OTP, password or email. Explain record creation and data use beforehand | One form and a review step. The notice is shown in full before the order button                                           | 2, 4, 6 | A-01, A-02, G-01 |
| Normalise mobile numbers with country codes. Separate buyer and birth-profile subject         | One parser that stores `+919000000001` form. Buyer in `customers`, subject in `birth_profiles`                            | 5       | B-01 to B-04     |
| Unverified record and order-specific snapshot. Never reveal or overwrite a profile            | New `customers` and `birth_profiles` rows for every order. No read path by number                                         | 5, 7    | C-01 to C-05     |
| Record delivery permission, email choice, profile saving and notice version separately        | One `consents` row per purpose, including refusals                                                                        | 6       | D-01 to D-03     |
| Narrow, revocable guest access. No tokens in logs, analytics or referrers                     | Cookie secret, keyed hash in `access_tokens`, purpose `guest_order`                                                       | 8       | E-01 to E-07     |
| No duplicates on retries or double taps. Unverified orders stay isolated                      | Order ID comes from the cookie secret. Existing order-and-job transaction is extended                                     | 3, 7    | F-01 to F-06     |
| Retention and deletion for incomplete orders, provisional records, reports, cached results    | Rules in code, dates on the rows, a tested clean-up with a preview. Reports and cache: rule only, their tables come later | 11      | H-01 to H-05     |
| **Exit check:** orders for self and family, repeated with an existing number                  | Browser tests at both widths, plus a database-level test that the same steps run for a known and an unknown number        | 12      | X-01, X-02       |

## 2. Order flow

1. `/order/[slug]` finds the product by its slug and shows the form. Unknown or inactive product: not found. Ordering turned off: "Orders are paused".
2. The visitor enters details and presses **Review order**. The page calls `POST /api/checkout/start`. The server creates a random secret and a separate random reference, sends the secret in a sealed cookie, and answers with the reference. **Nothing is saved in the database.**
3. The review step shows the entered details, the choices, the privacy notice and the order button.
4. **Place order** calls `POST /api/checkout/submit`. The server, in this order:
   1. checks origin, size and cookie;
   2. validates and normalises every field;
   3. derives the order ID from the cookie secret and looks for that order. Found: answer as in section 3;
   4. counts the attempt (section 9);
   5. reads the published configuration with the existing `forNewOrder`;
   6. saves everything in **one transaction**: customer, birth profile, one row per choice, order, first job and access token. At most 9 new rows; the limit is 100.
5. The page replaces itself with `/my-order/[ref]`, so Back does not return to a filled form.

- The order is saved with status `queued` and a `synthetic_report` job, as today. `submitted` and `validated` stay unused, because validation finishes before anything is saved.
- `isSynthetic` stays true. The repository still refuses anything else.
- The page says that payments are not open and nothing is charged.
- The form collects one fixed set of birth details. Product-specific forms come with `form_definitions` (Phase 11) and Phase 15.

## 3. Duplicate submissions

The server derives the idempotency key from the cookie secret, so the browser cannot choose or reuse another key.

| Case                                                 | Result                                                                                                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Double tap, or two requests at the same moment       | One order. The unique row ID stops the second, which gets the same answer                                                                   |
| Answer lost, person tries again                      | Same order. The browser already holds the access secret, so nothing new is issued                                                           |
| Database result unknown                              | The existing retry reads the order back, at most 3 times. If still unknown: "We could not confirm your order. Try again", with the same key |
| Same checkout, changed details, order already saved  | `409 already_ordered` with a link to the saved order. The saved order does not change                                                       |
| Page reloaded after a lost answer, form filled again | `start` checks only the cookies this browser sent. An order from the last 24 hours is offered: "View it" or "Place another order"           |
| Two tabs                                             | Each checkout has its own cookie. No overwriting                                                                                            |
| Same number from another browser                     | Two independent orders. **Never reported**, because that would reveal the first one                                                         |

The comparison of "same details" uses a **keyed** digest. A plain SHA-256 of a phone number and birth date could be guessed by trying values, so it must not be stored.

## 4. Screens

`docs/phase-05/design.md` settles final text and layout in stage 1. These are plain working screens. Brand design is Phase 13.

| Screen                | Content                                                                                                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Order form            | Product and language. Who the report is for. Your name. The other person's name when it is not you. Mobile number with `+91`. Date, time precision, time and place of birth. Choices |
| Review                | Everything entered, with **Edit**. Privacy notice. One required agreement. **Place order**                                                                                           |
| My order              | Order number, product, language, date, status. **Remove access from this device**. **Cancel and delete my details** (decision 7). **No name, number or birth details**               |
| Order not available   | One screen for unknown, expired, revoked and someone else's reference                                                                                                                |
| Paused, busy, offline | Clear text, entered details kept                                                                                                                                                     |

| Topic      | 360 px (checked down to 320 px)                                              | 1280 px                                           |
| ---------- | ---------------------------------------------------------------------------- | ------------------------------------------------- |
| Layout     | One column, no sideways scrolling, full-width button after the content       | Form at most 640 px wide, order summary beside it |
| Birth date | Three fields: day, month, year. Quicker than a calendar for older dates      | Same                                              |
| Number     | Telephone keypad, fixed `+91` before the field, pasted `+91` or `0` accepted | Same                                              |
| Notice     | Fully readable in the page, not in a small scrolling box                     | Same                                              |
| Errors     | Summary at the top that takes focus, and text beside each field              | Same                                              |

- Details stay only in the open page's memory. Never in the address, `localStorage` or `sessionStorage`. A reload clears them.
- Works by keyboard alone, with visible focus and labels (WCAG 2.2 AA). Without JavaScript the page says that ordering needs it.
- Unknown birth time hides the time field and clears its value. The screen never suggests a time.

## 5. Details collected

### Mobile number

`packages/core/src/customers/phone.ts`, no new package.

- Turns Devanagari and full-width digits into 0–9. Removes spaces, hyphens, dots and brackets. Refuses letters and extensions.
- India: accepts `9000000001`, `09000000001`, `919000000001`, `+919000000001` and `00919000000001`. Exactly 10 national digits, the first 6 to 9. Stored as `+91` and 10 digits.
- Ten digits starting `91` are a national number, not a country code. Length decides.
- Other countries come from one table in code, holding only India at first (decision 6). Another country code gets a clear "Indian mobile numbers only for now".
- A valid shape does not prove that the number exists or belongs to the buyer. The screen shows it back for checking.

### Buyer and subject

| Buyer (`customers`)                                         | Subject (`birth_profiles`)                                    |
| ----------------------------------------------------------- | ------------------------------------------------------------- |
| Name, number, optional email, language                      | Name, relation, date, time and place of birth, time precision |
| Status `provisional`, no `authUserId`, no `phoneVerifiedAt` | `customerId` of this order's record, new group, revision 1    |

- For **self**, one name is typed and stored in both places. Later changes to one never touch the other.
- For **family**, both names are required. The subject gets no access and no message.
- Place is free text of 2 to 120 characters. Time zone and offset stay empty. Finding the place is Phase 07 and 08.
- `exact` and `approximate` need a time. `unknown` must have none.
- The birth date must be real, not in the future and not before 1900. The subject must be 18 or older today in India (decision 1).
- Names: 1 to 80 characters in any script, without control characters. Always shown as text, never as markup.
- Unknown or extra fields are refused.

## 6. Notice and choices

| Choice                                         | `purpose`           | Required | Preset  | Effect now                                                        |
| ---------------------------------------------- | ------------------- | -------- | ------- | ----------------------------------------------------------------- |
| Use my details for this order                  | `data_processing`   | Yes      | Not set | Without it there is no order                                      |
| Deliver by WhatsApp                            | `delivery_whatsapp` | No       | Not set | Recorded only. Sending is Phase 17                                |
| Also send by email                             | `delivery_email`    | No       | Not set | Email field appears. The address is stored only if this is chosen |
| Keep these birth details for my future account | `profile_saving`    | No       | Not set | Recorded as a wish, see below                                     |

- Each choice is its own row with `granted` or `denied`, the notice version, language, source `web` and time. A choice that was not offered gets no row. Email is offered only when `delivery.policy.emailOptional` is on.
- `analytics` and `marketing` are not asked, so no row exists and neither is allowed.
- **Saving a profile has no effect until ownership is verified** (Phase 06). `isSaved` stays false and the profile is deleted on the normal date. Otherwise birth details of an unverified number would be kept for ever with nobody able to delete them.
- A later change adds a row. Nothing is updated.

**Notice version.** The schema says it refers to `page_content`, which arrives in Phase 14. Until then the text is a versioned file, `packages/checkout/src/notice.ts`, with its checksum fixed by a test. A test fails if a released version changes. The browser returns the version it showed; an old one gets `409 notice_changed` and the new text is shown. Phase 14 moves the text without renaming versions.

### Draft notice

> **DRAFT: needs the owner's review, and legal review before real customers use it.** Text in [brackets] is missing information.
>
> **Before you order**
>
> **Who we are.** ArthaVeda, run by [legal name and address].
>
> **What we collect.** Your name and mobile number. Your email, only if you ask for an email copy. The name, date, time and place of birth of the person the report is about, and how they are related to you.
>
> **Why.** To prepare this report, deliver it and help you with this order. We do not use these details for advertising and we do not sell them.
>
> **A customer record is created.** When you order, we create a record for this order. It is not an account and needs no password. Typing a mobile number never shows earlier orders, to you or to anyone else.
>
> **If the report is about someone else.** They must be 18 or older. Order only if they agreed that you may share their details.
>
> **Who else handles the details.** Our hosting provider stores them, encrypted, in [Singapore: confirm before launch]. [List the calculation and messaging services before they are switched on.]
>
> **How long we keep them.** Contact and birth details and the report are deleted [180] days after the order is finished. An order record without your name, number or birth details is kept for [12] months. A record of your choices is kept for [3 years].
>
> **Your choices.** WhatsApp, email and saving the birth details are optional. You can cancel from your order page before work starts, and your details are then deleted. For anything else, including seeing or correcting your details or withdrawing your agreement, contact [support contact]. You may also complain to the Data Protection Board of India [confirm wording and link].
>
> ☐ I have read this. Use these details to prepare and deliver this order. If the report is about someone else, they are 18 or older and agreed to this.

### Legal points that affect the plan

This is not legal advice. The sources are commentary found by search on 24 December 2026, not the Gazette text.

- India's data protection rules were notified in November 2025. Most duties are reported to start around **13 May 2027**, though sources differ on the exact day ([Taxmann](https://www.taxmann.com/post/blog/analysis-indias-dpdp-act-and-rules/), [India Briefing](https://www.india-briefing.com/news/dpdp-removal-of-difficulties-order-2026-consent-data-audit-47274.html/)). The plan follows them now.
- The notice must list each kind of data and its purpose, and say how to withdraw, use one's rights and complain. Withdrawing must be about as easy as agreeing ([PIB](https://pib.gov.in/PressReleasePage.aspx?PRID=2190655), [DSCI](https://www.dsci.in/files/content/knowledge-centre/2025/Insight-Brief-on-DPDP-Rules.pdf)).
- Data about people under 18 needs verifiable consent from a parent. Hence decision 1.
- **Rule 8(3) is reported to require keeping personal data and processing logs for at least one year for certain government purposes. Commentators disagree on how far it reaches** ([Mondaq](https://www.mondaq.com/data-retention-and-deletion-under-the-dpdp-act-how-long-can-businesses-retain-personal-data-in-india/1844062), [SFLC.in](https://sflc.in/sflc-ins-initial-comments-on-the-digital-personal-data-protection-rules-2025/)). It could conflict with deletion after 180 days and with immediate deletion on cancelling. A lawyer must answer this before real customers.

## 7. Isolation

**Rule: a typed number is written and never searched.**

| Layer      | Control                                                                                                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database   | New store identity `guest_checkout`. It may only **create** rows in `customers`, `birth_profiles`, `consents`, `orders` and `jobs`, with no read at all on the first three. `orders` can be read by ID only, never listed |
| Tokens     | `access_tokens` can be listed only with an exact `tokenHash` filter                                                                                                                                                       |
| Settings   | Admin member rows (`adm_`) are never returned to this identity                                                                                                                                                            |
| Repository | No method finds a customer by number, name or email. `phoneLookup` is written for Phase 06 and later support use                                                                                                          |
| Answer     | Same status, fields, cookies and steps for a new and a known number. No "welcome back", prefilled name or number-specific limit                                                                                           |
| Timing     | A known number causes no extra work, so there is no time difference to hide. The test compares the exact sequence of database operations, which is more reliable than measuring milliseconds                              |
| Later use  | `phoneLookup` equality is never proof. Only Phase 06 may claim records, after verification                                                                                                                                |

**Change to the earlier design:** the schema allows `phoneLookup` to drive abuse limits. Checkout will not do that. "Too many orders for this number" would reveal that the number was used. A per-number limit belongs with sending messages (Phase 17).

## 8. Guest access

| Property   | Value                                                                                                                               |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Secret     | 256 random bits. Separate values for the token and the order key are derived from it, so one stored digest never helps with another |
| Cookie     | `__Host-av_order_<ref>`, `HttpOnly; Secure; SameSite=Lax; Path=/`, sealed with AES-256-GCM, cookie name authenticated               |
| Reference  | 128 random bits, unrelated to the order ID or number. In the address it opens nothing without the cookie                            |
| Database   | `access_tokens`, purpose `guest_order`, `HMAC-SHA-256` of the token, this order's ID only                                           |
| Lifetime   | 30 days (decision 5). A checkout must be submitted within 2 hours of `start`                                                        |
| Revocation | By the guest on the order page, by cancelling, at expiry, or by deleting the order's details. Works on the next request             |
| Allows     | Seeing this order's status, removing access, cancelling. Nothing else: no list, customer, profile, admin or other order             |

- `Lax`, not the admin area's `Strict`, because later links from WhatsApp must open the page. Changes stay protected by the origin check.
- Viewing checks the token but does not count a use. Counting would add database writes to every refresh and could lock out the buyer. Actions still use the existing counted `consume`. Permission rule I-09 is refined accordingly.
- A browser keeps at most 10 order cookies. `start` removes unused ones older than 2 hours, never one that has an order. At 10 real orders it refuses with a clear message.
- **Limit:** access exists only in the browser that ordered. Clearing cookies, or ordering inside Instagram's or Facebook's own browser, loses it. That matters little while there is no report to download. A private link or delivery reference must be settled before Phase 15 or 17.
- Order pages and endpoints send `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`, `X-Frame-Options: DENY` and the same content policy as admin. They load nothing from other sites. Phase 19 must keep analytics off these paths.

## 9. Abuse limits

Uses the existing counters in `usage_counters`. Counts are taken before anything is saved, and unreadable counters refuse the order.

| Limit                | Value                 | Reason                                                                                             |
| -------------------- | --------------------- | -------------------------------------------------------------------------------------------------- |
| One checkout         | 1 order               | By design                                                                                          |
| One internet address | 10 an hour, 30 a day  | Generous, because Indian mobile networks share one address between many people. IPv6 counts by /64 |
| Everyone together    | 60 an hour, 300 a day | Protects the Free plan. About 15 writes an order gives at most 135,000 of 250,000 a month          |
| Request size         | 16 KB                 | The form needs far less                                                                            |

- Addresses are stored only as keyed tags.
- A repeat of a saved order is answered before counting. `start` saves nothing.
- A hidden field that people do not see catches simple bots.
- Changes need the exact `Origin`, `Sec-Fetch-Site: same-origin` when present, JSON and our own header.
- **Accepted for now:** someone with many addresses can use up the shared limit and pause ordering for others. A human check such as a CAPTCHA adds an outside service, so it is an owner decision before public launch, not now.

## 10. Protection of stored data and secrets

### Encryption

- `customers`: name, number and email. `birth_profiles`: one sealed value for name, date and time, and one for the place.
- AES-256-GCM, a new random nonce each time. The table, row ID and column are authenticated, so a value cannot be moved to another row.
- Format `s1.<key version>.<data>`. Reading needs the matching key; writing uses the newest. Failure to open is an error, never an empty value.
- `phoneLookup` is a keyed digest with its own key. `inputHash` is keyed too and includes the customer ID, so equal birth details in two orders do not look equal.
- **Still readable in the database:** relation, time precision, language, choices, status and dates.

### Secrets

Read from the process environment only. Never from `.env.local`, never in the browser, a database row or a log.

| Setting                        | Purpose                                                          | If lost or changed                                                                    |
| ------------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `ARTHAVEDA_DATA_KEY_V1`, `_V2` | Encrypts personal data. 32 random bytes                          | **Lost: the data can never be read again.** A new version is added beside the old one |
| `ARTHAVEDA_LOOKUP_KEY`         | Digests of numbers and birth details                             | Changed: Phase 06 cannot match older records until they are rebuilt                   |
| `ARTHAVEDA_GUEST_SECRET`       | Cookies, access tokens and limits, each with its own derived key | Changed: every guest loses access to the order page. Orders stay                      |
| `ARTHAVEDA_CHECKOUT_ORIGIN`    | Exact `https://` address that may send orders. Not secret        | Orders are refused                                                                    |
| `ARTHAVEDA_CHECKOUT`           | `off` (default), `simulated` or `appwrite`. Not secret           | Anything else means off                                                               |

- Locally, simulated mode derives made-up keys from the run's random seed. **No real key is needed for the local work.**
- Simulated mode has the same refusals as the simulated admin: no `APPWRITE_` or `ARTHAVEDA_INFRA_` value, data target `none`, local host only, state file under `dist/`. Its marker must not appear in browser files.
- Appwrite mode is built and tested with a stub only. Incomplete settings mean "Orders are paused"; the rest of the site keeps working.
- Before hosted use the owner creates the keys and keeps the data key in two safe places outside Appwrite. The report Function needs the data key from Phase 08.

### Logs

The logger already accepts only fixed fields. Two gaps in the second line of defence were confirmed on 24 December 2026 by running `redact`: **a bare 10-digit Indian mobile number is not masked**, and neither are field names such as `whatsapp` and `timeOfBirth`. Stage 2 fixes both, with tests that ordinary codes and dates are not masked by mistake.

## 11. Retention and deletion

| Data                                     | Recommended rule                                                    | Earlier proposal                  |
| ---------------------------------------- | ------------------------------------------------------------------- | --------------------------------- |
| Form that was never submitted            | Nothing is stored on the server. Cookie unusable after 2 hours      | none                              |
| Order that never finishes                | Closed as `cancelled` after 30 days, then the rules below           | none                              |
| Buyer's name, number, email              | Deleted **180 days** after the order closes                         | 90 days                           |
| Birth details, not saved                 | Same date                                                           | "follows its order", so 12 months |
| Report files, from Phase 11              | Same date. Files first, then the row is marked `expired`            | 180 days                          |
| Cached results, from Phase 07            | Same date, or earlier if the provider's terms or `expiresAt` say so | `expiresAt`                       |
| Order record without personal data       | 12 months after closing, then anonymised                            | 12 months                         |
| Choices (consents)                       | 3 years after the order closes, **subject to legal advice**         | none                              |
| Saved profile of a **verified** customer | Until the customer deletes it                                       | same                              |
| Access tokens, finished jobs, counters   | 30 days after expiry, 90 days, 24 months                            | same                              |

**Why one date of 180 days:** with the earlier values, the number would go after 90 days, the report after 180, and the birth details only after 12 months. The buyer could not be helped while the report still exists, and the most private data would stay longest.

- `customers` and `birth_profiles` get a `retainUntil` date when created: 210 days, which is the 30-day closing limit plus 180. No personal row can exist without an end date. It is the latest possible date: the clean-up decides by the day the order really closed.
- Deleting contact and birth details means emptying the encrypted fields and digests, setting `customers.status` to `anonymised` and revoking access. The empty rows keep the order's references valid.
- Clean-up works in small batches, can be repeated safely, skips open orders and writes one audit row with counts only, plus one `customer.erased` row per customer in the same transaction as the deletion, so a run that stops half way still leaves a record. Work in progress is left for the next run. An order stuck on an unsettled operation stays open, but its details go at the latest date. The local command shows a preview unless told to act.
- **Not in this phase:** running it on a schedule, or removing whole rows. The row store has no delete operation. Both are needed before real customers, and are planned with the delivery engine.
- The numbers are constants in code, like the 24-month audit rule. **A new settings key would make every already published release unreadable**, because releases must hold exactly the registered keys ([Phase 03 design](../phase-03/design.md#release-integrity)). Moving them to settings needs a new release format first.
- The seed has `delivery.policy.retentionDays` at 30. It must be brought in line with the approved report period before Phase 11 uses it.

**Cancel and delete my details** (decision 7) works while the job is still `queued`. One transaction cancels order and job, records `withdrawn`, empties the personal fields, revokes access and writes an audit row. If work has started, the page says so and gives the support contact.

## 12. Data, files and endpoints

### Migration `0008-customers`

Adds the three tables. `0001` to `0007` stay unchanged, and the local total becomes 14 tables. The definitions exist in code but were never created anywhere, so refining them is safe.

| Table            | Change to the existing definition                                                                                        | Reason                                           |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| `customers`      | None                                                                                                                     | `anonymised` and empty sealed fields already fit |
| `birth_profiles` | `subjectSealed` and `inputHash` become optional. New optional `erasedAt`. The repository still requires both on creation | Otherwise birth details could not be emptied     |
| `consents`       | None. The meaning of `noticeVersion` changes as in section 6                                                             | `page_content` does not exist yet                |
| `orders`         | None. `customerId` and `birthProfileId` already exist and are now filled                                                 |                                                  |

`birth_profiles` rows stay unchangeable, except for emptying.

### Endpoints

Same answer format as admin: `{ ok: true, data }` or `{ ok: false, code, requestId, fields? }`. `fields` holds field names and codes, never the typed value.

| Method and path                 | Body → data                                                                                                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST `/api/checkout/start`      | `{product}` → `{ref, submitBy, recent}`. `recent` is an order of this browser from the last 24 hours, or null                                                                   |
| POST `/api/checkout/submit`     | `{ref, language, noticeVersion, buyer: {name, phone, email?}, subject: {relation, name?, birthDate, timePrecision, birthTime?, place}, choices}` → `{ref, orderNumber, status}` |
| GET `/api/orders/[ref]`         | → `{orderNumber, product, language, placedAt, status, canCancel}`                                                                                                               |
| POST `/api/orders/[ref]/forget` | `{}` → `{}`. Revokes access and clears the cookie                                                                                                                               |
| POST `/api/orders/[ref]/cancel` | `{confirm: true}` → `{}`                                                                                                                                                        |

| Status | Codes                                                                                       |
| ------ | ------------------------------------------------------------------------------------------- |
| 400    | `invalid_request`, `invalid_details`                                                        |
| 403    | `bad_origin`                                                                                |
| 404    | `order_unavailable` (same for missing, expired, revoked and foreign), `product_unavailable` |
| 409    | `checkout_expired`, `already_ordered`, `notice_changed`, `too_late`, `too_many_orders_here` |
| 429    | `busy`, with `Retry-After`                                                                  |
| 503    | `ordering_paused`, `unavailable`, `unknown_outcome`                                         |

### Reuse

| Existing code                                                                                                        | Use                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `seal`, `open`, `readCookie`, `serializeCookie`, `assertSameOrigin`, `readJsonBody`, `networkOf` in `packages/admin` | Move to `packages/core`, with the key label, header name and size limit as parameters. Admin calls them with its present values, so old cookies still open |
| `reserve` in `throttle.ts`                                                                                           | The counting part moves to `packages/database/src/repositories/attempts.ts`. Admin keeps its lockout audit rows                                            |
| `createWithJob`, `createConfiguredOrders`                                                                            | Accept extra rows for the same transaction, the two customer references and a keyed request digest. Existing orders and callers keep their behaviour       |
| `createTokensRepository`                                                                                             | Adds a row builder for the shared transaction and a check without counting                                                                                 |
| `scopedStore`                                                                                                        | New identities `guest_checkout`, `guest_privacy` (cancel) and `retention`, with rules for create-only and read-by-ID                                       |
| Audit log                                                                                                            | New codes `order.cancelled_by_guest`, `customer.erased` and `retention.run`                                                                                |
| Simulated state file and test servers                                                                                | Extended. Ports stay 3187 and 3188                                                                                                                         |

### New files

- `packages/core/src/customers/`: `phone.ts`, `birth.ts`, `notices.ts`, `retention.ts`, `limits.ts`. `packages/core/src/sealing.ts`.
- `packages/database/src/repositories/`: `customers.ts`, `attempts.ts`, `retention.ts`.
- `packages/checkout/`: `contract.ts` (types only, the single file browser code may import), `environment.ts`, `input.ts`, `cookies.ts`, `handler.ts`, `services/place-order.ts`, `services/view-order.ts`, `services/cancel-order.ts`, `simulated/runtime.ts`.
- `apps/web/src/app/order/[slug]/page.tsx`, `apps/web/src/app/my-order/[ref]/page.tsx`, the five routes and `apps/web/src/components/checkout/*`.
- `infrastructure/appwrite/migrations/0008-customers.json`, `scripts/retention-preview.ts`.

`tests/unit/boundaries.test.ts` gains rules for `packages/checkout`: web may import it, client files only its contract, and admin and checkout never import each other.

## 13. Stages

One after another, each ending with its own tests and `npm.cmd run check`.

| Stage                    | Work                                                                                                                 | Done when                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **1. Screens and words** | `design.md`: every screen, state and message at both widths. Notice text with the owner's corrections                | Every code in section 12 has final text                                                  |
| **2. Shared parts**      | Move the shared admin helpers. Number, birth-detail, notice and sealing rules. Log redaction fix                     | All existing admin tests pass **unchanged**. B tests pass                                |
| **3. Tables**            | Migration `0008`, repositories, store identities, extended order transaction                                         | `0001` to `0007` byte-for-byte unchanged. Second run changes nothing. C and D tests pass |
| **4. Checkout server**   | `packages/checkout`, endpoints, cookies, limits, simulated mode, Appwrite mode with a stub                           | A, E, F tests pass. A test reads all routes from disk and proves the common checks       |
| **5. Screens**           | Form, review, order page                                                                                             | G and X tests pass at 360 px and 1280 px                                                 |
| **6. Deletion**          | Cancel and delete, clean-up with preview                                                                             | H tests pass, including a stop half way                                                  |
| **7. Review**            | Security review against sections 7 to 11, search of the build for made-up personal data, records and handoff updated | No high or critical finding open. Full check passes                                      |

**All seven stages are local, with made-up data.** Pushing, a pull request and merging need the owner's approval.

**Later, with separate approval, on `arthaveda-dev` and still with made-up data:**

1. Read-only plan, then migration `0008`.
2. Real behaviour of: the 9-row transaction, two identical orders at once, emptying encrypted fields, and refusal of anonymous reads of the new tables.
3. A local runner against the hosted project, as in Phase 04, with a short-lived key limited to `rows.read` and `rows.write`.
4. Database reads and writes per order, measured.
5. Clean-up of the test rows and the temporary key.

**Only a public site can prove:** real visitor addresses, cookies on the real domain, and what Appwrite's own access logs record.

## 14. Tests and threats

All data is made up. Numbers in fixtures must be marked as fixtures and never contacted.

| ID       | Case                                                                                                                                      |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| A-01     | Order completed with no login, code, password or email                                                                                    |
| A-02     | Order refused without the agreement or with an old notice. Nothing is saved                                                               |
| A-03     | Ordering off, product paused, language off, settings unreadable: refused, nothing saved                                                   |
| B-01     | Every accepted way of writing one number gives the same result. Wrong length, letters, landline and other countries are refused           |
| B-02     | Buyer and subject stay separate for self and family. Changing one input never changes the other record                                    |
| B-03     | Unknown time with a time, exact time without one, impossible dates, future dates, the day before and the day of an 18th birthday in India |
| B-04     | Names in Hindi and other scripts, markup in names, control characters, extra fields                                                       |
| C-01     | Same number, new and known: same answer, headers and cookie shape, and **the same sequence of database operations**                       |
| C-02     | A second order leaves every earlier row byte-for-byte unchanged                                                                           |
| C-03     | `guest_checkout` is refused every read of customers, profiles and consents, every list of orders, and every update                        |
| C-04     | Known number, wrong details, many repeats: no text or limit specific to the number                                                        |
| C-05     | Database copy contains no made-up name, number, email, birth date or place, nor their plain digests                                       |
| C-06     | Sealed value changed, moved to another row or opened with the wrong key: error                                                            |
| D-01     | Each choice alone and together: right rows, version and language. Refusals are recorded                                                   |
| D-02     | Email typed and then not chosen is not stored                                                                                             |
| D-03     | Profile saving chosen: still deleted on the normal date                                                                                   |
| E-01     | Another order's reference, no cookie, swapped, shortened or changed cookie: one identical answer                                          |
| E-02     | Expired and revoked access, exactly at the limit                                                                                          |
| E-03     | Secret absent from address, page, API answers, logs, errors, database, referrer and browser storage                                       |
| E-04     | Guest cookie on every admin page and endpoint, and an admin cookie on order pages: refused                                                |
| E-05     | No request to another origin from order pages. Security headers present                                                                   |
| E-06     | Forged requests: other or missing origin, form content, missing header, large body                                                        |
| E-07     | Remove access: refused on the next request, also with a copied cookie                                                                     |
| F-01     | Double tap and 10 requests at once: one order, job, customer, profile and token                                                           |
| F-02     | Failure injected before, during and after saving: all rows or none, and a retry gives one order that opens                                |
| F-03     | Same checkout with changed details: refused, saved order unchanged                                                                        |
| F-04     | Reload after a lost answer: the recent order is offered                                                                                   |
| F-05     | Configuration published between two tries: the original order is returned                                                                 |
| F-06     | Limits in parallel, from many addresses and with unreadable counters                                                                      |
| G-01     | All screens at 320, 360 and 1280 px, by keyboard, with errors announced                                                                   |
| G-02     | Connection lost, Back, reload, two tabs                                                                                                   |
| H-01     | Each period one second before and at the limit                                                                                            |
| H-02     | Clean-up twice, stopped half way, and two at once                                                                                         |
| H-03     | Open orders and other customers untouched                                                                                                 |
| H-04     | Cancel at the same moment as a worker claims the job: exactly one wins                                                                    |
| H-05     | After deletion no personal value or digest remains, and access is closed                                                                  |
| **X-01** | **Exit check:** order for self, then for a family member, in the browser                                                                  |
| **X-02** | **Exit check:** repeat with the same number in a fresh browser. No earlier name, profile or order number in the page, answers or cookies  |

| Threat                                                  | Handling                                                 | Left over                                                                          |
| ------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Testing whether a number is a customer                  | Section 7                                                | None known in checkout                                                             |
| Ordering with someone else's number                     | No message is sent. Isolated record with an end date     | A false record can exist. WhatsApp must be started by the customer (Phase 17)      |
| Guessing or stealing order access                       | 256-bit secret, protected cookie, 30 days, revocation    | Anyone using the same unlocked browser can see the status, but no personal details |
| Database or key leak                                    | Sealed fields, keys kept outside the database            | Someone with both database and data key can read everything                        |
| Guessing numbers from digests                           | Keyed digests only                                       | Possible if the lookup key also leaks                                              |
| Flooding                                                | Section 9                                                | A large attack can pause ordering                                                  |
| Markup or instructions typed in names                   | Shown as text, never logged. Not passed on in this phase | Reports and AI writing need their own checks (Phase 10 to 12)                      |
| Birth details of a person who did not agree, or a child | Clear declaration and an age check                       | A buyer can lie                                                                    |
| Bugs in moved admin code                                | Existing tests unchanged                                 | Covered again in stage 7                                                           |
| Losing the data key                                     | Versioned keys and two copies kept by the owner          | No recovery without it                                                             |

## 15. Owner decisions

**All eight accepted as recommended, 24 December 2026.** Points 3 and 4 still need legal review before real customers.

| #   | Decision                                              | Recommendation                                                                                                                                                                                         | Needed                       |
| --- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| 1   | Reports about people under 18                         | **Not for now.** A parent's consent would have to be verified                                                                                                                                          | Before stage 1               |
| 2   | How long personal details are kept                    | **180 days after the order closes** for contact, birth details, report and cache. Unfinished orders close after 30 days. Bare order 12 months. Saved profiles until the verified customer deletes them | Before stage 3               |
| 3   | How long proof of the customer's choices is kept      | **3 years after the order closes**, as a working value. Confirm with a lawyer. No automatic deletion of these rows until then                                                                          | Working value before stage 3 |
| 4   | Privacy notice wording                                | Use the draft in section 6 for local work. Owner corrects it. Legal name, address and support contact are needed before real customers                                                                 | Review during stage 1        |
| 5   | How long the order page stays open in that browser    | **30 days**, same browser only. A private link is decided before reports can be downloaded                                                                                                             | Before stage 4               |
| 6   | Mobile numbers from other countries                   | **India only at first.** Others can be added to one table later                                                                                                                                        | Before stage 2               |
| 7   | Let guests cancel and delete their details themselves | **Yes, until work starts**                                                                                                                                                                             | Before stage 6               |
| 8   | Approval to start                                     | Stages 1 to 7, local, made-up data, local commits only                                                                                                                                                 | Now                          |

**Before real customers, not now:** legal advice on the one-year rule, the notice and family members' consent; who keeps the data key; a human check against bots; the notice in Hindi and other languages.

## 16. Not in this phase

- Customer sign-in, verifying numbers, claiming old orders or merging records (Phase 06).
- Finding birthplaces and time zones, calculations, AI, reports, downloads (Phases 07 to 12 and 15).
- Sending WhatsApp messages or email (Phase 17). Analytics (Phase 19).
- Payments, prices or refunds (Phase 22, locked).
- Admin screens for orders and customers (Phase 18). Final design and landing pages (Phases 13 and 14).
- Scheduled clean-up, deleting whole rows, deployment, hosted changes, real data.
- The open Phase 04 reading C15. It does not block local work here.
