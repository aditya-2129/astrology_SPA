# Second set | Verification

**Status, 25 December 2026: built and checked with made-up births.** The report grew from about 3 statements to about 16. All new and corrected rules and texts were written by AI and checked by other AI agents. **No astrologer, translator or other person has read them. They are not approved and nothing is published.** [Plan](implementation-plan.md) · [Rules and verses](rules.md) · [Security review](security-review.md)

## What was built

- **136 new rules with their texts** in English and Hindi, and new versions of `period.second` and `period.eleventh`. Together 167 rules and 200 texts in each language.
- **The table "Your money houses"**, opening sentences for seven chapters, a kind-of-work statement and the shorter periods of the next five years.
- **Opposites cancel** (BPHS 24.146-147), with one sentence in the report that says so.
- No new table, field, key, migration or cost.

## How long a report is now

The real engine on 5,000 made-up births with an exact time. The strength of planets is missing there, so a real report can have slightly more.

|                                           | First set | Both sets |
| ----------------------------------------- | --------: | --------: |
| Statements in a typical report            |         3 |    **16** |
| Eight of ten reports                      |    2 to 5 |  12 to 20 |
| Shortest report                           |         0 |         6 |
| Longest report                            |         - |        28 |
| Words with notes, English (typical)       | about 140 |     1,079 |
| Words with notes, Hindi (typical)         |         - |     1,120 |
| Reports with a statement on work          |        8% |      100% |
| Reports with a statement on home          |         - |       96% |
| Reports with a wealth combination         |         - |       63% |
| Reports with a statement on a main period |       25% |       65% |
| Reports where something cancels           |         - |       34% |
| Chapters that reach the limit of 8        |         - |        1% |

About 67% of the statements are helpful, 22% need care and 11% are both or open.

**One in three charts has results that cancel.** The plan expected about 15% and said that it could rise. The 48 further verses made the difference.

## Checks of the texts

| Round | Who                                                                   | Read         | Failed |
| ----- | --------------------------------------------------------------------- | ------------ | -----: |
| 1     | Five separate AI agents: rule against Sanskrit, English, Hindi, tone  | 148 entries  |     37 |
| 2     | A new agent                                                           | 45 corrected |     13 |
| 3     | A new agent                                                           | 15 corrected |      1 |
| 4     | A new agent, after three complete reports were read from start to end | 50 reworded  |      0 |

- **No rule had a wrong condition.** One tone was wrong (`period.eleventh`). Most mistakes were words that said more or less than the verse, and Hindi that was stiff or meant something else.
- **A gap in the first set is closed:** `period.second` named only the pleasant verse. Now it says that the texts differ.
- **An agent read three complete reports in both languages.** It found a frightening sentence about a period of 19 years, a Hindi phrase that hinted at marriage, and unclear sentences about shorter periods and the kind of work. These are corrected.

**What that reader still criticises, and what stays:**

- The report lists what the verses say and does not weigh it. It gives no answer to "so what does my chart say about money?". The summary chapter belongs to Phase 11.
- Sentences of the first set that you approved are partly hard to read, such as the one about points of three houses and "is at ease, by its sign". They were not changed, because that was not in the plan.
- "Point count (Ashtakavarga)" is used without a longer explanation.

## Reading by a second company

Groq's free model `openai/gpt-oss-120b` compared English with Hindi. It got general texts only: no birth, chart, order or customer. **30 of the 40 approved requests are used, and all were answered.**

| Requests | What for                                                   | Result                          |
| -------: | ---------------------------------------------------------- | ------------------------------- |
|        1 | Is the connection there?                                   | Yes                             |
|        2 | 16 texts with 8 planted mistakes, to measure the reader    | 7 of 8 found                    |
|       19 | All 148 entries                                            | 5 remarks, all of the same kind |
|        8 | The 63 entries that were corrected later, in the new words | No remark                       |

- **The missed mistake** was a taken-away sentence of caution (`stands.sun_eleventh`). So this reader can overlook something that is missing.
- **The five remarks** say that Hindi calls the fourth house "घर और सुख" (home and comfort) while English says "home". Kept: it is the name in the word list of the first set that you approved.
- `content/writing/second-set-read.json` holds a checksum of the words that were read. A text that changes later counts as unread, and the import on Appwrite then refuses.
- `--results` scores the planted mistakes against today's words, so that number can change when those texts change.

## Tests

TEST_PART

## Appwrite

APPWRITE_PART

## Not proven

- That the interpretations are true, or that customers like them.
- That the Hindi sounds natural to everybody. A person you trust should read it before real customers do.
- Reports with approximate birth times were not measured in number.
- Nothing was tried with a real order or with real answers of AstrologyAPI.
