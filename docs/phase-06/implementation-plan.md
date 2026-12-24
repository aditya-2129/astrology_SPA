# Phase 06 | Implementation plan

Mobile-only customer sign-in. Written 24 December 2026.

**Status: approved by the owner on 24 December 2026, with every recommendation in [section 14](#14-owner-decisions).** Small changes made while building are listed in [section 16](#16-changes-while-building).

**Scope:** local work and the steps of [section 12](#12-appwrite-steps) on `arthaveda-dev`, with made-up numbers and simulated WhatsApp messages. No Meta setup, real message, real number, deployment, spending or lasting key.

## 0. The answer in brief

**Can it work?** Probably yes, and at no message cost. Nothing found in Meta's rules forbids it, but no page expressly allows it either. A real test is impossible without a Meta account, a spare number and a public site. So: **build it with simulated messages, leave customer sign-in off, and keep live sign-off open.** Guest ordering does not depend on any of it.

**The design:**

- The customer types a number. The page shows a one-time code inside a ready-made WhatsApp message. The customer sends it **to us**. We never send anything.
- A genuine message from the typed number proves control of that number **today**. It does not prove who used it last year, and it does not prove that nobody tricked the customer into sending it.
- So the number alone never opens an existing account. That also needs a **remembered browser** or a **recovery code**. Without either, the person gets a new, empty account.
- The server never searches for a number. It cannot reveal whether one is known, because it does not find out.
- An old guest order joins an account only when the browser still holds that order's own access **and** the number matches **and** the customer presses the button.

```text
browser ── number ──> our server: code + cookie, nothing looked up
   │                         ^
   └─ customer sends the code in WhatsApp ──> Meta ── signed webhook ──> code, sender and time checked
browser ── same cookie ──> remembered browser or recovery code? ── yes ──> that account
                                                                └─ no ───> new, empty account
```

## 1. Feasibility

Read on 24 December 2026. "Confirmed" means an official page or Appwrite's published source says so. It has not been tried by us.

### Meta: confirmed

| Point                                                                                                                                                                                                                     | Source                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Messages **from** customers are free: "Meta does not charge for messages from users to businesses"                                                                                                                        | [Pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)                                                                      |
| Our **replies** are no longer simply free. Since 1 October 2026 each number has 1,000 free delivered service messages a month. After that they are charged, or not delivered when there is no payment method              | Same page                                                                                                                                                         |
| Codes that a business **sends** must use a paid authentication template. The page says nothing about codes that customers send                                                                                            | [Authentication templates](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/authentication-templates/authentication-templates) |
| **A customer who uses a WhatsApp username can arrive without a phone number**, unless we had contact in the last 30 days or they are in our contact book. Usernames roll out gradually from 2026. No date for India found | [User IDs](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids)                                                    |
| WhatsApp's own user ID for a person is replaced when that person changes number                                                                                                                                           | Same page                                                                                                                                                         |
| Webhooks are signed with the app secret (`X-Hub-Signature-256`). Failed deliveries are repeated for up to 7 days and can arrive twice. A valid public certificate is required                                             | [Webhook endpoint](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint)                                    |
| App Review is described for partners. A business using its own app grants itself access. The app must be in Live mode for all webhooks                                                                                    | [Webhook overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview)                                                   |
| Astrology is not named among the forbidden businesses. A broad rule against "deceptive" or "exploitative" services exists. A published privacy policy is required                                                         | [Messaging policy](https://whatsappbusiness.com/policy/), 1 January 2026                                                                                          |
| A `wa.me` link can fill in the message                                                                                                                                                                                    | [WhatsApp help](https://faq.whatsapp.com/5913398998672934)                                                                                                        |

### Appwrite: confirmed

| Point                                                                                                                                                            | Source                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A server can create a user, and then a session or a one-time token for it. All three need the permission `users.write`                                           | [Custom token](https://appwrite.io/docs/products/auth/custom-token), [source 1.9.0](https://github.com/appwrite/appwrite/blob/1.9.0/app/controllers/api/users.php) |
| The user limit is checked at public sign-up. The server call that creates a user has no such check, and calls with a server key skip the sign-in method switches | Same source, [sign-up source](https://github.com/appwrite/appwrite/blob/main/src/Appwrite/Platform/Modules/Account/Http/Account/Create.php)                        |
| Free plan: 75,000 active users, 500,000 reads and 250,000 writes a month, 5 GB traffic. No SMS codes. **Projects pause after one week without activity**         | [Pricing](https://appwrite.io/pricing.md)                                                                                                                          |
| 10 sessions per user by default, 100 at most                                                                                                                     | [Security](https://appwrite.io/docs/products/auth/security)                                                                                                        |

So customer accounts would **not** need a higher user limit. The note in the [Phase 04 hosted plan](../phase-04/hosted-verification-plan.md) assumed they would.

### Assumptions, to settle before switching on

| Assumption                                                                                                     | How it is settled                             |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Meta accepts customer-sent sign-in codes. This rests on finding no rule against it                             | Ask Meta support in writing, then a real test |
| Meta accepts this astrology business                                                                           | Decided by Meta during setup                  |
| Few customers in India have a username yet. If many do, this method fails for new customers                    | Real test, then count the failures            |
| Forwarded messages carry a `forwarded` mark in the webhook                                                     | Real test. The design does not depend on it   |
| No payment method is needed, because we only receive. The payment rules found concern messages we send         | Meta's setup screens                          |
| Appwrite Cloud behaves like the published source, and Appwrite Sites passes the webhook body through unchanged | Hosted check, and a public site               |

### Cost

| Item                                 | Cost                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Customer's message to us             | No Meta charge                                                                                                                       |
| Our messages                         | None are sent. No sending token exists, so a mistake or a leak on our side cannot create message charges                             |
| Phone number for the business        | A spare number that can receive an SMS or call. A SIM may cost money. It can't be used in the ordinary WhatsApp app at the same time |
| Public site with a valid certificate | Needs a deployment approval. A domain purchase would be a separate decision                                                          |

It can stay free as long as we only receive. **Phase 17 is different:** sending reports uses the 1,000 free messages.

### What the owner would set up with Meta, later

Not now, and only after a separate approval: a Facebook login, a Meta business portfolio, a developer app with the WhatsApp product, the spare number with a display name and PIN, the webhook address, and a published privacy policy. Four values would go into the site settings: app secret, webhook verify token, phone number ID and WhatsApp account ID. The help pages read do not ask for business verification just to receive messages.

### Recommendation

1. Build and test with simulated messages. The account, session and claiming parts are useful whatever happens with WhatsApp.
2. Keep sign-in **off** everywhere except the local simulator.
3. Turn it on only after a real test passes: Android, iPhone, desktop, a wrong sender, a forwarded message and a person with a username.
4. If Meta refuses or usernames break it, leave it off. Do not fall back to paid codes.

## 2. Roadmap checklist

| Roadmap item                                                                          | How it is built                                                                                           | Section | Tests          |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------- | -------------- |
| Verify that Meta permits it, and the real cost                                        | Section 1. Written confirmation and a real test stay open                                                 | 1       | Research, live |
| Prototype on test identities with a minimal webhook                                   | One webhook route that handles sign-in codes only, fed by a local simulator                               | 5       | W-01 to W-08   |
| One number entry for sign-in and activation, nothing revealed                         | One form. The number is never looked up                                                                   | 3, 6    | A-01 to A-04   |
| Short-lived, random, single-use challenges bound to browser, number, purpose          | `signin_challenges`                                                                                       | 4       | B-01 to B-08   |
| Genuine, fresh, right sender. Informed confirmation, forwarded codes                  | Signature on the raw body, sender and time checks. Clear message text. The number alone opens nothing old | 4, 5, 6 | W, C           |
| Session only after verification. Cookies, logout, expiry, revocation                  | The session is created in the same transaction that uses up the challenge                                 | 7       | S-01 to S-08   |
| Separate evidence for old guest orders. Shared, reassigned, changed numbers, recovery | Order access cookie, remembered browser, recovery code                                                    | 6, 8    | C-01 to C-10   |
| If not confirmed, keep sign-in off and guest ordering on                              | Off by default. Guest tests run in both states                                                            | 10      | G-01           |
| **Exit check**                                                                        | Browser tests at 360 and 1280 px with simulated messages. **Genuine sign-in stays open**                  | 13      | X-01 to X-06   |

## 3. Sign-in flow and screens

### Steps

1. `/sign-in`: the customer types a mobile number and presses **Continue**.
2. The server makes a code, sets a cookie and saves a challenge. The answer is the same for every number.
3. The page shows the message and **Open WhatsApp**:

   > Sign me in to ArthaVeda. My code: AV7K-2M9P-XQ4T
   > Only send this if you are signing in yourself right now. If someone sent you this text, delete it.

4. The customer sends it. Meta calls our webhook. The page asks our server at growing intervals (2 to 10 seconds, only while visible) whether it arrived.
5. The page says: "We received your message from the number ending 01. Continue in this browser?" **Continue** finishes the sign-in.
6. **Remembered browser** for an account with this number: signed in. **Otherwise** everyone sees the same page: "Used an account here before? Enter your recovery code", or "Start a new account".
7. A new account shows the privacy notice, then its recovery code **once**, then asks "Remember this browser?" with no preset answer.

| Topic                    | Phone (360 px, checked to 320 px)                                             | Desktop (1280 px)                                                                                   |
| ------------------------ | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Sending the message      | **Open WhatsApp** opens the app with the text filled in                       | A QR code to scan with the phone, the text to type by hand, and a link for WhatsApp on the computer |
| Coming back              | Return to the browser. The cookie finds the open sign-in, also after a reload | The page moves on by itself                                                                         |
| Browser inside Instagram | Works while that browser is open. A note suggests the normal browser          | Not applicable                                                                                      |

The QR code is drawn on our server. No outside service sees the code.

### Screens

| Screen                       | Content                                                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sign in                      | Number, short data notice, link back to ordering without an account                                                                                                                  |
| Send the message             | Text, button or QR code, time left, **Use another number**, **Cancel**                                                                                                               |
| Confirm                      | Number ending, **Continue**, **This wasn't me**                                                                                                                                      |
| Recovery code or new account | Same for everyone without a remembered browser                                                                                                                                       |
| Your recovery code           | Shown once, with copy and "I have saved it"                                                                                                                                          |
| Account (`/account`)         | Number ending, linked orders (number, product, date, status), signed-in browsers, sign out here or everywhere, forget this browser, new recovery code, change number, delete account |
| Add this order               | On `/my-order/[ref]`, only when signed in                                                                                                                                            |

No name, birth details or report is shown. The full customer dashboard is Phase 16. The public pages get **no link** to sign-in in this phase.

### When it fails

| Case                                     | What the customer sees                                                                                   |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| No message within 10 minutes             | "This code has ended." **Get a new code**                                                                |
| Sent from another number                 | "The message came from a different number." Start again                                                  |
| WhatsApp gave no number (username)       | "WhatsApp did not share your number with us, so we can't sign you in this way." Link to order as a guest |
| Text changed so that the code is missing | Nothing arrives. After one minute the page shows help                                                    |
| Cookie missing, other browser            | "Start again in this browser"                                                                            |
| Meta, database or our site not answering | "Sign-in is not available right now. You can still order without an account"                             |
| Too many tries                           | "Please try again later", with a time                                                                    |
| Sign-in off                              | Same as not available. Nothing else on the site changes                                                  |

## 4. One-time codes

| Property        | Value                                                                                                                               |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Code            | 12 characters, 60 random bits, without look-alike letters                                                                           |
| Browser secret  | 256 random bits, in a sealed cookie `__Host-av_signin` (`HttpOnly; Secure; SameSite=Lax`). Knowing the code is not enough to finish |
| Bound to        | That browser, the typed number (keyed digest), one purpose: `sign_in`, `change_number` or `recover`                                 |
| Lifetime        | 10 minutes to send, then 10 minutes to press **Continue**                                                                           |
| Single use      | `waiting` → `verified` → `used`, or `failed`. Each step changes `rev`, so of two attempts at the same moment only one wins          |
| Stored          | Keyed digests only. The typed number itself stays in the sealed cookie until an account is created                                  |
| Wrong sender    | Ends the challenge. A new code is needed                                                                                            |
| One per browser | A new start replaces the open one                                                                                                   |

## 5. The webhook

`/api/webhooks/whatsapp`. It is the only address that accepts calls from outside our own pages.

- **Setup call (GET):** answers Meta's challenge only when the verify token matches.
- **Every message (POST), in this order:**
  1. Size limit of 3 MB, Meta's stated maximum.
  2. HMAC-SHA-256 over the **raw bytes** with the app secret, compared in constant time, **before** the content is parsed. Wrong or missing: `401`, nothing else.
  3. The WhatsApp account ID and phone number ID must be ours.
  4. Only text messages with a code in our format. Everything else is dropped, neither stored nor logged.
  5. The challenge is found by the digest of the code. Unknown code: dropped.
  6. The message time must lie between the start (1 minute of clock difference allowed) and the end of the challenge. The present time must also be before its end. Late repeats from Meta fail here.
  7. A message marked as forwarded is refused.
  8. The sender must be the typed number, in the same normal form as in Phase 05.
- **Answers:** `200` for every genuine call, whatever happened inside, so the answer reveals nothing. `500` only when our database fails, so that Meta tries again.
- **A repeat** finds the challenge already used and changes nothing. One call can hold many messages. One bad message does not stop the others.
- **We keep** no message text, name or profile. A log line holds a code word only.
- **The webhook never signs anyone in.** It only marks the challenge. The session goes to the browser that started, after **Continue**.

**Simulator:** `scripts/whatsapp-sim.ts` sends signed, Meta-shaped calls to the local server, with a key made from the run's seed. It works in simulated mode on this computer only, with the same refusals as the other simulators. The business number shown there is a fixture and its link is disabled.

## 6. What proves what

| Evidence                                 | Proves                                  | Opens                                                          |
| ---------------------------------------- | --------------------------------------- | -------------------------------------------------------------- |
| Typed number                             | Nothing                                 | Nothing                                                        |
| WhatsApp message from that number        | Control of the number now               | A **new, empty** account                                       |
| Message **and** remembered browser       | The same browser and the same number    | The existing account                                           |
| Message **and** recovery code            | The number and something only they kept | The existing account                                           |
| Recovery code and a **different** number | Perhaps the owner, perhaps a found code | The account after 48 hours, unless a signed-in browser cancels |

The remembered browser holds a 256-bit secret in its own cookie for 180 days. The recovery code has 100 random bits, is stored as a keyed digest and works once. A new one is then shown.

### Why the number is not enough

**A trick that no code can prevent:** an attacker types your number, gets the message and sends it to you: "forward this to win". If you do, the attacker's browser is verified with your number. Binding the code to the browser does not help, because the attacker started it. Here the attacker gains only a new empty account. Your own account, orders and details stay closed.

| Situation             | Result                                                                                                                                                                                                                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared family phone   | Several accounts can have the same number. Each opens with its own remembered browser or recovery code. The page never says that another exists                                                                                                                                    |
| Shared computer       | "Remember this browser" is a choice. **Sign out and forget this browser** removes it                                                                                                                                                                                               |
| Reassigned number     | The new holder gets an empty account and sees nothing old. In India numbers are reported to be given out again after about [90 days](https://livelaw.in/top-stories/once-a-mobile-number-is-deactivated-it-is-not-assigned-to-a-new-user-for-90-days-trai-to-supreme-court-241506) |
| Changed WhatsApp user | A keyed digest of WhatsApp's own user ID is kept with the remembered browser. If it differs, the recovery code is needed as well. It can only make access harder, never easier                                                                                                     |
| Number change         | Signed in within the last 10 minutes, plus the recovery code, plus a message from the **new** number. All other browsers are signed out                                                                                                                                            |
| Lost number           | Recovery code, plus a message from a new number, plus the 48-hour wait. No wait from a remembered browser                                                                                                                                                                          |
| Lost everything       | No self-service. The old account stays closed, and a new one can be started. Help by support staff is Phase 18                                                                                                                                                                     |

Recommended because nothing of value sits in an account yet. Loosening the rule later is easy. Taking back a leaked birth profile is not.

## 7. Sessions

### Our own sessions instead of Appwrite users

The roadmap says "Create the Appwrite session". **I recommend against it**, see decision 2:

| Question                          | Appwrite user and session                                                                                    | Our own session (recommended)                        |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| Permission for the public website | `users.write`. **That key could also change the owner's password, remove the authenticator or delete users** | No new permission                                    |
| Public sign-up                    | Limit can stay at 1 according to the source. Not promised in the documentation                               | Not touched at all. Customers are not Appwrite users |
| Revoking                          | A second service that can fail separately                                                                    | Same transaction as the change                       |
| Limits                            | 75,000 active users                                                                                          | About 2 database reads for each page                 |
| Benefit                           | Sessions visible in the Console. Direct browser access to Appwrite, which rule I-03 forbids anyway           | Same method as the guest access already reviewed     |

| Property       | Value                                                                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cookie         | `__Host-av_account`, sealed, `HttpOnly; Secure; SameSite=Lax; Path=/`. A new secret at every sign-in                                                                      |
| Stored         | Keyed digest, account, start and end time, a coarse label such as "Chrome on Android". No address                                                                         |
| Lifetime       | 30 days, not extended. Number, recovery code, deletion and signing out others need a sign-in within the last 10 minutes                                                   |
| Number         | At most 5 browsers. A sixth ends the oldest                                                                                                                               |
| Sign out       | Here or everywhere. Works on the next request, also for a copied cookie, because every request checks the database                                                        |
| Ends by itself | On number change, recovery, account deletion and expiry                                                                                                                   |
| Admin          | Separate cookie, secret, code and tables. A customer session is refused on every admin page and the other way round. Appwrite users, team and user limit stay as they are |

## 8. Adding older guest orders

All of these, checked on the server:

1. A signed-in account.
2. **This browser still has the order's own access** from Phase 05: 256 random bits, 30 days, not removed.
3. The number typed in that order equals the account's verified number.
4. The customer presses **Add this order to my account** for that one order.

- Never automatic, and never offered for orders this browser cannot already open. "We found older orders" does not exist.
- An order belongs to at most one account. Every refusal has the same text: "This order can't be added. You can still open it here."
- **Nothing is merged or copied.** A link row is added. The order keeps its own customer record, birth details and deletion date. The customer can remove the link.
- Orders without that browser access stay guest orders. A matching number, name or birth date is not accepted. Support help is Phase 18.
- The wish "keep these birth details for my future account" stays a note until Phase 16. The details are still deleted on their normal date.

## 9. Data and keys

### Migration `0009-customer-accounts`

Three new tables, no change to an existing one. `0001` to `0008` stay byte-for-byte unchanged. Live tables 14 → 17, planned inventory 30 → 33. All have permissions `[]` and row security off.

| Table               | Columns                                                                                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `signin_challenges` | `purpose`, `status`, `browserHash`, `phoneLookup`, `accountId?`, `senderLookup?`, `failureCode?`, `tries`, `startedAt`, `expiresAt`, `rev`. Row ID from the digest of the code                          |
| `customer_access`   | `accountId`, `kind` (`session`, `browser`, `recovery`, `pending_change`), `secretHash`, `senderLookup?`, `newPhoneSealed?`, `newPhoneLookup?`, `label?`, `startedAt`, `expiresAt?`, `revokedAt?`, `rev` |
| `account_orders`    | `orderId`, `accountId`, `status` (`linked`, `removed`), `linkedAt`, `rev`. Row ID from the order ID, so an order cannot be linked twice                                                                 |

- **The account itself** is a row in the existing `customers` table: status `verified`, number sealed, `phoneVerifiedAt`. The schema note that `verified` needs `authUserId` changes with decision 2.
- `access_tokens` already has a purpose `login_challenge`, but it cannot hold number, browser, sender and state. It stays unused.
- **New store identities:** `account_signin` and `account_service` read `customers` **by ID only**. Neither can list or search customers. `whatsapp_webhook` can reach only `signin_challenges`.
- `consents` gets a row for the account notice. The notice is a draft that needs legal review, as in Phase 05.

| Data                                     | Kept                                                                       |
| ---------------------------------------- | -------------------------------------------------------------------------- |
| Challenges                               | 1 day after their end                                                      |
| Ended sessions, browsers, recovery codes | 30 days after their end                                                    |
| Account                                  | Until the customer deletes it, or 24 months without a sign-in (decision 5) |

**Delete account** empties the number and digests, ends all access and removes the links. Linked orders keep their own deletion date. The hand-run clean-up of Phase 05 learns these rules. A schedule is still missing (open risk O2).

### Settings

| Name                                                                                                  | Purpose                                                                                                                     |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `ARTHAVEDA_ACCOUNTS`                                                                                  | `off` (default), `simulated`, `appwrite`                                                                                    |
| `ARTHAVEDA_ACCOUNT_SECRET`                                                                            | Cookies, codes, sessions and limits, each with its own derived key. Changing it signs everyone out and voids recovery codes |
| `ARTHAVEDA_DATA_KEY_*`, `ARTHAVEDA_LOOKUP_KEY`, `ARTHAVEDA_GUEST_SECRET`, `ARTHAVEDA_CHECKOUT_ORIGIN` | The Phase 05 settings, reused                                                                                               |
| `ARTHAVEDA_WHATSAPP_APP_SECRET`, `_VERIFY_TOKEN`, `_PHONE_NUMBER_ID`, `_ACCOUNT_ID`, `_NUMBER`        | From Meta, later. **No sending token**                                                                                      |

Incomplete settings mean off. Simulated mode makes its keys from the run's seed. **No lasting key is created in this phase.**

## 10. Code

- New workspace `packages/accounts`: contract, settings, cookies, input rules, webhook check, sign-in, sessions, claiming, simulator. Web routes stay thin. Admin and accounts never import each other. Accounts takes one function from checkout, which answers "does this request hold access to order X".
- Reused: `sealText`, `keyedDigest`, `normalizePhone`, `isOwnJsonRequest`, `readLimitedJson`, `takeAttempts`, `scopedStore`, audit log, simulated state.
- No third-party package, unless a home-made QR code fails its test against published reference codes. Then the QR code is left out: the text and link still work.
- New audit codes for sign-in, sign-out everywhere, recovery, number change, order linked or removed, and account deleted. They hold IDs only, never a number.

| Method and path                                                                                                  | Use                                        |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| POST `/api/signin/start`, `/api/signin/finish`, `/api/signin/recover`, `/api/signin/cancel`                      | Sign-in                                    |
| GET `/api/signin/status`                                                                                         | State of this browser's own challenge only |
| GET and POST `/api/webhooks/whatsapp`                                                                            | Meta only                                  |
| GET `/api/account`                                                                                               | Number ending, orders, browsers            |
| POST `/api/account/sign-out`, `/forget-browser`, `/recovery-code`, `/change-number`, `/cancel-change`, `/delete` | Account actions                            |
| POST `/api/account/orders/[ref]/link`, `/api/account/orders/[id]/unlink`                                         | Guest orders                               |

All except the webhook need our exact origin and header, as in Phase 05. Pages under `/sign-in` and `/account` get the same private headers as the order pages.

**Guest ordering stays independent:** checkout does not import accounts, and the account settings cannot close it. The whole Phase 05 test set runs with accounts off, on and broken.

## 11. Threats and limits

| Threat                                            | Handling                                                                          | Left over                                                                                                                                                          |
| ------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Customer tricked into sending the attacker's code | Warning in the message, forwarded mark, **number alone opens only a new account** | An empty account verified with the victim's number. Phase 17 must not trust it for sending                                                                         |
| Customer tricked out of the recovery code as well | Clear text, works once, audit entry                                               | Possible, as with any code                                                                                                                                         |
| Forged webhook                                    | Signature before parsing, our IDs only                                            | If the app secret leaks, messages can be forged. They still open only new accounts                                                                                 |
| Replay or late repeat                             | Single use, time window                                                           | None known                                                                                                                                                         |
| Stolen or guessed code                            | 60 bits, right sender and right browser needed                                    | None known                                                                                                                                                         |
| Finding out whether a number is known             | No lookup, same answers and same database steps                                   | None known                                                                                                                                                         |
| Stolen session cookie                             | Sealed, `HttpOnly`, 30 days, sign out everywhere, recent sign-in for changes      | Works until ended                                                                                                                                                  |
| Someone uses the customer's unlocked phone        | Nothing                                                                           | Accepted. They have browser, number and WhatsApp                                                                                                                   |
| SIM swap or reassigned number                     | Section 6                                                                         | None for old data                                                                                                                                                  |
| Session planted in another person's browser       | Finishing needs our origin and that browser's own cookie                          | None known                                                                                                                                                         |
| Admin access through a customer account           | No shared user, cookie, key or code                                               | The server key reaches all tables, as before (O7)                                                                                                                  |
| Flooding                                          | Limits below                                                                      | A few addresses are enough to pause sign-in for new browsers. A browser that is remembered or signed in has its own limit and is hardly affected. Ordering goes on |
| Project paused after a quiet week                 | None in code                                                                      | Site and webhook stop. Must be solved before launch                                                                                                                |

| Limit                                                                        | Value                                                                   |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Starts from one address                                                      | 20 an hour, 60 a day                                                    |
| Starts by everyone                                                           | 40 an hour, 200 a day                                                   |
| Recovery code tries                                                          | 5 for a challenge, 20 a day for an address                              |
| Extra starts for a remembered browser, or for an account when only signed in | 5 an hour, 10 a day. The limits above count only after these            |
| New recovery codes and remembered browsers                                   | 20 a day for an account                                                 |
| Adding orders                                                                | 40 a day for an account, 200 a day for everyone                         |
| Status questions                                                             | About 70 in 10 minutes from our page. Not enforced: each costs one read |

There is no limit per typed number: it would let a stranger block someone, and we send nothing to that number. A new account was measured at 18 writes (the estimate was 12). The daily limit therefore allows about 108,000 writes a month, which together with ordering's 135,000 is just under the 250,000 of the Free plan. Changes in accounts and extra starts come on top, so many accounts together could go beyond it ([open risk O4](security-review.md#open)).

## 12. Appwrite steps

On `arthaveda-dev` only, after the local stages pass, with the `dev` key through `node --env-file=.env.local`. No value is shown. Made-up data, throwaway keys held in memory. **One approval covers all of A1 to A6.**

| #   | Step                                                                                                                                                                                                                                                                                                       | Changes                            | Undo                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------ |
| A1  | Read only: migration plan, number of users, sign-in methods and user limit as far as the key can read them, row counts of the customer tables. Stop if anything except the three tables is missing or different                                                                                            | None                               | Not needed                                                                           |
| A2  | Apply migration `0009`: create `signin_challenges`, `customer_access`, `account_orders`                                                                                                                                                                                                                    | 3 empty tables, a migration record | Delete the three tables and the record. Nothing else refers to them. Only if you ask |
| A3  | Apply again, then verify                                                                                                                                                                                                                                                                                   | None expected                      | Not needed                                                                           |
| A4  | Without a key: read, list and add on the three tables must be refused                                                                                                                                                                                                                                      | None                               | Not needed                                                                           |
| A5  | Made-up run through the endpoints' code with simulated signed messages: sign-in, wrong sender, replay, two finishes at the same moment, recovery, number change, linking, two accounts linking one order, sign out everywhere, deletion. Orders are dated 2090, so the deployed Functions leave them alone | Made-up rows                       | A6                                                                                   |
| A6  | Delete exactly the rows this run noted, then compare counts, users and admin membership with A1                                                                                                                                                                                                            | Test rows gone                     | Not needed. Activity log entries and used-up counters stay                           |

**Not touched:** your owner user, authenticator, team, sign-in methods, user limit (stays 1), keys, Functions, existing rows and tables.

**Only if you choose Appwrite sessions in decision 2**, also:

| #   | Step                                                                                                       | Undo                               |
| --- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| B1  | Create two made-up users with random IDs, without number, email or password, while the limit stays 1       | B4                                 |
| B2  | Create, use and end sessions for them. Confirm that they have no team, no admin access and no table access | B4                                 |
| B3  | Try a public sign-up. It must be refused                                                                   | Delete it if it succeeds, and stop |
| B4  | Delete these users. Confirm that only the owner is left                                                    | Not needed                         |

If B1 is refused because of the limit, I stop and come back to you. I would not raise it.

## 13. Stages and tests

One after another. Each ends with its tests, `npm.cmd run check` and a local commit.

| Stage                        | Work                                                                                     | Done when                                                                   |
| ---------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **1. Words and screens**     | `design.md`: every screen, state and message, account notice draft                       | Every error code has a text                                                 |
| **2. Tables and rules**      | Migration `0009`, repositories, store identities, code and time rules                    | Older migrations unchanged. B tests pass                                    |
| **3. Webhook**               | Route, checks, simulator                                                                 | W tests pass                                                                |
| **4. Sign-in and sessions**  | `packages/accounts`, endpoints, limits, off, simulated and Appwrite mode with a stub     | A, S and G tests pass                                                       |
| **5. Recovery and claiming** | Recovery code, number change, linking, account deletion, clean-up rules                  | C tests pass                                                                |
| **6. Screens**               | Sign-in, account, link on the order page                                                 | X tests pass at 360 and 1280 px, key screens also at 320 px                 |
| **7. Review and hosted**     | Independent security review and fixes, then A1 to A6, then documents, push, pull request | No high or medium finding open. Full check passes. **I ask before merging** |

| ID           | Case                                                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| A-01, A-02   | Known and unknown number: same answers, headers, cookie shape **and the same sequence of database steps**, for start, status and finish          |
| A-03         | No store identity of this phase can list or search customers                                                                                     |
| A-04         | Two accounts with one number: neither is mentioned to the other                                                                                  |
| B-01 to B-04 | Code one second before and at its end; used twice; used for another purpose; started for another number                                          |
| B-05 to B-08 | Finish without cookie, with another browser's cookie, with a changed cookie, and ten times at once                                               |
| W-01, W-02   | Missing, wrong, shortened signature; body changed by one byte; checked before parsing                                                            |
| W-03, W-04   | Wrong sender; no number because of a username                                                                                                    |
| W-05, W-06   | The same call twice; a call that is hours late; a message from before the start                                                                  |
| W-07, W-08   | Forwarded, wrong account ID, picture, several messages, 3 MB body, database failure                                                              |
| S-01 to S-04 | Session only after verification; expiry at the limit; sign-out also for a copied cookie; everywhere at the same moment as a new sign-in          |
| S-05 to S-08 | Sixth browser; recent sign-in rule; customer cookie on every admin endpoint and the reverse; no secret in address, page, log, answer or database |
| C-01, C-02   | Tricked customer and reassigned number: a new empty account, nothing old visible                                                                 |
| C-03, C-04   | Recovery code right, wrong, used, for another number; 48-hour wait and cancelling                                                                |
| C-05, C-06   | Number change; changed WhatsApp user                                                                                                             |
| C-07 to C-09 | Linking: matching number without order access, order access without matching number, two accounts at once, order cancelled, access removed       |
| C-10         | Account deletion and clean-up leave no number or digest; orders of others untouched                                                              |
| G-01         | Guest ordering with accounts off, on and broken                                                                                                  |
| X-01, X-02   | **Exit check:** new sign-in and return on phone and desktop, by keyboard too                                                                     |
| X-03 to X-06 | **Exit check:** wrong sender, replay, expired code, wrong browser, account takeover, in the browser                                              |

**Not provable in this phase:** a genuine WhatsApp sign-in, Meta's approval, real phones switching between app and browser, usernames, the webhook on Appwrite Sites. The exit check and the first roadmap item therefore stay **open**, with a note of what passed.

## 14. Owner decisions

| #   | Decision                                              | Recommendation                                                                                                                          |
| --- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Build although live use is not proven?                | **Yes, simulated only, sign-in stays off.** Meta setup and a real test later, each with its own approval                                |
| 2   | Appwrite users, or our own sessions?                  | **Our own sessions.** This changes a roadmap sentence. Appwrite users would give the public website's key power over your owner account |
| 3   | What does a returning customer need on a new browser? | **WhatsApp message and recovery code.** Losing both the code and the remembered browser means a new account for now                     |
| 4   | Which old orders can be added?                        | **Only orders this browser can still open, with the same number, one by one**                                                           |
| 5   | How long?                                             | **Signed in 30 days, browser remembered 180 days, unused account deleted after 24 months**                                              |
| 6   | Approval to start                                     | Stages 1 to 7, Appwrite steps A1 to A6, push and pull request. Merging is asked separately                                              |

## 15. Not in this phase

- Meta account, number, real messages, a sending token, deployment, spending, lasting keys.
- Reports, saved family profiles, ordering while signed in, downloads and the full dashboard (Phases 15 and 16). Sending by WhatsApp (Phase 17). Support tools for lost accounts (Phase 18).
- Email, Google or password sign-in, SMS codes, paid messages.
- Any change to admin sign-in, the owner account or the user limit.
- Scheduled clean-up, a human check against bots, legal approval of the notice. All three are needed before real customers.
- Payments (Phase 22, locked).

## 16. Changes while building

| Planned                                                                 | Built                                                                                                          | Why                                                        |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Purpose `recover`                                                       | Left out. The recovery code is asked after the message, inside `sign_in`                                       | One path for everyone reveals less and needs less code     |
| Signing out everywhere needs a recent sign-in                           | It works at any time. It ends sessions only. Forgetting **other** remembered browsers needs a recent sign-in   | A customer who lost the phone can still end other sessions |
| `/api/account/orders/[id]/unlink`                                       | `/api/account/orders/unlink`, order in the body                                                                | Next.js refuses two names for one place in an address      |
| No path for "Remember this browser?"                                    | `/api/account/remember-browser`, within 10 minutes of signing in                                               | It was missing                                             |
| Old rows removed by the clean-up                                        | They are emptied. The database rules of this project have no delete                                            | Same as Phase 05                                           |
| Cancelling a waiting number change                                      | It also ends the recovery code                                                                                 | Whoever asked for the change knows that code               |
| `newPhoneSealed` and `rev` in `customer_access`                         | Left out. The new number comes from the browser that proves it again. `rev` of the account guards every change | Less personal data, one guard instead of two               |
| Time left on the "Send" screen                                          | The time until which the code works                                                                            | A phone with a wrong clock would show a wrong countdown    |
| Limits for changes in an account, and a separate one for known browsers | Added after the [security review](security-review.md)                                                          | Nobody can use up the database quota or block an owner     |
| "Stop this change"                                                      | Asks for a fresh sign-in first when the owner could not get a new recovery code otherwise                      | Stopping could cost the owner the account                  |
