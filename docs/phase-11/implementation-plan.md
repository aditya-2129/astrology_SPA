# Phase 11 | Dhan Yog report definition | Implementation plan

Written 25 December 2026, on the basis of commit `29ce507`.

**Status: approved by the owner on 25 December 2026, with all nine recommendations and up to 20 free AI requests.** What is built and proven stands in the roadmap and the verification notes. A complete sample in English and Hindi exists as a page on the owner's computer (`dist/phase-11-sample-report.html`, not in Git).

**One approval covers:** building this on the computer with made-up births and simulated answers, the Appwrite development steps in [section 16](#16-appwrite-steps), up to 20 free Groq requests in [section 17](#17-free-ai-requests), and the merge once GitHub's checks pass and the security review has no open high or medium finding.

**It does not cover:** paid calls, unlocking real AstrologyAPI calls, AI writing for orders, accepting terms, approving or publishing content, the final price, deployment, lasting keys, deleting existing data, Phase 12 or later.

## 0. The answer in brief

- **Today an order can end as "ready" without any saved report.** The engine builds the chapters and then forgets them. This phase saves the report, and an order cannot move on without it.
- **"In short" is empty today.** It will answer the money question by counting the signs already in the report, with fixed sentences and without AI.
- **All planned chapters except Vastu can be supported honestly**, the five-year chapter only partly. Exact dates of events, amounts of money and "job or business?" cannot. The report says so itself.
- **A saved report is encrypted, in one database row**, written together with the order in one step. It is emptied with the birth details: 180 days after the order closes, at the latest 210 days after ordering.
- **Product, form, call plan and chapters become versioned definitions**, and an order keeps the versions it was placed with.
- **One report costs less than today:** four of the 13 paid answers are used by no rule. Without them a report costs at most ₹0.90 instead of ₹1.30.
- **No birth time, no order.** This stays.

## 1. What I checked

Measured on this computer with the real engine, today's 167 rules and simulated answers. Births are random and made up, in India, 1950 to 2007.

| Made-up births                          | Exact time (2,930) | Within 5 minutes (1,809) | Within 15 minutes (1,477) |
| --------------------------------------- | -----------------: | -----------------------: | ------------------------: |
| Orders refused, rising sign not certain |                 2% |                      10% |                       26% |
| Statements, typical                     |                 16 |                       13 |                        11 |
| Statements, eight of ten reports        |           12 to 20 |                  9 to 17 |                   8 to 14 |
| Fewest statements                       |                  7 |                        4 |                         4 |
| Words, typical, without tables          |              1,171 |                    1,085 |                       998 |
| Same main period named more than once   |                26% |                       1% |                  under 1% |

**Found on the way**

| Finding                                                                                                                                                                                                    | What the plan does                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `finalise` moves an order on and creates the delivery job without a saved report. `compose` does nothing                                                                                                   | [Section 6](#6-how-a-report-is-saved)    |
| In 29% of exact reports the chapter "Wealth combinations" has an introduction and nothing after it. The only combination found was told better in another chapter, and no sentence says so                 | One new sentence                         |
| No rule, chapter or table uses D2, D4, D10 or `bhavabala`. We would pay ₹0.40 a report for them                                                                                                            | New call plan without them               |
| No code reads `report.chapters`, `report.rules` or `delivery.policy.retentionDays`. The first still holds old chapter names, the last says 30 days                                                         | [Section 5](#5-definitions-and-versions) |
| Checkout and content admin name the content set `dhan-yog` in code                                                                                                                                         | Read from the definition                 |
| The text "both signs" says that the report does not weigh signs. With a summary this would be untrue                                                                                                       | New version of the text                  |
| On `arthaveda-dev`: 23 tables. `form_definitions`, `report_definitions`, `reports` and `report_reviews` **do not exist**. One made-up product is active, without any definition. Looked at read-only today | Migration `0012`                         |

**Not known:** how the report feels to a paying customer, whether the interpretation is "right" in any sense, and how real AstrologyAPI answers behave for many births. Everything above rests on simulated answers.

## 2. The product promise

**What we may say**, as a proposal for the owner. It is not the final sales text.

> **Dhan Yog report.** What classical texts say about money in your birth chart. You get: which of 14 traditional wealth combinations your chart has, the signs for earning, keeping money and home, your planetary periods in the next five years, and a clear summary. Every statement names the verse and the place in your chart it comes from. In English or Hindi.
>
> Astrology is a traditional belief, not a proven science. This report promises no money, no amounts and no dates. It is prepared by software. Its texts were written and checked by AI, not by an astrologer.

| May not be said                                       | Why                                                                                          |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Money, success or relief will come; "guaranteed"      | No evidence. Misleading advertising under the Consumer Protection Act 2019 (s. 2(28), s. 89) |
| "Accurate", "scientific", "proven"                    | The same                                                                                     |
| "By astrologers", "checked by experts"                | Not true                                                                                     |
| When exactly money comes, or how much                 | The report cannot say it                                                                     |
| That remedies change anything                         | No evidence. We sell none                                                                    |
| "Your chart has a Dhan Yog", before the calculation   | About one chart in ten has none from our list                                                |
| Struck prices never charged, countdowns, "only today" | False urgency is on the government's list of dark patterns                                   |

The second paragraph must stand next to the offer in the same language and in readable size. A disclaimer may not correct a claim that is wrong ([ASCI](https://www.ascionline.in/the-asci-code-guidelines/)).

**Needs a lawyer before real sales:** rule 4(1) of the [E-Commerce Rules 2020](https://taxguru.in/wp-content/uploads/2020/07/Consumer-Protection-E-Commerce-Rules-2020.pdf) says that an e-commerce entity shall be a company. Whether this applies to a small own website of one person, or was changed since, I could not settle. Also GST, refund wording, the sales page and state laws. AstrologyAPI's terms do not mention selling reports. Their written answer is still open.

## 3. Compared with what others sell

Public pages only, read on 25 December 2026. Nothing was bought or copied. **There is no legitimately obtained reference report**, so the roadmap item is answered with public descriptions.

| Seen on their pages                                                                                 | Price           | Length            |
| --------------------------------------------------------------------------------------------------- | --------------- | ----------------- |
| [AstroShubh Dhan Yog](https://astroshubh.com/landing/DhanYog)                                       | ₹299            | Not stated        |
| [AstroSage Raj Yoga](http://buy.astrosage.com/service/raj-yoga-report)                              | ₹399            | Not stated        |
| [AstroMedha Wealth Window](https://astromedha.in/reports/wealth)                                    | ₹599            | Not stated        |
| [AstroSight Wealth](https://astrosight.ai/lp/wealth-lifestyle)                                      | ₹999            | 32 pages          |
| [Astrotalk Dhan Yog Kundli](https://reports.astrotalk.com/products/dhan-yog-kundli), by astrologers | ₹1,299          | "Short"           |
| [ClickAstro Wealth](https://www.clickastro.com/wealth-horoscope)                                    | ₹1,768 with GST | 18 pages and more |

- **Seen:** nearly all offer wealth combinations, income, favourable times and remedies. Some promise dated windows, gems or money-back guarantees.
- **Assumed:** much of the length is tables and general text. We cannot know without buying.
- **Ours:** the sample has about 2,000 words with tables and sources, which I estimate at 8 to 11 pages. That is shorter than most.
- **Judgement:** enough for a low price, not for ₹999. The strong points are a clear answer, a source for every statement and honesty. More length without more verified rules would be filler.

**Price range I recommend: ₹199 to ₹399 including all taxes, and ₹299 as the first price.** The final price is decided later, before payments are built. The struck prices on those pages are the sellers' own claims.

## 4. Chapters

| #   | Chapter                          | Purpose                                  | Where it comes from                                                | When something is missing                                                  |
| --- | -------------------------------- | ---------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| 1   | Before you read                  | What it is, what it is not, who wrote it | Fixed texts                                                        | Required. Without it the order waits                                       |
| 2   | **In short** (moved up, rebuilt) | Answers the money question               | Counted from the certain statements below                          | Says "too little to say" for an area. Never left out                       |
| 3   | Your chart at a glance           | Planets and money houses                 | `planets`                                                          | Rough time: only signs that are certain                                    |
| 4   | Wealth combinations              | Which of the 14 are there                | `planets`, `shadbala`; 14 rules                                    | None found, told elsewhere, or not all checked: one sentence for each case |
| 5   | Strengths and points for care    | Ascendant, learning, fortune             | `planets`; 24 rules                                                | Left out if empty                                                          |
| 6   | Keeping money                    | Savings and spending                     | `planets`, `sarvashtak`; 27 rules                                  | Left out if empty, and named in the last chapter                           |
| 7   | Work and income                  | Tenth and eleventh house, kinds of work  | `planets`, `horo_chart/D9`, `shadbala`, `sarvashtak`; 49 rules     | The same. Career and business are **one** chapter                          |
| 8   | Home and vehicles                | Fourth house                             | `planets`, `horo_chart/D9`, `sarvashtak`; 22 rules                 | The same                                                                   |
| 9   | Your planetary periods           | Main periods in the next five years      | `major_vdasha`, `planets`; 25 rules                                | "None of our rules applies" or "could not be checked"                      |
| 10  | The next five years              | Shorter periods with months              | `sub_vdasha`; 6 rules                                              | Left out if the dates are not sure                                         |
| 11  | Traditional practices            | Three optional, free practices           | Fixed texts, the same for everybody                                | Left out if withdrawn                                                      |
| 12  | What this report does not tell   | Amounts, dates, investments, Vastu       | Fixed text, plus the names of the chapters left out for this chart | Required                                                                   |
| 13  | How this report was made         | Version, date, zodiac, sources           | Fixed text and versions                                            | Required                                                                   |

**Left out for good, in this product**

- **Vastu:** Brihat Samhita 53.118 puts the treasury in the north-west, Manasara 36 in the north, and we know nothing about the home.
- **A year-by-year forecast:** we have no transits or annual charts. The five-year chapter shows moods of periods, never events. The promise says "periods in the next five years", not "five-year forecast".
- **Job or own business, amounts, ages, investments, gems.** No rule can answer them.

**The same period only once.** Main and shorter periods get a heading with planet and months, and the statements stand below it. The dates leave the 31 period texts. If one statement fits several shorter periods, it is said once under all of them. Releases with the old texts still work: a text may have all date blanks or none.

## 5. Definitions and versions

Four things become rows with a version and a checksum, like texts today. A published version is never changed, only followed by a new one.

| Definition      | Table                | Holds                                                                                                                                                    |
| --------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Form            | `form_definitions`   | Which inputs are asked, which time precisions are allowed, the choices of the margin. Only fields our code knows                                         |
| Call plan       | `calculation_plans`  | Key and version of a plan in code, the limit in rupees. The row can lower a limit or switch off, never raise                                             |
| Report          | `report_definitions` | Content set, chapter keys and order, topics of each chapter, needed evidence, fewest statements, areas and limits of the summary, languages, review mode |
| Product version | `product_versions`   | Points to the three above. The fields exist and are empty today                                                                                          |

- **The order keeps all versions:** next to today's configuration and content release, the snapshot gets `definitions: { form, plan, report }`, each with ID, version and checksum. Old orders without them stay readable, and wait for a person if they are still open.
- **The order form, checkout, the engine and the content admin read the content set from the definition.** `DHAN_YOG_CONTENT` disappears from checkout. This closes finding 7 of the audit.
- **A product version without complete definitions cannot be ordered or published.**
- **Call plans:** the code keeps every published plan version, starting with version 4. An open order from before has no pinned plan and uses version 4. A pinned version the code does not know holds the order before the first call.
- **A second product** then needs new rules, texts and definitions, and possibly a call plan, but no new engine. A test proves it with a tiny made-up definition with three chapters. No second product is built.
- **`report.chapters` and `report.rules`** stay in the list of settings, because removing a key makes older configuration releases unreadable. They are marked "not used", and a test fails if product code reads them.
- **Rules of the language stay in code.** Definitions contain no formulas and nothing that runs.

**Languages:** English and Hindi. A definition lists them, and publishing checks that every needed text exists in each. An order never falls back to another language.

## 6. How a report is saved

**Decision: one encrypted field in the `reports` row, not a file.** The report, the order and the job can then be saved in one step, which Appwrite cannot do for a file and a row. The Function needs no new rights. The largest Hindi report of our 12 reference births has 76 KB, about 102,000 characters when encrypted. The field allows [4,194,303](https://appwrite.io/docs/products/databases/tables). Step A4 proves it on Appwrite with the largest one. The PDF of Phase 12 will be a private file.

```text
Report {
  schemaVersion, orderId, revision, language, createdAt, mode: "simulated" | "live"
  versions { interpretation, summary, engine, form, plan, report, content: { release, checksum } }
  time { precision, marginMinutes }
  chapters [ { key, title, state, reason, notes, statements, chart, houses, periods, practices } ]
    statement { id, chapter, certainty, stance, rule, text { key, version, checksum, words }, sources, evidence }
  summary { headline, areas [ { area, lean, helps [ids], limits [ids], neutral [ids], sentence } ], now, commonness }
  leftOut [ { rule, reason, missing } ]
  costs [ { slot, calls, micros } ], total
  checks [ { code, result } ]
}
```

| Row fields beside it                   | Meaning                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------- |
| `contentSealed` (new)                  | The report above, AES-256-GCM, bound to this table, row and field         |
| `contentChecksum`                      | A keyed digest, so nobody can guess a chart from it                       |
| `definitionId`, `birthProfileId` (new) | Which definition and which version of the birth details                   |
| `status`, `qualityJson`, `costMicros`  | State, codes of the checks, cost of this version in millionths of a rupee |
| `retainUntil`                          | Last day                                                                  |

**Never in a report:** name, phone, birth date, time, place or coordinates, the raw answers of AstrologyAPI, keys, notes of a person. The page adds name and birth details from their own row when it is opened. **Never in a log, error, job or activity entry:** any chapter, statement, rule name together with an order, or the count of signs. Allowed: order reference, revision, versions, codes, numbers of statements and bytes.

**Review decision:** its own row in `report_reviews`: which report, reason, decision, who, when, a code. A note is optional and refuses numbers, dates, links and emails, as today.

**States.** When a report is saved, the job is done, also if the report must be reviewed: then the order goes to `review_hold` without an open job. Two steps are new in the list of allowed changes: `review_hold` to `delivery_pending`, only through an approval that checks the report again, and `delivery_pending` to `queued`, only for a new version. Jobs for a new version get the revision in their key, and an open delivery job is cancelled in the same transaction.

**An order never counts as finished without a complete report**

1. `compose` builds the report and runs all checks. It reads its own encrypted result back and compares it before saving.
2. `finalise` writes in **one transaction**: the report, the order (`currentReportId`, new status), the job and, only for an approved report, the delivery job. If any part fails, nothing is saved.
3. The general "finish" refuses report jobs. There is no second way out.
4. Delivery looks again: does the current report exist, is it approved, does the checksum fit, is it the current revision, does it belong to the **current birth details**, and is no text in it withdrawn? If not, the order waits.
5. Every row has a fixed ID made from order and revision. Two workers cannot save two reports.

## 7. Making it again, and corrections

| Case                                                | What happens                                                                                                                                                                                                                 | New paid calls |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Worker stops before saving                          | The next one builds it from the saved answers and the pinned release                                                                                                                                                         | None           |
| Report opened or printed later                      | The saved report is used. It is never rebuilt for reading                                                                                                                                                                    | None           |
| Same order built again                              | Same words, same order, same counts. A test compares the whole content without the time stamps                                                                                                                               | None           |
| Release, settings or definitions changed since      | The order keeps its versions                                                                                                                                                                                                 | None           |
| Owner asks for a **new version with today's texts** | New revision with the texts and chapters published now, chosen by the owner and recorded. It frees orders that wait because a text was withdrawn. Refused if it would need an answer that is not saved                       | None           |
| Birth details corrected                             | New birth version, old details and answers emptied, new job, new calculation, new revision. The old revision becomes `superseded`. The owner can read it until deletion, with the note that the birth details were corrected | Up to ₹0.90    |

- **Until the order is completed, a correction is possible**, also while a report waits for review. Today this fails once the job has ended, so it is extended. If a correction arrives while the owner is deciding, the approval is refused, because the report no longer belongs to the current birth details.
- **Correcting a completed order is not in this phase.** It needs a second delivery and belongs to Phase 17. The saved revisions are ready for it. Until then there are only made-up orders.
- The cap of ₹3 counts all calculations of an order. The first and two corrections cost ₹2.70. A further one waits for a person.
- A correction still has no screen for customers. That belongs to Phases 17 and 18.

## 8. Who may open it, and for how long

| Who                            | May                                                                                    |
| ------------------------------ | -------------------------------------------------------------------------------------- |
| Customer with the order's link | Read the current, approved report on a page of their order. Not older or held versions |
| Signed-in customer             | The same for orders in their account                                                   |
| Owner with `reviews.read`      | Read any saved version. Birth details are not shown. Each opening is recorded          |
| Owner with `reviews.decide`    | Decide, with a fresh authenticator code                                                |
| Everybody else                 | The same answer as for an order that does not exist                                    |

Both capabilities exist today for the role `reviewer`, which nobody has. The code adds them to the role `owner`. The owner's account itself is not touched. New narrow identities in code: `report_writer` (engine), `report_reader` (one order), `report_review` (admin).

**How long: 180 days after the order closes, at the latest 210 days after ordering**, as approved on 24 December 2026. The 30 days are an old example value that no code reads. The example becomes 180, the number in `retention.ts` stays the only truth, and a test compares them. On `arthaveda-dev` the old 30 stays visible in the settings, marked "not used".

**Open orders end after 30 days**, as today, also when a report waits for review. The list of reports shows this date and puts orders with fewer than 7 days left first. Before real payments this rule needs a decision, together with refunds.

**After delivery** a report is not changed when a text is withdrawn later. The customer keeps what they received.

**Deletion:** `contentSealed`, checksum, quality codes and review notes are emptied and the status becomes `expired`, in the same step as the birth details. If a customer cancels, the report is emptied at once. Backups, if a later Appwrite plan makes them, are not covered by this.

## 9. The rules of the summary

**What it answers:** "What does my chart say about money: earning, keeping, home, and now?" It repeats and counts. It adds no fact about the chart.

**Counted**

- Only statements in this report that are certain. Statements "near a border" and neutral ones do not count.
- Each statement counts as one. We do not give weights: the old texts say that strength matters but give no number, and any weight would be invented.
- Statements of the same area and direction that rest on exactly the same findings count together as one.
- Period statements are not mixed in. They get their own line.

**Four areas:** work and income (chapter 7 and the eleventh lord) · keeping money (chapter 6 and the second lord) · home and vehicles (chapter 8) · you and your fortune (the rest).

| Helpful (h) and care (c)             | Result                        | Exact: earning | Exact: keeping |
| ------------------------------------ | ----------------------------- | -------------: | -------------: |
| Fewer than two signs                 | Too little to say             |             3% |            17% |
| c is higher                          | More asks for care than helps |             3% |            15% |
| Equal                                | Both sides are even           |             6% |            20% |
| h is at least 3 higher and 3 times c | Clearly more helps            |            58% |            10% |
| h is higher, but less than that      | Somewhat more helps           |            30% |            39% |

**The old texts are generous about earning: 88% of charts lean to the helpful side.** Hiding this would flatter customers. So a helpful result that more than half of the made-up charts share is followed by the share itself: "We made charts for invented births to compare, and in about nine of ten the helpful points were ahead here. So read it as a good base, not as something special." The shares are measured by a script and stored with the definition. For a difficult result we do not say how rare it is, because that would frighten.

**The headline** compares earning with keeping, in eight fixed sentences:

| Situation                                 | English (draft)                                                                   | Exact |
| ----------------------------------------- | --------------------------------------------------------------------------------- | ----: |
| Both helpful                              | Your chart has helpful signs both for earning and for keeping money.              |   44% |
| Earning helpful, keeping even or for care | The signs for earning in your chart are clearer than the signs for keeping money. |   31% |
| Earning helpful, too little on keeping    | There are helpful signs for earning. About keeping money we can say little.       |   14% |
| Keeping helpful, earning even or for care | The signs for keeping money in your chart are clearer than the signs for earning. |    4% |
| Keeping helpful, too little on earning    | There are helpful signs for keeping money. About earning we can say little.       |    1% |
| Neither helpful, one or both for care     | Your chart asks for some care with money. That is a reason to plan, not to worry. |    2% |
| Neither helpful, none for care            | Helpful and difficult signs about money are even in your chart.                   |    3% |
| Too little on both                        | Your chart says little about money by our rules. That is neither good nor bad.    |    1% |

- **Opposites** stay visible: both counts stand beside every result, and both statements stay in their chapters.
- **Now:** the main period of today with its months, how many helpful, difficult and neutral points the report has about it, and that the texts differ where they do. No verdict from one or two points. If a date is not sure: "Your birth time does not let us say this."
- **Wealth combinations:** how many of the 14 were found, in one line.
- **Where to read more:** each area names the chapters that hold its counted points, because a point about savings can stand in "Strengths and points for care".
- **Always below:** how we count and what is left out of the count, that this is our own simple method and no rule of the old texts, that it does not measure money and is no forecast.
- **It really differs:** 1,473 made-up births gave 286 different summaries, the most common one for 3%.
- **Stored** in the report: the IDs behind every number. A check recounts them before saving.

**Limits.** Counting treats a weak and a strong sign alike. The 14 combinations are rare and count like common signs. It is a readable summary, not a judgement, and it says so.

## 10. Exact, rough and unknown time

| Customer says          | Gets                                                                                                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exact                  | The full report. If one minute decides the rising sign, no order (2%)                                                                                            |
| Within 5 to 60 minutes | A shorter report if the rising sign is certain, with the note about rough time. No strengths, often no periods. Refused: 10% at 5 minutes, 26% at 15; most at 60 |
| Unknown                | **No order, nothing charged.** The form says why and suggests birth papers. An order that got through is held before the first paid call                         |

One competitor reads the Moon chart when the time is unknown. That would be another product with other rules. Our rules about houses would be wrong for it, so I do not recommend it now.

The customer sees before ordering that a rough time gives a shorter report. The price question for rough times is left for the final price.

## 11. Cost of one report

List price ₹0.10 a call, without GST. If 18% is added, multiply by 1.18.

| Case                                   | Calls today |    Cost today | Calls new |      Cost new |
| -------------------------------------- | ----------: | ------------: | --------: | ------------: |
| Exact, two main periods in five years  |          13 |         ₹1.30 |         9 |     **₹0.90** |
| Exact, one main period                 |          12 |         ₹1.20 |         8 |         ₹0.80 |
| Rough                                  |     8 to 11 | ₹0.80 to 1.10 |    5 to 8 | ₹0.50 to 0.80 |
| Unknown, or held before the first call |           0 |            ₹0 |         0 |            ₹0 |
| Made again, opened, reviewed           |           0 |            ₹0 |         0 |            ₹0 |

**Hard maximum: ₹3 an order**, ₹50 a day, ₹500 a month, all unchanged. A new test fails if a call is bought that no rule, table or check of the definition uses, or if a rule needs an answer that is not bought. The saved cost comes from the counted calls, not from an estimate. Payment fees, WhatsApp and hosting come later and are not included. No AI costs, because reports use no AI.

Call plan version 4 leaves out `horo_chart/D2`, `D4`, `D10` and `bhavabala`. This is more than a shorter list: the calculation expects these results today. They get their own reason `not_bought`, the result format gets version 2, and tests cover both. If later rules need one, a new plan version brings it back.

## 12. Checks, review and the admin page

| Blocks: the order waits, no delivery is possible, approval is not offered                   | Goes to the owner: may be approved                              |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| A required chapter or text is missing, or a text is in the wrong language                   | Fewer than 7 statements (exact) or 4 (rough)                    |
| A checksum of report, text, rule, release or definition does not fit                        | More than 3 statements near a border                            |
| A statement without evidence or source, or evidence that is not in the result               | More than half of the chapters left out                         |
| A number in the summary differs from the recount                                            | A birth offset that a person confirmed                          |
| A blocked word, an unfilled blank, a name or birth detail in the content                    | A new version after a correction of a completed order           |
| Statements that claim opposite facts, or a withdrawn text                                   | "All reports": the first reports of a new definition, if set so |
| The same statement or the same period heading twice, or a chapter with only an introduction |                                                                 |
| Costs that do not fit the counted calls, or an unsettled paid call                          |                                                                 |
| The report belongs to replaced birth details                                                |                                                                 |
| The calculation is not from the allowed source (`simulated` for made-up orders)             |                                                                 |

**Review mode** is part of the report definition: `problems` (recommended for test orders) or `all`. **For the first real orders I recommend `all`**, until the owner has seen 25 reports. That is decided before the launch.

**Admin → Reports**

| Part               | Phone                                                        | Desktop                                                |
| ------------------ | ------------------------------------------------------------ | ------------------------------------------------------ |
| List               | Cards: order reference, reason in plain words, waiting since | Table with the same, waiting ones first                |
| Report             | One column as the customer sees it, reasons at the top       | Report left, reasons, versions, cost and history right |
| Behind a statement | Folds open: verse, place in the chart, rule and version      | The same                                               |
| Buttons            | Fixed at the bottom, at least 48 px                          | At the top right                                       |

| Decision                           | Effect                                                                                  | Asks first                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| **Approve report**                 | Report approved, order ready for delivery, one transaction                              | "Approve this report? The customer can then get it."                            |
| **New version with today's texts** | New version from the saved answers with today's published texts. No paid call           | "Make a new version with today's texts? The present one is kept. No new costs." |
| **Do not send**                    | Report rejected. The order waits until its 30 days end. Refunds belong to a later phase | "Keep this report back? The order closes on [date] if nothing else happens."    |

If two people decide at once, the first one counts and the second sees the new state. A blocked report shows its reason and only the last two buttons. Empty list: "No report is waiting for you."

## 13. Texts

| Texts                                                                                                                                                                                                                           | Each language | Source                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------: | -------------------------------------------------------------------------------------------- |
| **New for the summary:** 8 headlines, 5 results, 1 "most charts", 2 for the present period, 2 for the combinations, 1 "how we count", names of the areas                                                                        |            20 | None about astrology. They describe our own count                                            |
| **New for the report:** told elsewhere, how many combinations were checked, no rule for the other shorter periods, what the report does not tell, how it was made, two terms explained, two titles, labels, what Dhan Yog means |            11 | Own description. Point count: BPHS, chapters on Ashtakavarga, to be read again in the source |
| **Changed:** 31 period texts without dates                                                                                                                                                                                      |            31 | The same verses as today                                                                     |
| **Changed:** "both signs"                                                                                                                                                                                                       |             1 | The same                                                                                     |
| **Changed because hard to read:** nine texts of the first set, below                                                                                                                                                            |             9 | The same verses as today                                                                     |
| **Only the Hindi:** `place.twelfth_in_first`, `frame.open_wealth_combinations` sound stiff                                                                                                                                      |             2 | The same                                                                                     |
| **Together**                                                                                                                                                                                                                    |        **74** | 146 entries: 72 in English, 74 in Hindi                                                      |

**Hard to read in the first set** (sentences of 26 to 37 words, or unexplained expressions): `dhan.lakshmi`, `dhan.five_eleven`, `keep.points`, `dhan.durudhura`, `work.tenth_lord_strong`, `dhan.own_ascendant`, `dhan.sunapha`, `dhan.eleventh_lord_placed`, `home.fourth_lord_dignity`. `period.eleventh` is long too and is among the 31. "At ease by its sign" becomes "stands in a sign that suits it".

**How they are checked:** the automatic checks for blocked words, blanks and length · an agent that did not write them compares each changed text with its old version and verse · another compares Hindi with English · planted mistakes measure both · Groq's model as a different maker's reader, if approved · corrected texts are checked again · then **Checked by AI**. After that I explain them and ask. Without the owner's yes nothing is approved, and the old texts stay in use.

**What this cannot prove:** that a person finds the Hindi natural, or that an astrologer agrees. Only AI has read the texts.

## 14. Samples and proof

**Fixtures, English and Hindi:** the 12 reference births with exact time, the same with 5 and 15 minutes where allowed, and seven chosen cases: no combination, a combination told elsewhere, more care than help, too little to say in an area, a planet with opposite verses, two main periods in five years, the longest report. **Unknown time** has no report to show. Its sample is the message on the order form in both languages, and a test proves that no order, no call and no report comes out.

**Do reports really differ?** Measured today: 2,930 exact births gave 2,916 different sets of statements. Two random reports share about one statement in five, and 95 of 100 pairs share at most two in five. Some statements are common: one about shorter periods is in 62% of reports. The test after the build repeats this on 3,000 births and fails if two reports with different charts are the same or if a typical pair shares more than 35%.

**Reading complete reports:** an agent that wrote none of it reads six complete reports in both languages from start to end, as a customer, and compares every number with the findings. It is not told earlier results. **It cannot prove** that customers like it, that they understand it, or that the statements are true.

**The first sample was already read by a separate agent.** It found that the summary sounded kinder about the present period than the texts allow, that counts did not match the chapters where the points stand, and unclear sentences in both languages. The rules in section 9 and the sample were corrected.

**Exit check:** I show one complete sample in each language from the finished engine, and the owner approves or refuses it. The box in the roadmap is ticked only after that. A test shows that making it again keeps all versions and sends no call.

## 15. Threats, tables and access

| Threat                                         | Protection and test                                                                      |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------- |
| A stranger guesses a link or a report ID       | The order's secret or account decides, never the ID. Same answer as for a missing order  |
| An older or held version is opened             | The reader gives only the current, approved one                                          |
| Somebody with database access changes a report | Encryption notices changed or moved content. The checksum is keyed                       |
| Half-saved report, failed save, two workers    | One transaction, fixed row IDs, the check of the lease                                   |
| Order finished without a report                | Only one way out, and delivery looks again                                               |
| A report leaks through logs or errors          | Codes only. Tests search logs and rows for the made-up birth and for words of the report |
| Text in a report runs as code in the browser   | Plain text only, no HTML from content. Tested with hostile text                          |
| Admin decides without permission or twice      | Capability, fresh code, `rev` and activity entry in the same transaction                 |
| A changed setting rewrites a running order     | Versions and checksums in the order                                                      |
| A report survives the deletion                 | Same step as the birth details, for cancelled, closed, late and corrected orders         |
| A definition holds something dangerous or huge | Closed lists, size limits, checksum, a person publishes                                  |
| A chart shows nearly the birth date and time   | A report is treated like birth details: encrypted, narrow access, same deletion          |
| Approval meets a correction                    | The approval checks the birth version in the same transaction                            |
| Making again causes costs                      | The builder has no sender at all. Tests count zero calls                                 |

**Tables (migration `0012`):** `form_definitions`, `report_definitions`, `reports`, `report_reviews`. They were designed in Phase 02 and exist nowhere, so `reports` gets its three new fields before it is created. The tables `orders`, `jobs` and all others keep their fields. Only the allowed changes of state grow ([section 6](#6-how-a-report-is-saved)). **No new environment variable, no new key:** the present customer data key and lookup key are used. Known limit since Phase 05: one key opens names, birth details, answers and now reports.

**Appwrite Free plan:** 23 tables become 27. A report adds a handful of reads and writes, measured in the build. 1,000 of the largest reports would take about 100 MB of the 2 GB.

## 16. Appwrite steps

Only on `arthaveda-dev`, only after the local stages pass, with the `dev` key through `node --env-file=.env.local`. No value is shown. **One approval covers A1 to A8.**

| #   | Step                                                                                                                                                                                                                      | Changes                  | Undo                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------ |
| A1  | Read only: structure and row counts. Stop at any difference                                                                                                                                                               | None                     | Not needed                                                         |
| A2  | Apply migration `0012`: four empty tables, their fields and indexes, and its line in the list. Run it again: no change                                                                                                    | 4 tables                 | They can stay empty and unused. Deleting them needs a separate yes |
| A3  | Without a key: reading and listing the four tables must be refused                                                                                                                                                        | None                     | Not needed                                                         |
| A4  | Made-up definitions, a made-up product version and made-up orders dated 2090 with throwaway keys: save, largest report, failed save, two workers, wrong checksum, hold, approve, make again, correction, delete, stranger | Test rows and counters   | A5                                                                 |
| A5  | Delete exactly the rows that A4 noted                                                                                                                                                                                     | Test rows gone           | Cannot be undone. Only rows this run created                       |
| A6  | Compare all row counts with A1                                                                                                                                                                                            | None                     | Not needed                                                         |
| A7  | Import the new and changed texts as **Checked by AI**                                                                                                                                                                     | About 146 rows that stay | Withdraw, or delete exactly these rows while no release uses them  |
| A8  | Import the form, plan and report definition as **in review**. Nothing is published                                                                                                                                        | 3 rows that stay         | Retire, or delete exactly these rows while no product uses them    |

Activity entries stay. Expected use, estimated from Phase 09: about 3,000 reads and 2,500 writes. **Not touched:** owner, authenticator, sign-in, keys, Functions, active configuration, the 88 test orders and other existing rows. After A7 I ask separately whether the texts may be approved.

## 17. Free AI requests

Useful, but not necessary: the only reader from a different maker. In the second set it found 7 of 8 planted mistakes.

| Provider and model         | Purpose                                                | Content                 |   Most |
| -------------------------- | ------------------------------------------------------ | ----------------------- | -----: |
| Groq `openai/gpt-oss-120b` | Compare all 74 pairs of English and Hindi, 8 at a time | General texts, no chart |     10 |
| The same                   | Pairs with planted mistakes                            | Made-up                 |      2 |
| The same                   | Corrected texts once more, and lost answers            | General texts           |      8 |
| **Together**               |                                                        |                         | **20** |

**Zero cost:** the account is on the Free plan without payment details. Every answer is checked for signs of billing, and the first sign stops everything. A new list with numbered places in `~/.arthaveda` makes request 21 impossible. The old lists and files stay. No chart, order, sample or birth is sent. Gemini is not used.

## 18. Tests

Asked for by the owner, each with at least one automatic test: missing evidence · contradicting findings · rough and unknown time · withdrawn text · a setting changed after the order · wrong checksum · half-saved report · failed save · two workers · made again without a new call · a correction, also during review and against an approval · a deleted order · a stranger · a report that must be blocked.

Also: the summary at every limit (equal, one apart, three apart, none) · each headline and result in both languages · every chapter in every state, none empty · the old release with dates still reads · an order placed before this phase · a definition with a missing language, unknown chapter or chapter twice · a tiny second definition through the same engine · hostile text on the page · no birth detail in rows, logs or errors · admin page on phone and desktop with keyboard, focus, 200% size and both languages.

At the end `npm.cmd run check` and the browser tests in development mode, once, not beside another full run.

## 19. Stages

| #   | Stage                                                                                  | After | Who                                                 |
| --- | -------------------------------------------------------------------------------------- | ----- | --------------------------------------------------- |
| 1   | Schemas: report, definitions, snapshot, states. Migration `0012`. Access rules         | -     | Main model                                          |
| 2   | Engine: summary, grouped periods, empty chapters, checks, call plan 4                  | 1     | Main model                                          |
| 3   | New and changed texts in both languages                                                | 1     | Main model writes, beside stage 2                   |
| 4   | Saving: `compose`, `finalise`, review, corrections, deletion, delivery guard           | 1, 2  | Main model                                          |
| 5   | Definitions in form, checkout and content admin                                        | 1     | Sonnet agent, beside stage 4, other files           |
| 6   | Report page for customer and admin, list, decisions                                    | 4     | Sonnet agent for the screens, main model for access |
| 7   | Samples and the 3,000 births                                                           | 2, 3  | Haiku or Sonnet agent                               |
| 8   | Checks at the same time: verses and meaning · Hindi · six complete reports · Groq list | 3, 7  | Separate Sonnet agents that wrote nothing           |
| 9   | Independent security review and a second look at the fixes                             | 4, 6  | One agent on the main model                         |
| 10  | Appwrite A1 to A8, full checks, documents, pull request                                | all   | Main model                                          |

A local commit after each stage. No two agents write the same file, and only one full test run at a time.

## 20. Roadmap checklist

| Roadmap item                                                                | Where                                                                            | Proof                                                 |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Reference reports, observed against inferred, original copy                 | [3](#3-compared-with-what-others-sell), [4](#4-chapters). None bought, own words | This document                                         |
| Product, form, plan, evidence, release, order, languages through the engine | [5](#5-definitions-and-versions)                                                 | Tests, tiny second definition                         |
| Introduction to income chapters                                             | [4](#4-chapters), [9](#9-the-rules-of-the-summary)                               | Fixtures                                              |
| Career to summary chapters                                                  | [4](#4-chapters). Career and business joined, Vastu left out                     | Fixtures                                              |
| Map every chapter, mark unsupported timelines, revise the promise           | [2](#2-the-product-promise), [4](#4-chapters)                                    | Test: every needed answer is bought and used          |
| Fixtures in both languages for exact, rough and unknown, differences        | [14](#14-samples-and-proof)                                                      | 3,000 births, six reports read                        |
| Save report, evidence, cost and decision, block delivery                    | [6](#6-how-a-report-is-saved), [12](#12-checks-review-and-the-admin-page)        | Tests, Appwrite A4                                    |
| **Exit check**                                                              | [14](#14-samples-and-proof), [7](#7-making-it-again-and-corrections)             | The owner's yes to both samples, test with zero calls |

## 21. Owner decisions

| #   | Question                             | Recommendation                                                                    |
| --- | ------------------------------------ | --------------------------------------------------------------------------------- |
| 1   | May we use the promise in section 2? | Yes, as the direction. The final words come with the sales page and a lawyer      |
| 2   | Price range                          | ₹199 to ₹399 with taxes, ₹299 as the first price. Final price later               |
| 3   | Chapters                             | As in section 4: "In short" near the top, Vastu out, career and business together |
| 4   | Summary by counting, without AI      | Yes, with the open sentence about how we count                                    |
| 5   | No birth time                        | Still no order                                                                    |
| 6   | Which reports does the owner read?   | Only those with a problem for test orders. The first 25 real ones all             |
| 7   | How long is a report kept?           | Like the birth details: 180 days after closing, at most 210 after ordering        |
| 8   | Four unused paid answers             | Stop buying them                                                                  |
| 9   | 20 free Groq requests                | Yes                                                                               |

## 22. Not in this phase

PDF and Typst (12) · AI writing for orders · real AstrologyAPI calls · payment, price, invoices and refunds · sales page · WhatsApp delivery, corrections of completed orders and screens for corrections · order screens for the admin beyond reports · new rules · a second product · Vastu, transits, annual charts, Moon-only reports · publishing for real customers · updating the Functions on Appwrite.
