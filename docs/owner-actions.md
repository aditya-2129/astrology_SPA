# Owner actions

## Outstanding: Phase 04

| #   | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Why                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| 1   | By 29 December 2026, look at the Appwrite Console billing page once more (C15). On 24 December: Free plan, no invoice, no payment method, about 1% of the highest limit used. The Phase 07 checks ran on 25 December from 00:35 to 00:39 in India, with about 920 reads and 750 writes, so they are in that reading. The Phase 09 checks of the same day, about 12:45 to 13:20, used a few thousand more, and the Phase 11 checks of 26 December, about 01:50 to 02:40, about 9,000 reads and 11,000 writes. The Phase 12 checks of 26 December, about 09:20 to 11:00, are listed in [their record](phase-12/verification.md#appwrite) | The last open hosted check                  |
| 2   | Optional: limit or replace the `dev` key ([your choice](phase-04/hosted-verification-plan.md#the-dev-key-your-choice))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | It can do almost anything and never expires |

**The admin area is closed for now, on purpose.** Email/password sign-in is off and there is no public site. Your account, authenticator and recovery codes are kept. To open it again, follow the undo note in [Part 7](phase-04/hosted-verification-plan.md#part-7--close-down). If you lose your phone: [recovery guide](phase-04/recovery.md).

## Later: Phase 14

| #   | What                                                                                                       | Why                                                                                   |
| --- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 1   | Allow or refuse the [steps on Appwrite](phase-14/implementation-plan.md#11-database-and-appwrite) A1 to A5 | Until then the new pages exist only on this computer                                  |
| 2   | Decide the company question, contact details and the price                                                 | They are gaps in [brackets]. The program does not publish for real customers with one |
| 3   | A lawyer or tax adviser reads terms, privacy, refunds, consent and both notices                            | AI wrote the drafts. Nobody else has read them                                        |
| 4   | A person you trust reads the Hindi of the new pages                                                        | Only AI has read it                                                                   |

## Later: Phase 13

| #   | What                                                                       | Why                                                                                     |
| --- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | A person you trust reads the Hindi of the pages and of both notices        | Only AI has read it ([what it found](phase-13/verification.md#what-the-checkers-found)) |
| 2   | A lawyer checks the order notice and the account notice, in both languages | They are drafts with gaps in [brackets]                                                 |
| 3   | A search for similar trademarks, for the name and the logo                 | Nobody has looked yet                                                                   |

## Later: Phase 12

Nothing is needed now. Before the first deployment:

| #   | What                                                                                                       | Why                                                                                                                                          |
| --- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Mark the PDF template as approved on Appwrite, with your sign-in                                           | You [approved look and words](phase-12/verification.md#who-approved-look-and-words) on 26 December 2026. On Appwrite it is still "in review" |
| 2   | Allow updating the two Functions, first both of them and then the website                                  | The old ones cannot make a PDF ([order](phase-12/security-review.md#open))                                                                   |
| 3   | Decide whether a later reviewer may open PDFs. They show name and birth details, and each opening is noted | Today only you have an account                                                                                                               |

## Later: Phase 11

You approved the texts and both samples on 26 December 2026, [on the word of AI](phase-11/verification.md#who-approved-the-texts). Nothing is published. You can withdraw any text on the local admin page, under Content. Before real customers:

| #   | What                                                                                 | Why                                     |
| --- | ------------------------------------------------------------------------------------ | --------------------------------------- |
| 1   | The final price. Recommended were ₹199 to ₹399 with taxes, ₹299 first                | It is not set anywhere                  |
| 2   | Ask a lawyer or tax adviser whether you need a company, and about the privacy notice | Both decide what the website has to say |
| 3   | Have a person you trust read the Hindi                                               | Only AI has read it                     |

Open risks: [security review](phase-11/security-review.md#open).

## Later: Phase 05

Nothing is needed now. Before real customers can order: your legal name, address and support contact for the notice, a lawyer's check of it, and the encryption keys, which only you create and keep in two safe places. Details: [environment](environment.md#phase-05-checkout-variables), [open risks](phase-05/security-review.md#open).

## Later: Phase 06

Nothing is needed now. Before customers can sign in: a Meta business account and app, a phone number only for this, its settings and one more key on the server, a test with real phones, and a lawyer's check of the account notice. What to set up: [plan](phase-06/implementation-plan.md). Open risks: [security review](phase-06/security-review.md#open).

## Later: Phase 07

Nothing is needed for the simulated version. Before real calculations:

| #   | What                                                                                                                                                            | Why                                 |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| 1   | Send AstrologyAPI the [question about selling reports](phase-07/implementation-plan.md#may-we-sell-reports-made-from-their-answers) and keep the written answer | Their terms do not clearly allow it |

Open risks: [security review](phase-07/security-review.md#open).

## Later: Phase 08

Optional: look at AstrologyAPI's cost page for the [second live test](phase-08/verification.md#second-live-test) of 25 December 2026, about 10:50 in India. We counted at most ₹2.30 at list prices without GST. The same page shows [your own real report](phase-08/verification.md#one-real-report-for-the-owner) of that day, about 19:56 in India, at most ₹1.20. That report and its saved answers are only on your computer, in `dist`: copy the report elsewhere if you want to keep it. Nothing else is needed now. Open risks: [security review](phase-08/security-review.md#open).

## Later: Phase 09

1. All texts of the first and the [second set](second-set/verification.md#who-approved-the-texts) are approved, on the word of AI and without a person reading them. You can withdraw any of them on the local admin page, under Content.
2. Before real customers: have a person you trust read the Hindi, now of both sets.

Nothing happens to customers when you approve or publish: every release is a test. Open risks: [security review](phase-09/security-review.md#open).

## Later: Phase 10

1. On or after 26 December 2026: one more look at Google AI Studio, page "Projects". "Monthly spend" should still be empty. Tell the assistant to look, or look yourself.
2. Optional: in Groq under "Data Controls" you can switch on "Zero Data Retention". Then Groq keeps no copy of our general texts. Today it may keep them for up to 30 days. They hold nothing about a person.
3. Keep both AI accounts without billing. Google's page now says "You have reached a rate limit. Set up billing": please do not, the limit starts again every day. Details: [verification](phase-10/verification.md#real-requests).

Never send a password, key, code or secret to anyone, including the team.

## Done

Phase 04, 24 December 2026: approved Parts 1 to 7, created your owner account and set up its authenticator, did the hosted checks and the close-down. Evidence: [hosted results](phase-04/verification.md#hosted-results).

Evidence: [Phase 03 verification, closure status](phase-03/verification.md#closure-status). Both were the owner's Console tasks, confirmed by a read-only check of `arthaveda-dev` on 24 December 2026.

- Removed the temporary test user: the project has no users.
- Restored the project's sign-in setting: email/password sign-in is off.

## Optional, not agreed

- A hosted demonstration of the [ordering recovery](phase-03/verification.md#ordering-recovery-24-december-2026) has not been done. It has only been tested with simulated services. It would need separate owner approval.
