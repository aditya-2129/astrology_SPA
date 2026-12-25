# Phase 09 | Verification

**Status, 25 December 2026: built and checked with made-up births, simulated answers and test content, on this computer and on `arthaveda-dev`. The content was written and checked by AI only. No human expert has read it. All 55 texts are approved on the word of AI, nothing is published, and a report for real customers is not possible yet. No paid call was made.**

## Final local run

`npm.cmd run check` on Windows, Node 24.15.0: exit 0, on the final code. Afterwards only documents changed.

| Part                                                                   | Result                                             |
| ---------------------------------------------------------------------- | -------------------------------------------------- |
| Unit and integration tests                                             | 1,467 passed in 108 files                          |
| Production browser tests                                               | 64 passed                                          |
| Browser tests in development mode                                      | 29 on a phone size and 29 on a desktop size passed |
| ESLint, Prettier, route types, both TypeScript projects                | Passed                                             |
| Mock infrastructure plan, Function packaging, guarded production build | Passed                                             |

## Checklist

| Roadmap item               | Result                                                                                                                                                                                                                                                                                              |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider texts first       | **Not used, because reuse is not permitted as far as we know.** AstrologyAPI has not answered whether we may sell reports made from their data. So all meanings are our own, from classical Sanskrit verses. Each customer question is mapped to its findings in [the plan](implementation-plan.md) |
| Gaps                       | Recorded [below](#gaps). Where nothing is supported, the report says so or leaves the chapter out                                                                                                                                                                                                   |
| Rule language              | Ten kinds of tests, combined with all, any and not. Size, depth and steps are limited. A special rule can take the place of a general one. Two rules that disagree must say how they fit, or the release is refused                                                                                 |
| Evidence, status, release  | Every statement carries rule, verse, text, findings, their source and the release. Texts have a language, a version, a checksum and a status: draft, checked by AI, approved, withdrawn                                                                                                             |
| Glossary, remedies, claims | [Glossary](first-content.md#8-glossary) of 24 terms. Three free, optional practices. A list refuses promises, pressure, fear, medical, legal and money advice and purchases, in both languages                                                                                                      |
| Missing and conflicting    | Missing or uncertain means "unknown", never "no". Orders wait for a person when a text is missing, withdrawn or refused, when statements conflict, or when nothing can be said                                                                                                                      |
| **Exit check**             | Sample statements traced back [below](#traced-statements). Contradictions, unpublished content, missing data and blocked recommendations are [tested](#cases-tested)                                                                                                                                |

After the three corrections of the second check, the full check ran again on the same day: 1,468 unit and integration tests and 64 production browser tests passed.

## Who checked the content

**Only AI. No astrologer, translator or lawyer has read the rules, the texts or the Hindi.** The rules and texts were written by AI, checked against the Sanskrit by other AI agents, corrected, and checked again. All 141 rules and texts passed in the end. The record of each check is in `content/dhan-yog/checks.json`, bound to the exact words. [What was found](first-content.md#10-what-the-separate-check-found).

**A second check by five more AI agents** on 25 December 2026 passed 52 of 55 texts. Three were corrected ([what was found](first-content.md#10-what-the-separate-check-found)).

**How the approval was made.** The owner does not know astrology and handed the decision to AI. All 55 were then approved on `/admin/content` through the owner's account: the owner signed in, typed the authenticator code and approved the first 13, and the assistant clicked the others, the three corrected ones last. The page says "You confirm that you have read them in both languages". The owner had **not** read them and agreed to the click knowing that. So "approved" here means "passed two AI checks", not "read by a person".

The corrections were added to `arthaveda-dev` as 8 new versions (2 rules, 3 English and 3 Hindi texts). No older row changed. Afterwards the newest version of all 141 rules and texts was approved and equal to the files in `content/dhan-yog`. The 8 replaced versions stay as history.

**Nothing is published.** Even a published release is marked `test`, and real customers cannot get it.

## How much a report says

Measured with a second, separately written program on 10,000 made-up births in India between 1950 and 2007.

|                                | Exact time | Rough time |
| ------------------------------ | ---------: | ---------: |
| Statements in a typical report |          4 |          3 |
| Eight of ten reports have      |     2 to 5 |     2 to 5 |

- **A statement about a planetary period stands in about 25 of 100 reports.** The plan said 68. The difference came from the separate check: the verses speak of main periods only, so shorter ones no longer count. The calendar of the next five years still shows all of them.
- About 7 of 100 have none of our wealth combinations. The report says so plainly.
- **This is too little for a report that somebody pays for.** A second set of rules is planned before the launch.

## Traced statements

From `node scripts/trace-statements.ts --birth R1`, a made-up birth with simulated answers:

| Statement                                                                                | Rule                       | Verse                               | Findings                                                                                  | Saved answer            |
| ---------------------------------------------------------------------------------------- | -------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------- |
| "The lord of your eleventh house, the house of gains, is in a weak position."            | `care.eleventh_lord_weak`  | BPHS 22.11                          | Ascendant Scorpio. Mercury, lord of the 11th house, in the 6th. The Sun in the same house | `planets`               |
| "The lord of your second house stands in the eighth house. ... So we draw no conclusion" | `care.second_lord_eighth`  | BPHS 13.2 and 24.20, which disagree | Ascendant Scorpio. Jupiter in the 8th house                                               | `planets`               |
| "... your house of gains has more points than your houses of work and of spending"       | `keep.points`              | Phaladeepika 24.38, BPHS 72.7-8     | Virgo 35, Leo 30, Libra 21, Scorpio 34 points                                             | `planets`, `sarvashtak` |
| "The lord of your fourth house, the house of home, is at ease ..."                       | `home.fourth_lord_dignity` | BPHS 15.3                           | Saturn in Capricorn, its own sign                                                         | `planets`               |

All twelve made-up births were traced: 47 statements, each with its rule, verse, findings and saved answers. A test repeats this in both languages.

## Cases tested

| Asked for                    | Where                                                                                                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contradicting findings       | Helping and difficult signs together get a sentence about both. Undeclared opposites are refused. `interpretation`, `content-rules`                                                   |
| Missing and uncertain        | Findings taken away one by one and at random: no statement may appear that needed one. `interpretation`                                                                               |
| Rough times, borders         | All margins. A planet on a border gets a note or no statement. An exact time with the rising sign on a border is refused on the order form. `interpretation-engine`, `checkout-birth` |
| Two rules that disagree      | One takes the place of the other, both with a note, or the uncertain one steps back. `interpretation`                                                                                 |
| Unpublished, withdrawn       | Held before anything is paid. Looked at once more just before use. `interpretation-engine`                                                                                            |
| Missing language             | Never replaced by another language. The order waits. `interpretation-engine`                                                                                                          |
| Blocked statements, remedies | Refused when read from the files, and once more in the finished sentence. `content-rules`                                                                                             |
| Harmful or endless rules     | Depth, size, circles, names such as `__proto__`, too many steps. `content-rules`                                                                                                      |
| Two people publishing        | One wins, the other is told. A repeated click publishes once. `content`, `admin-content`                                                                                              |

## Appwrite results

Steps A1 to A8 on `arthaveda-dev`, 25 December 2026, with `scripts/content-hosted.ts`. Made-up births, made-up set names and simulated answers.

| Step   | Result                                                                                                 |
| ------ | ------------------------------------------------------------------------------------------------------ |
| A1, A2 | Only the two new tables were missing. Added once; a second time changes nothing. 362 parts match       |
| A3     | Without a key, both tables and the settings can neither be read nor listed                             |
| A4, A5 | 10 of 10 checks passed, below                                                                          |
| A6     | All 806 noted rows removed, none left                                                                  |
| A7     | Every count, the one user and the one admin are the same as before                                     |
| A8     | 141 rows added as "checked by AI". A second import added none. **Nothing approved, nothing published** |

| ID  | Checked                                                        | Result |
| --- | -------------------------------------------------------------- | ------ |
| K1  | The whole set, read back: every word, both languages           | Pass   |
| K2  | Publish, replace, go back, withdraw                            | Pass   |
| K3  | Two people publish at the same moment: one wins                | Pass   |
| K4  | A changed release is noticed before anything is paid           | Pass   |
| K5  | An exact time: statements from the release, nothing readable   | Pass   |
| K6  | A rough time still gives a report                              | Pass   |
| K7  | A rising sign on a border waits, and nothing is paid           | Pass   |
| K8  | A release that does not exist, and a missing language          | Pass   |
| K9  | A withdrawn text that every report needs stops a waiting order | Pass   |
| K10 | Two workers at the same moment: one report, every call once    | Pass   |

**It took three runs and found a real mistake.** The first two stopped at the first approval and removed their rows. An approval read each text with a request of its own, up to 45 at the same moment, and Appwrite dropped connections. Three small extra tries with made-up content on the project showed the cause, and their rows were removed as well. Now one request for each table is enough. On the way, two weaknesses were fixed: an import did not recover from a lost answer, and dates from Appwrite were compared in another form than ours, so a saved approval could have been reported as unclear. All three have tests.

The last run used about 3,000 reads and 1,500 writes, without A8 and the clean-up. The product counted 5 store errors. Their kind was not recorded; K3 and K10 cause refused writes on purpose.

## Gaps

- **Not in the report at all:** Vastu, transits, annual charts, Doshas, the choice between a job and a business, ages, amounts, and anything about the customer's home.
- **Thin:** work and income has two rules, home and vehicles has two.
- **Next five years:** a calendar of periods, no prediction.
- **Sources:** most rules rest on one text (BPHS), whose age scholars doubt. No printed edition was compared.
- **Real charts:** the rules were tested with made-up and simulated charts only.

## Differences from the plan

- The rule language has ten tests, not eleven. A test for "two lords in each other's houses" was not needed. Groups of planets were added.
- 141 rows of content instead of about 120, because the chapter titles and one more sentence are texts too.
- Period statements for main periods only, see [above](#how-much-a-report-says).
- The pin on an order also names the set of content. Made-up orders from before the first release still finish, without statements.
- An order whose rising sign stands on a border is refused also when the clock of that day is unsure.
- No new font package. The present font already has the Hindi letters.
- One more identity than planned: `content_impact`, which only counts waiting orders. New reasons to wait: `answer_missing` and `content_refused`.
- No order is accepted while a text that every report needs is withdrawn (from the security review).

## Not done

- Nothing is published or deployed.
- No person has read the content. A person the owner trusts should read the Hindi before real customers do.
- The report itself, as a page or a PDF, does not exist yet. This phase ends with checked statements.
- AstrologyAPI's written answer about selling reports is still missing. Real calls stay locked.
- Real WhatsApp sign-in stays off and untested.

Open risks: [security review](security-review.md#open).
