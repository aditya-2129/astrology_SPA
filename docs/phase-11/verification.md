# Phase 11 | Verification

**Status, 26 December 2026: built and checked with made-up births and simulated answers.** An order now ends with one complete, saved report in English or Hindi. AI wrote and checked the new texts. **No astrologer, translator or other person has read them. They are approved on the word of AI, and nothing is published.** Real AstrologyAPI calls stay locked, AI writing for orders stays fixed to off, and there is no PDF yet. [Plan](implementation-plan.md) · [Security review](security-review.md)

## Roadmap items

| Item              | Result                                                                                                                                                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reference reports | No real report of a competitor was available. [What public pages show](implementation-plan.md#1-what-i-checked) is kept apart from what we assume. Structure and words are our own                                      |
| Definitions       | Form, call plan and report are rows with version and checksum. An order keeps the versions it was placed with. A made-up second product with four chapters runs on the same engine                                      |
| Chapters          | 13: before you read, in short, chart, wealth combinations, strengths and points for care, keeping money, work and income, home and vehicles, periods, the next five years, practices, what is not told, how it was made |
| Vastu             | Left out. It depends on the home, not on the birth, and we do not ask about the home                                                                                                                                    |
| Evidence for each | The definition names the answers a chapter needs. If the order's call plan does not buy them, the order waits before anything is paid. The five years name months at most, and the chapter says what it cannot know     |
| Samples           | 12 made-up births and 7 chosen cases, with exact and rough times, in both languages. Without a birth time there is no order, only an explanation                                                                        |
| Saved report      | One encrypted field, saved together with order and job, with texts, sources, evidence, versions, costs and checks. A person decides where our checks are unsure. A blocked report can be neither approved nor delivered |
| Exit check        | A new version keeps the order's birth details and saved answers, and makes no call: counted. The owner approved one sample in each language, [on the word of AI](#who-approved-the-texts)                               |

## How reports differ

3,000 made-up births with an exact time, run by the real engine without a network:

|                                                     | Result                                                   |
| --------------------------------------------------- | -------------------------------------------------------- |
| Statements in a report                              | 5 to 25, typically 16                                    |
| Two typical reports share                           | 18% of their statements. 95 of 100 pairs at most 36%     |
| The same from start to end                          | None                                                     |
| Waits because the rising sign is on a border        | 2%                                                       |
| A person looks first, because much is near a border | 1%                                                       |
| Largest report                                      | about 84,000 characters. The field takes about 1 million |

With a birth time known to 15 minutes, 5 pairs read the same. All were born on the same day within an hour, so that is right.

**The answer about work and income is often friendly:** in 88% of the reports the helpful side is ahead, in 59% clearly. That comes from the old texts: many of their rules about gains are good news. So a report also says how common its result is, in tenths.

## Texts

**38 new texts and 68 changed ones, in both languages.** That is more than the roughly 41 changed texts in the plan, because two complete readings found more to improve.

| Check                                                                 | Result                                                                                                                                                              |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Separate agents compared every new and changed text in both languages | All mistakes corrected and looked at again. In the last round the checker found all 3 mistakes we had planted                                                       |
| Two agents read six complete reports against the calculated facts     | Every sign, house, lord, point count and month was right. They found an empty chapter title, a sentence that contradicted itself and stiff Hindi. Corrected         |
| A program compares each number in a sentence with the findings        | Part of the tests                                                                                                                                                   |
| Groq, a second company, free                                          | 18 of 20 approved requests. All texts were read in their present words. 7 of 8 planted mistakes found. Its 7 remarks were looked at one by one and were no mistakes |

**What the readers criticise, and what stays:**

- "At least one of these planets ..." does not say which one. The line below lists the planets.
- "In short" speaks about the main period only, not about the shorter ones.
- The same advice for care can appear in more than one area.
- The report does not know the age of the reader, so it can speak of work to a retired person.

## Tests

26 December 2026, on Windows, with made-up births and simulated answers:

- `npm.cmd run check` passed: lint, types, 1,700 tests in 123 files, infrastructure plan, Function packaging, build, and 84 browser tests of the built app on a phone size, a desktop size and the local hosted sign-in.
- **Browser tests in development mode:** 39 passed on the phone size and 39 on the desktop size.
- Every case the task named has a test: missing and contradicting findings, rough and unknown time, withdrawn text, a setting changed after the order, a wrong checksum, a half-saved and a failed save, two workers, a new version without a call, a correction, a deleted order, a stranger, and a report that must be blocked.
- **One lost answer at each single write of a report** still ends with one report, every call made once and the money counted right.
- 72 orders from 12 made-up births, with an exact time and with 5 and 15 minutes either way, in both languages: 68 became complete reports without any blocking fault, and 4 stopped before any call because the rising sign is unsure. All 68 wait for a person: 66 because the test sets the clock time of the place by hand, which always asks for a look, and 2 because much is near a border.

## Appwrite

Steps A1 to A8 of the plan ran on `arthaveda-dev` on 26 December 2026, with `scripts/report-hosted.ts`.

| Step   | Result                                                                                                                                                                                                                                          |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1     | As expected: 582 entries approved, 8 older ones only checked by AI, 88 test orders                                                                                                                                                              |
| A2, A3 | The four tables are added. A second run changed nothing. Strangers can neither read nor list them                                                                                                                                               |
| A4     | All 8 checks passed: order to customer, the largest report (1.3 million characters when encrypted), a failed and a lost save, two workers, a changed report, two decisions at once, a new version without a call, a correction and the deletion |
| A5, A6 | All 1,557 test rows removed. Every count was the same as before                                                                                                                                                                                 |
| A7     | 187 texts added as **checked by AI**. A second import added none                                                                                                                                                                                |
| A8     | Form, call plan and report definition added as **in review**. **Nothing is published**                                                                                                                                                          |

**It took four runs.** In each of the first three, one connection to Appwrite broke at a bad moment, and one of the 8 checks failed: a different one each time. Every order stayed safe, but one cause was ours: when the answer was lost while the spending counter of a day was created, the order waited a minute instead of looking again. That is fixed. The other was the test tool, which now tries again as a person would. All test rows of these runs are removed. Together about 9,000 reads and 11,000 writes, more than planned, and about 5% of the free month.

One report takes about 160 reads, 100 writes and 35 seconds there with simulated answers. To undo A7 and A8: withdraw the texts and retire the definitions, or delete exactly these rows while nothing uses them.

## Who approved the texts

**The owner said yes on the word of AI.** On 26 December 2026 the owner got two complete samples, one in each language, and a page with all 38 new and 68 changed texts, and chose "Approve all": texts and samples, on the word of AI, publish nothing. The admin page asks "You confirm that you have read them in both languages". The owner had not said so. So "approved" here means "passed the AI checks", not "read by a person".

- **How:** the owner allowed opening the local admin page, and signed in with password and authenticator code. The assistant then clicked the approvals on `/admin/content`: 106 texts, 187 language versions.
- **Checked before:** the waiting texts were exactly the ones on the page the owner got. **Checked afterwards, read only:** the newest version of all 643 entries is approved, with exactly the words of `content/dhan-yog`. 8 older versions stay as history. **Nothing is published.**
- **Not approved:** the form, the call plan and the report definition are still "in review".
- **For these minutes only:** email and password sign-in was on, and a stranger could not create an account. The key had four permissions and ends by itself after 60 minutes. The page is stopped and sign-in is off again.
- **Seen again:** once the page said that it could not check the access, and showed nothing. Loading it again helped.

## What differs from the plan

- **Every version after the first waits for a person.** The plan only said so for the first 25 real orders. The security review showed why it is needed.
- "What this report cannot tell you" is a required chapter, so no product can leave it out.
- Rows of texts added on Appwrite: 187 instead of about 146, because two complete readings improved more words.
- The first Groq request only tested the connection and the planted mistakes together. 80 pairs were read instead of 74, some twice after corrections.
- The admin page about texts shows the set of one report at a time.
- The check of the configuration engine (`check-config`) places its test orders without a report now, because it tests settings only.
- `scripts/checkout-hosted.ts` places real test orders, and an order needs published definitions. So it cannot run on `arthaveda-dev` until a product version with definitions is published.

## Not proven

- That the interpretations are true, that customers like them, or that a report is worth ₹299. The final price is not set.
- That the Hindi sounds natural to everybody. A person you trust should read it before real customers do.
- Anything with real answers of AstrologyAPI. Their written answer about selling reports is still missing.
- Nothing is deployed. The two Functions on Appwrite are still the old ones.
- The clean-up by date does not run by itself.
