# Phase 06 | Screens and words

Customer sign-in with a WhatsApp message sent by the customer. Made-up numbers only. **Since Phase 13** the look is new, the pages also exist in Hindi, and the present words are in `apps/web/src/text`. Where this page differs, those files are right.

Rules for every screen: 360 px first and checked at 320 px, text 16 px, buttons at least 44 px high, full keyboard use, focus moves to the title of a new step, no colour as the only signal. The simulator shows a strip: "Simulated sign-in. Made-up numbers only."

## Sign in: `/sign-in`

| Step                 | Title                                 | Content                                                                                                                                                                        |
| -------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Number               | Sign in with WhatsApp                 | "You send us a WhatsApp message with a code. We never call you or ask for a code." One field: **Your mobile number**. **Continue**. "You can order without signing in."        |
| Send                 | Send us this message                  | The exact text, until when the code works, **Open WhatsApp** on a phone, a QR code on a larger screen, **Copy the text**, **Use another number**, **Cancel**                   |
| Send, after 1 minute | same                                  | "Nothing has arrived yet. Send the text unchanged, from the number you typed."                                                                                                 |
| Confirm              | We received your message              | "It came from the number ending 01. Continue only if you are signing in here yourself." **Continue**, **This wasn't me**                                                       |
| Choose               | Have you used an account here before? | Same for everyone without a remembered browser. Field **Recovery code** with **Open my account**, or **Start a new account**                                                   |
| New account          | Start a new account                   | The notice below, one box to tick, **Create account**                                                                                                                          |
| Recovery code        | Save your recovery code               | The code once. "You need it to open this account in another browser. We can't show it again or send it to you." **Copy the code**, box "I have saved it", **Go to my account** |
| Waiting              | Your account opens later              | "This code belongs to an account with another number. To protect it, the change waits 48 hours. Come back after {time} with the same number and code."                         |

**The message:**

> Sign me in to ArthaVeda. My code: AV7K-2M9P-XQ4T
> Only send this if you are signing in yourself right now. If someone sent you this text, delete it.

For a number change the first line is "Use this number for my ArthaVeda account."

"Start a new account" adds: "An account you already have stays closed and is not changed." This is shown to everyone, so it says nothing about the number.

## Account: `/account`

Title: **Your account**. Never a name, birth detail or report.

| Part                 | Content                                                                                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Number               | "Number ending 01". **Change number**                                                                                                                     |
| Warning, when needed | **Someone asked to change your number.** "It changes after {time}." **Stop this change**. "This also ends your recovery code. Make a new one afterwards." |
| Orders               | Order number, report, date, status, **Remove from account**. Empty: "No orders here yet. Open an order in this browser and press Add to my account."      |
| Signed-in browsers   | Label such as "Chrome on Android", since when, "This browser". **Sign out**, **Sign out everywhere**                                                      |
| Remembered browsers  | "Remember this browser?" with **Remember it**, or **Forget this browser**. **Forget the others** when there are any                                       |
| Recovery code        | **Make a new recovery code**. "The old one stops working."                                                                                                |
| Delete               | **Delete account**: "This deletes your number and signs you out everywhere. Orders stay as guest orders and are deleted on their normal date."            |

- Remembering is a question without a preset answer: "Choose this only on your own phone or computer."
- Changing the number, making a new code, remembering a browser, forgetting others and deleting need a sign-in within the last 10 minutes. Otherwise: "Please sign in again first" with a link.
- Deleting and signing out everywhere ask once more.

## On the order page: `/my-order/[ref]`

Only for someone signed in: **Add to my account**. Afterwards: "This order is in your account."

## Messages

| Code                | Text                                                                             |
| ------------------- | -------------------------------------------------------------------------------- |
| `phone_invalid`     | Enter a 10-digit Indian mobile number.                                           |
| `phone_country`     | Indian mobile numbers only for now.                                              |
| `invalid_request`   | **Something went wrong.** Reload the page and try again.                         |
| `bad_origin`        | Same as `invalid_request`                                                        |
| `signin_ended`      | **This sign-in has ended.** Start again in this browser.                         |
| `code_wrong`        | **This code did not work.** Check it and try again.                              |
| `agreement_missing` | Tick the box to create an account.                                               |
| `notice_changed`    | **The notice was updated.** Reload the page and read it again.                   |
| `signed_out`        | **You are signed out.** Sign in to open your account.                            |
| `recent_needed`     | **Please sign in again first.** This needs a sign-in within the last 10 minutes. |
| `order_refused`     | **This order can't be added.** You can still open it here.                       |
| `too_many_orders`   | **Your account is full.** It holds 50 orders. Remove one first.                  |
| `busy`              | **Please try again later.** Too many tries. Try again in {time}.                 |
| `unavailable`       | **Sign-in is not available right now.** You can still order without an account.  |
| `unknown_outcome`   | **We could not confirm this.** Press the button again. Repeating it is safe.     |
| offline             | **You are offline.** Connect to the internet and try again.                      |

| Reason a sign-in stopped | Text                                                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `expired`                | **This code has ended.** Get a new code and send it within 10 minutes.                                                            |
| `other_number`           | **The message came from a different number.** Start again with the number you use in WhatsApp.                                    |
| `forwarded`              | **The message was forwarded.** For your safety, send the text yourself. Never send a code someone gave you.                       |
| `no_number`              | **WhatsApp did not share your number with us.** This can happen with a WhatsApp username. You can still order without an account. |
| `too_many_tries`         | **Too many wrong codes.** Start again.                                                                                            |

`order_refused` is the same for every reason. No text ever says that a number is known.

## Account notice, draft `account-notice.v1`

**DRAFT. The owner and a lawyer still have to check this text. Words in [brackets] are missing information.**

- **What we keep:** your mobile number, encrypted, and when you signed in. For each browser a short name such as "Chrome on Android". Orders you add yourself.
- **Why:** to let you open your account and your orders. No advertising, no selling.
- **WhatsApp:** your message goes through WhatsApp, a service of Meta. We read only the code, the number it came from, WhatsApp's user ID and the time. We keep no message text.
- **How long:** until you delete the account, or [24] months after your last sign-in. Ended sign-ins are emptied after [30] days.
- **Who else handles it:** our hosting provider in [Singapore: confirm before launch].
- **Your choices:** you can delete the account on its page at any time. For anything else, contact [support contact]. You may also complain to the Data Protection Board of India [confirm wording and link].

Box: "I have read this. Create an account with this number."
