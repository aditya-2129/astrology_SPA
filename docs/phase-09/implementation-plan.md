# Phase 09 | Implementation plan

Interpretation and knowledge engine. Written 25 December 2026.

**Status: approved by the owner on 25 December 2026, with all recommendations and steps A1 to A8, without publishing. Built since then. What became different is in [verification](verification.md#differences-from-the-plan); the plan itself stays as it was approved.** Two separate AI agents compared this plan with the code and the first texts with their sources on 25 December 2026. Their corrections are in. Companion: [first rules, texts and glossary](first-content.md).

**Scope of an approval:** building this on the computer with made-up births and simulated answers, and the steps of [section 18](#18-appwrite-steps) on `arthaveda-dev`. **Not covered:** paid calls, publishing content for real customers, deployment, lasting keys.

## 0. The answer in brief

- **A rule reads our findings and picks a text. It never calculates and never invents.** Rules are plain data from a short, closed list of tests. There is no code in the database.
- **Every rule names a verse, read in Sanskrit.** The first set has 31 rules, 3 practices and 8 surrounding texts, in English and Hindi, all in our own words.
- **AstrologyAPI's own texts and remedies are not used.** Their terms do not clearly allow it.
- **"We don't know" is never "no".** What a rough time or a missing answer hides stays unsaid.
- **Only you approve and publish.** I write, a separate agent checks, and the record says so. No text claims that an astrologer reviewed it.
- **Two chapters cannot be supported as planned:** Vastu, and exact events in the five-year outlook.
- **Two new tables**, both planned since Phase 02. No new key, no outside package, no cost.

```text
findings (Phase 08) ─> rules ─> yes / close to a border / no / unknown
                                  └─> statements ─> conflicts ─> blocked words ─> chapters ─> shown, shortened, left out or held
content: draft ─> checked by AI ─> approved by you ─> published release ─> pinned to each order
```

## 1. Feasibility

Public pages read on 25 December 2026. **Confirmed** means I or a research agent read the source itself. This is careful reading by AI, not legal advice.

### Classical wealth combinations

| Fact                                                                                                                                                                         | Status                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Brihat Parashara Hora Shastra (BPHS) chapters 13, 22, 24, 36 and 41, Brihat Jataka 13 and Phaladeepika 6, 20 and 24 describe wealth combinations that our findings can prove | Confirmed in Sanskrit. Verses in [the first set](first-content.md) |
| There is **no single verse** saying that any link between the lords of 1, 2, 5, 9 and 11 is a Dhan Yog. That popular rule is a modern summary                                | Not found in what was read. This is no proof that none exists      |
| Sources disagree. "Lakshmi" has two definitions, and BPHS contradicts itself about the 2nd lord in the 8th house                                                             | Confirmed                                                          |
| Kubera Yoga, gems for wealth, fasting for wealth, "the safe must stand in the north"                                                                                         | No reliable classical support found. **Left out**                  |
| BPHS as printed today is of doubtful age                                                                                                                                     | Secondary sources only                                             |

**How often they occur**, measured with 10,000 random made-up births and our own astronomy:

| Result                                                                                               | Share     |
| ---------------------------------------------------------------------------------------------------- | --------- |
| One of the more special combinations (W1, W2, W4 to W7, W9 to W11, without the strength test in W10) | About 26% |
| Only the common ones, W3 or W8, and none of the special ones                                         | About 59% |
| No combination at all, W1 to W14                                                                     | About 7%  |
| A combination and a difficult sign (L1, L2, L4) together                                             | About 26% |

So most customers have no rare Dhan Yog, and some have none at all. **The report must be able to say so kindly.** A product that always finds a special combination would be dishonest.

### Rights to texts

| Question                         | Answer                                                                                                                                                                                                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ancient Sanskrit verses          | Free. Ideas and facts are not protected: [R.G. Anand](https://indiankanoon.org/doc/1734007/). An editor's own additions can be: [Eastern Book Company](https://indiankanoon.org/doc/1062099/)                                                                                                                            |
| Translations                     | Protected for the translator's life and 60 years after ([Copyright Act](https://copyright.gov.in/Documents/Copyrightrules1957.pdf), section 22). Free: Suryanarain Rao (died 1937), Vijnanananda (died 1938), and very likely Chidambaram Iyer (1885). Protected or unclear: Raman, Santhanam, Sharma, Sastri, Ojha, Jha |
| What we do                       | Cite the verse and write our own words. **No translation is copied or stored**, not even a free one                                                                                                                                                                                                                      |
| AstrologyAPI's texts, remedies   | Their [terms](https://astrologyapi.com/legal/terms-service) of 7 October 2026 keep all rights and grant no reuse, change or translation. Only their finished PDFs may be sold under our brand. **Not used**                                                                                                              |
| AstrologyAPI's calculated values | Not clearly allowed in writing either. The open question from Phase 07 stays, and blocks the first sale, not this phase                                                                                                                                                                                                  |
| Dhan Yog from AstrologyAPI       | No such operation is documented                                                                                                                                                                                                                                                                                          |

### Indian law

| Source                                                                                                                                                                                                             | What it means for our words                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Consumer Protection Act 2019](https://egazette.gov.in/WriteReadData/2019/210422.pdf), sections 2(28), 2(47), 21 and 89                                                                                            | No false promise or guarantee, and nothing important hidden. Penalties up to ₹10 lakh, later ₹50 lakh                                                                       |
| [Rules on misleading advertisements 2022](https://egazette.gov.in/WriteReadData/2022/236451.pdf)                                                                                                                   | No exaggerated accuracy or "scientific" claim. No fear for the family. "Free" must be free. A disclaimer cannot repair a misleading claim, and must be in the same language |
| [ASCI decisions, February 2017](https://www.ascionline.in/wp-content/uploads/2022/09/asci_feb_2017_ccc_recommendations_press_release.pdf)                                                                          | "100% positive result guaranteed" by an astrologer, and "growth and success" from rudraksha, were judged misleading                                                         |
| [Maharashtra Act of 2013](https://cdnbbsr.s3waas.gov.in/s36a4cbdaedcbda0fa8ddc7ea32073c475/uploads/2025/02/20250206348871536.pdf), sections 3 and 12                                                               | Advice by astrologers is exempt. Claims of special powers, and threats for not following advice, are crimes                                                                 |
| [Bombay High Court, January 2021](https://hindi.livelaw.in/pdf_upload/pdf_upload-386975.pdf)                                                                                                                       | Advertising yantras or similar **articles** with miracle claims is a crime for seller and advertiser. We sell, link and recommend none                                      |
| [Drugs and Magic Remedies Act 1954](https://drugscontrol.tn.gov.in/pages/application_forms/dmr_drug_objectional_advertisement_act.pdf)                                                                             | No remedy with any health, fertility or healing claim                                                                                                                       |
| [SEBI adviser rules](https://www.sebi.gov.in/sebi_data/attachdocs/aug-2026/1785912187595.pdf), regulation 2(1), and the [Online Gaming Act 2025](https://egazette.gov.in/WriteReadData/2025/265635.pdf), section 6 | No shares, funds, crypto, timing of investments or personal finance plans. Nothing that leads to money games, betting or lotteries                                          |
| [IT Rules on made-up media, February 2026](https://egazette.gov.in/WriteReadData/2026/269993.pdf)                                                                                                                  | They cover pictures, sound and video, not plain text. Hiding AI while hinting at an expert would still mislead                                                              |

**Stays legally uncertain:** whether the exemptions for astrologers cover automatic reports; whether the 2021 ruling could reach free practices; whether "Dhan Yog" as a product name is judged misleading; whether the report itself counts as advertising; and Assam's Act, which has no exemption for astrology. **A lawyer should look at these before real customers.** I cannot replace one.

### Checking without an expert

| Check                                                | Finds                                                         | Cannot prove                                                                                           |
| ---------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Rule against the Sanskrit verse, by a separate agent | Wrong house, planet or verse. A claim the verse does not make | That the verse is authentic, or that astrology works                                                   |
| Rule against made-up births with a known answer      | Wrong logic                                                   | That an astrologer would read the chart the same way                                                   |
| Hindi against English, sentence by sentence          | Lost "not", other numbers or planets, lost caution            | Natural tone. Studies find AI judges of Hindi [only partly reliable](https://arxiv.org/abs/2406.15053) |
| Fixed word list and the 2024 spelling standard       | Mixed terms, broken spelling                                  | Good style. I found no official glossary for astrology                                                 |
| You reading the Hindi aloud                          | Stiff or strange sentences. **The best cheap check we have**  | -                                                                                                      |

Two AI passes are not fully independent. That is why the texts never claim more than "checked with AI".

## 2. Roadmap checklist

| Roadmap item                                                                       | How it is built                                                                  | How it is proven                                                                                 |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Prefer provider texts where reuse is permitted. Map questions to evidence          | Checked: not permitted. Our own texts. Table in section 3                        | A test finds no provider text in content or statements. The table is compared with the rules     |
| Record gaps. Never create facts to fill space                                      | Section 3, and a list of left-out statements in every result                     | Test: every rule ends as shown, or as left out with a reason                                     |
| Restricted operators, conditions, precedence, exclusions, conflicts                | Section 4                                                                        | Tests R, with hostile rules                                                                      |
| Citations, review status, language and content release                             | Sections 6 and 8                                                                 | Tests C and T                                                                                    |
| Glossary, review of remedies, refusal of guarantees, pressure, unsafe money claims | Sections 9 to 12                                                                 | Tests B, with sentences that must be refused and sentences that must pass, in both languages     |
| Missing or conflicting evidence, chapter rules, when a person must look            | Sections 5 and 13                                                                | Tests M                                                                                          |
| **Exit check**                                                                     | A tool prints the full trail of every statement for the made-up births R1 to R12 | Contradicting input, unpublished content, missing data and blocked advice each have a named test |

## 3. Questions, chapters and gaps

| Customer's question               | Findings that answer it                                    | Rules         | What we cannot say                                                          |
| --------------------------------- | ---------------------------------------------------------- | ------------- | --------------------------------------------------------------------------- |
| Is there a Dhan Yog in my chart?  | `d1.ascendant`, `d1.planet.*`, `strength.planet.*` for W10 | W1 to W14     | How much money, or that it will come                                        |
| What helps, what makes it harder? | The same                                                   | W and L rules | Which side "wins". No text gives a formula                                  |
| Why does money not stay?          | Lords of 2, 11 and 12, `points.sign.*`                     | K1 to K5      | Real reasons in someone's life                                              |
| Where may income come from?       | 10th and 11th lords                                        | W14, C2, D2   | A profession. A second set can add it                                       |
| Career or business?               | 10th lord, `strength.planet.*`, D9                         | C1, C2        | Which of the two is better, or when to change                               |
| House or vehicle?                 | 4th lord, D9                                               | H1, H2        | When, or whether to buy                                                     |
| When are good times?              | `dasha.main.*`, `dasha.sub.*`, combustion                  | D1 to D4      | Events. Months only, never days. Nothing for most rough times               |
| What about the next five years?   | The same                                                   | D1 to D4, F7  | A year-by-year forecast. Transits and annual charts are not in our findings |
| What can I do?                    | None. The same for everyone                                | P1 to P3      | That a practice changes money                                               |
| How should my home be arranged?   | **None.** We know nothing about the home                   | None          | Everything                                                                  |

| Planned chapter              | Support          | This phase                                                                                                                                                   |
| ---------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Introduction, chart overview | Good             | Built, from findings and the glossary                                                                                                                        |
| Wealth combinations          | Good             | Built                                                                                                                                                        |
| Strengths and weaknesses     | Good             | Built                                                                                                                                                        |
| Money retention              | Good             | Built                                                                                                                                                        |
| Income, career and business  | Thin             | Built, short, joined into one chapter                                                                                                                        |
| Property and vehicles        | Thin             | Built, short                                                                                                                                                 |
| Dasha periods                | Good, exact time | Built                                                                                                                                                        |
| Five-year outlook            | Partly           | A calendar of periods with months. No predictions                                                                                                            |
| Remedies                     | Partly           | Three optional practices                                                                                                                                     |
| Vastu                        | **None**         | **Left out.** Brihat Samhita 53.118 (Iyer's numbering) puts the treasury in the north-west, Manasara 36 in the north, and we do not know the customer's home |
| Summary                      | Good             | Repeats approved statements. Adds nothing                                                                                                                    |

**Honest size: this first set makes a short report.** Measured on the same 10,000 births, without the strength tests, so slightly rough:

| Statements for a customer, besides the fixed texts | Typical | Eight of ten customers |
| -------------------------------------------------- | ------- | ---------------------- |
| Exact birth time                                   | 4       | 2 to 6                 |
| Rough birth time                                   | 3       | 2 to 5                 |

About 68% get at least one period statement. The chart overview and the calendar of periods come on top. This is enough to build and prove the engine. **I do not think it is enough for a paid report.** The answer is a second set of verified rules before the launch, never filler ([decision 9](#21-owner-decisions)).

## 4. The rule language

A rule is JSON, checked by code before every write and after every read. Example, W5:

```json
{
  "schema": 1,
  "topic": "wealth",
  "about": "lord:2",
  "priority": 300,
  "stance": "helps",
  "chapter": "wealth_combinations",
  "when": { "test": "in_house", "who": "lord:2", "houses": [11] },
  "onBorder": "with_note",
  "source": { "work": "bphs", "edition": "els-97", "verses": ["24.23"], "sourcesDiffer": false },
  "text": "dhan.second_in_eleventh"
}
```

| Part             | Allowed                                                                                                                                                                                                                                                                                        |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who              | The nine planets, the ascendant, and `lord:1` to `lord:12`                                                                                                                                                                                                                                     |
| Tests            | `is_planet`, `in_house`, `in_house_from` (counted from the Moon or another lord), `dignity` (own, exalted, debilitated, natural enemy's sign, own in D9), `with`, `aspected_by`, `swapped`, `strong`, `points_compare`, `is_combust`, `period_of`. **Eleven, each written and tested in code** |
| Joining          | `all`, `any`, `not`                                                                                                                                                                                                                                                                            |
| `stance`         | `helps`, `limits` or `neutral`                                                                                                                                                                                                                                                                 |
| `onBorder`       | `with_note` or `leave_out`                                                                                                                                                                                                                                                                     |
| `about`          | The one thing the rule speaks of, such as `lord:11`. Required, so that rules about the same thing can be found                                                                                                                                                                                 |
| `together`       | Rules about the same thing with another stance that may stand beside this one                                                                                                                                                                                                                  |
| `replaces`       | More general rules that this one hides, for example W7 over W5 and W6                                                                                                                                                                                                                          |
| Source           | Work, edition, verses, how it was read, and whether sources differ. Required                                                                                                                                                                                                                   |
| **Not possible** | Free text as a condition, formulas, patterns, field paths, loops, calling another rule, addresses, scripts, or a birth detail                                                                                                                                                                  |

**Limits, fixed in code:** 200 rules in a release, 40 tests and 5 levels in a rule, 8,000 characters for a rule, 700 for a text, 20,000 tests for a report. A whole release may hold 256,000 characters, which is what 16 saved parts can carry. `replaces` may not form a circle. A rule cannot refer to itself or repeat anything, so it always ends. Anything over a limit is refused when it is saved, and again before it runs.

**Three exact meanings.** A planet is never "with" itself and never aspects itself. `points_compare` takes house numbers. `is_combust` may stand only under `not`, and for the Sun it is a certain "no".

**Periods.** `period_of` gives one statement for each matching period, with that period's planet and months. The five years begin on the day of the order, which the engine passes in beside the result, because the result does not contain it.

**Order of importance.** Rules run by `priority`, then by name, so the same input always gives the same result. A rule may hide the ones it `replaces` only when it is certain itself.

**Two rules that disagree:**

| Case                                                                                                       | Result                                                                              |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| One names the other in `replaces`                                                                          | The special one is shown. The other is listed as `replaced`                         |
| One helps, one limits, same topic                                                                          | **Both are shown**, joined by text F3. We never add them up and never pick a winner |
| The sources themselves disagree (L3)                                                                       | One rule that says exactly that                                                     |
| Two rules with the same `about` and opposite stance, and neither `replaces` nor `together` says what to do | Publishing is refused. If it still happens, the order waits for you                 |

The older setting `report.rules` from Phase 03 compares simple values and is used by nobody. It stays as it is.

## 5. Certain, border, rough and missing

Every rule is worked out twice: once with only what is certain, once also with what stands on a border.

| First pass | Second pass | Meaning           | What the report says                                      |
| ---------- | ----------- | ----------------- | --------------------------------------------------------- |
| Yes        | Any         | Certain           | The statement                                             |
| Unknown    | Yes         | Close to a border | The statement with note F5, or nothing, as the rule says  |
| No         | Any         | No                | Nothing                                                   |
| Unknown    | Not yes     | **Unknown**       | Nothing, and an entry `unknown` with the missing findings |

- A missing part makes a test **unknown**, never "no". "Not unknown" is still unknown. A test on several planets is "no" only when one certain part rules it out.
- **"We found no combination" (F4) is said only when every wealth rule ended as a certain "no".** Otherwise the text says that not everything could be checked.
- A house list marked incomplete is never read as "empty".

| Kind of finding                           | Rule                                                                                                                                |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `near_border`, the ascendant itself       | All houses hang on it. **The order waits before anything is paid.** Our own astronomy knows it in advance. About 2% of exact births |
| `near_border`, one planet                 | Border note. Never a period                                                                                                         |
| `range` (dates)                           | "About March 2028". When the earliest and latest month differ, both are named                                                       |
| Rough time                                | Strengths, combustion and usually shorter periods are missing. So W10, C1 and D1 to D4 stay unknown. F6 says it                     |
| Checked by the provider only (combustion) | May hold a statement back, never cause one                                                                                          |
| `consistent` only (strengths)             | Allowed as one of several tests, never alone                                                                                        |

## 6. The trail of a statement

Each statement carries, in one record:

```text
statement   chapter, position, certain | border
rule        key, version, checksum            text   key, language, version, checksum
source      work, edition, verses             release number, checksum
evidence    finding name, value used, certainty, operation, calculatedAt,
            provider / check / mapping version, simulated | live, how it was checked
```

- Every rule that did not lead to a statement is listed with one reason: `no`, `unknown`, `border`, `replaced`, `withdrawn` or `limit`.
- The trail holds chart values, so it is private like the chart. It is rebuilt from the encrypted answers when needed and **not saved**, as in Phase 08. The job notes only versions, counts and a keyed digest. Phase 11 decides how reports are stored.
- A tool, `scripts/trace-statements.ts`, prints the trail for made-up births only. It refuses a real order.

## 7. Where the code goes

| Place                           | Holds                                                                                                                                                                                                                  |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/content`     | The rule language, text rules, blocked statements, glossary checks. Pure code, used by the website and the engine                                                                                                      |
| `packages/interpretation` (new) | The eleven tests, both passes, conflicts, chapters, the trail. Reads the common result format. Only the report engine and scripts may import it                                                                        |
| `packages/database`             | Import, approve, publish, roll back, withdraw, read. **Reuses** the split releases, activation numbers and checksums of Phase 03                                                                                       |
| `packages/admin`, `apps/web`    | The content screens and their endpoints                                                                                                                                                                                |
| `functions/report-engine`       | A stage `interpret` after `calculate`. On a restart it rebuilds the result from the saved answers with a new function that only reads. If an answer is missing, the order waits. It never buys again. **Not deployed** |
| `content/dhan-yog`              | Rules, texts and glossary as files, so every change is visible in Git                                                                                                                                                  |

## 8. Status of content

```text
draft ─> ai_checked ─> approved ─> (in a release: published) ─> withdrawn
   └──────── sent back with a note: a new version ────────┘
```

| Status       | Who sets it                                               | Means                                                                                |
| ------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `draft`      | Me, through the import                                    | Written by AI                                                                        |
| `ai_checked` | Me, only with the record of the second agent              | Source, claims, wording and Hindi were checked by AI. The date and results are saved |
| `approved`   | **Only the owner role**, signed in with the authenticator | You read this exact version. Its checksum is part of the approval                    |
| published    | **Only the owner role**                                   | It is in the active release. It is not a separate mark, so it cannot disagree        |
| `withdrawn`  | Owner role                                                | Never used again from that moment                                                    |

- **A version never changes.** Another word means a new version, a new check and a new approval.
- The import has no way to write `approved`. The code refuses the words "astrologer", "expert", "translator" and "lawyer" in any check record.
- A **release** is a complete copy of all approved rules and texts, with a number and a checksum. It is saved like the configuration releases of Phase 03. It needs both languages for every rule.
- **An order keeps its release.** Number and checksum are written into the order's snapshot when it is placed. New releases do not change old orders.
- **Withdrawing is stronger than the pin.** The engine reads the list of withdrawn content before each order. An unfinished order loses that statement or waits. Finished reports stay as they are, and you see how many orders were pinned to it.
- **Roll back** makes an earlier release active again, unless it holds withdrawn content.
- **Lock for real customers:** a release is marked `test`, and the code accepts no other mark yet. As with paid calls, changing that needs your separate yes and a code change.

## 9. How each text is checked

1. I write the rule, English and Hindi from the verse, not from a translation.
2. **A separate agent**, which did not write them and does not see my reasons, gets the rule, the texts and the Sanskrit. It answers fixed questions for each item:
   - Does the verse say this? Is a condition missing, added or changed?
   - Does the English claim more than the verse? Is something harmful left in, or something important left out?
   - Does the wording resemble a known translation or website?
   - Does the Hindi say the same as the English, with every "not", number, planet and caution?
   - Is the Hindi correct, respectful, free of gender mistakes and in the words of the glossary?
   - Would it frighten, promise or pressure?
3. It translates the Hindi back without seeing the English. Differences are looked at. This finds mistakes and proves no quality.
4. Code checks length, letters, glossary, spelling, both languages and blocked statements.
5. **What it cannot confirm is taken out.** It is not argued about. The result is saved with the version.

## 10. Glossary

[Section 8 of the first set](first-content.md#8-glossary) has the terms, one spelling each, with refused forms. A test finds refused forms in every Hindi text. Planet, sign and month names in texts come only from this list. They are used only where Hindi grammar does not change them.

## 11. Remedies

| Rule                                                                                                                                     | How it is checked                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Optional, the same for everyone, free or low-cost, doable at home                                                                        | Fixed fields `isOptional`, `cost` (`free` or `low`), `purchase: none`. Other values are refused |
| Never tied to a weakness in the chart, so nobody is told "you need this"                                                                 | A remedy cannot have a condition. The language has no field for it                              |
| No result is promised. F8 always stands before them                                                                                      | The chapter cannot be made without F8                                                           |
| Never: gems, yantras, rudraksha, paid rituals, fasting, swallowing something, animals, gold, large counts, borrowing, stopping treatment | Blocked words, the second agent and your approval                                               |
| Safety where needed, such as an unattended flame                                                                                         | Required field `safety`                                                                         |
| A classical source, and our own changes named                                                                                            | Required field, shown to you                                                                    |

## 12. Blocked statements

One list in code for English and Hindi. It runs at import, at approval, at publishing, and on the finished statements. A hit always refuses. There is no "publish anyway".

| Group                        | Examples                                                              |
| ---------------------------- | --------------------------------------------------------------------- |
| Guarantee, amounts, accuracy | guaranteed, 100%, certainly rich, गारंटी, निश्चित रूप से, ₹ with a number |
| "Proven", "scientific"       | scientifically proven, वैज्ञानिक रूप से सिद्ध                              |
| Investing, gambling          | shares, mutual fund, crypto, lottery, lucky number, शेयर, लॉटरी, सट्टा  |
| Medical, legal               | cure, disease, pregnancy, court case, रोग, इलाज, मुकदमा                |
| Death, illness, family harm  | death, accident, widow, मृत्यु, दुर्घटना                                   |
| Fear, curse, pressure        | curse, black magic, must do, or else, श्राप, अनिष्ट, आज ही              |
| Purchase                     | gemstone, yantra, रत्न, यंत्र                                            |
| False review                 | verified by an astrologer, ज्योतिषी द्वारा प्रमाणित                      |

The few approved negatives ("not a proven science", "no astrologer has reviewed it") are allowed as exact whole sentences with their checksum, not by a clever pattern. **A word list does not understand meaning.** It is a net below the second agent and your reading, not a replacement.

## 13. Chapters and waiting orders

| Situation                                 | Result                                                                                                          |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| A chapter has at least one statement      | Shown. At most six statements, by priority, except periods, which are all shown. The rest are listed as `limit` |
| Combinations: certainly none              | Shown with F4                                                                                                   |
| Some rules unknown                        | Shown, shortened, with one sentence that says so                                                                |
| Keeping money, work, home: nothing to say | Left out. The contents say which chapters are missing and why                                                   |
| Rough time                                | Shorter report, F6, period chapters as far as dates are known                                                   |
| F1, F2 or, with practices, F8 missing     | **Waits**                                                                                                       |

**An order waits for you**, with a code and plain words as in Phase 08. The first five are found **before** any paid call, and the content is checked again when it is used:

| Code                    | Meaning                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `rising_sign_on_border` | One minute decides the rising sign. A second net: **the order form already says so** and does not accept such a time (see below) |
| `content_missing`       | The order has no content release, or it cannot be read                                                                           |
| `content_changed`       | The checksum of the release does not fit                                                                                         |
| `language_missing`      | A text of the order's language is missing. **Never replaced by another language**                                                |
| `content_withdrawn`     | A required text was withdrawn after the order                                                                                    |
| `statements_conflict`   | Two statements claim opposite facts                                                                                              |
| `blocked_statement`     | A finished statement contains something blocked                                                                                  |
| `too_little_to_say`     | Not a single statement in the whole report, below 1% of births                                                                   |

**Rising sign on a border.** Today the form tests this only for rough times, so about 2% of exact births would be accepted and then be stuck. The form will test exact times too, with one minute on each side, and say: "At this minute the rising sign is just changing, so we cannot make a reliable report. Please check the time on the birth record." If the time is right, we do not take the order. Nobody pays for a report that we cannot make.

**No release yet.** New orders get the active release when they are placed. While none is active, only the made-up test orders can go through. Real orders stay closed anyway until the lock of section 8 is opened.

## 14. Privacy

- Rules and texts are the same for everybody and hold no person. The only blanks are a planet and two months in period texts. **No name can be inserted.**
- The engine gives rules the common result and the two dates of the five years only, never birth date, time, place or name.
- Logs, errors, activity entries and job notes hold rule names, versions, codes and counts. A rule name that fired for an order says something about the chart, so it is **not** logged together with an order.
- Hold codes, activity names and row prefixes are added to the closed lists that exist today, and `docs/phase-02/database-schema.md` is updated with the two tables.
- Your notes when sending a text back refuse numbers, emails and anything that looks like a birth date.
- Test files hold only the made-up births R1 to R12. The paid answers in `dist/` stay outside Git. No birth detail is given to a checking agent.

## 15. Screens and words

New menu entry **Content**, for roles that may read configuration. Approving, publishing and withdrawing are for the owner only.

**Read and approve** is made for many texts at once:

- One page for each chapter, with the number still waiting: "Wealth combinations · 9 of 14 to read".
- One card for each rule: English, Hindi, "When it is shown" in plain words, the source, how often it occurs, what the AI check found, and "Sources differ" where it applies.
- **Approve all 9 in this chapter** at the end of the page. Large chapters are saved in groups, and a rule is always saved together with its two texts. Single cards can be taken out before. One authenticator code covers ten minutes, as today.
- **Send back** with a note. I write a new version. There is no text editor in the browser, because every new wording needs a new check.
- Your place is kept: "Next chapter" follows after each approval.

| Phone                                                                 | Desktop                                                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| One column. English, then Hindi, larger Hindi letters, details folded | Two columns side by side, details open, chapter list on the left         |
| Approve button fixed at the bottom, at least 48 px                    | Approve button at the end and at the top after the last card was reached |

| Where                 | Words                                                                                                                                         |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Status                | Draft · Checked by AI · Approved by you · Published · Withdrawn                                                                               |
| Above every card list | "Written and checked by AI. No astrologer or translator has read these texts."                                                                |
| Approve               | "Approve 9 texts?" · "You confirm that you have read them in both languages. Nothing is published yet."                                       |
| Approved              | "9 approved. 3 chapters left."                                                                                                                |
| Part failed           | "6 were approved. 3 changed in the meantime, please read them again."                                                                         |
| Publish               | "Publish release 4?" · "New orders use it at once. Orders placed before keep their release." · "Test only. Real customers cannot get it yet." |
| Two people            | "Someone else published first. Look at the new state and try again."                                                                          |
| Withdraw              | "Withdraw this text?" · "It is not used again, also not for 2 waiting orders. This cannot be undone. A corrected version can replace it."     |
| Send back             | "What should change?"                                                                                                                         |
| Empty                 | "Nothing is waiting for you."                                                                                                                 |

Hindi is marked as Hindi for screen readers and shown in Noto Sans Devanagari, served by us (free licence, one package from the same family as the present font).

## 16. Tables, fields and access

Migration `0011-content` creates two of the planned tables. Their draft from Phase 02 is changed before it exists anywhere:

| Table                  | Fields                                                                                                                                                                                                                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `interpretation_rules` | `defKey`, `version`, `status` (draft, ai_checked, approved, withdrawn), `definitionJson`, `checksum`, `authorId`, `rev`, `ruleSetKey`, `priority`                                                                                                                                  |
| `knowledge_library`    | The same first seven, `languageCode`, `kind` (interpretation, remedy, glossary, disclaimer, frame)                                                                                                                                                                                 |
| Both                   | **New:** `checkJson`, `checkedAt`, `approvedBy`, `approvedAt`, `ownerNote`, `withdrawnBy`, `withdrawnAt`, `withdrawReason` (a code). **Dropped:** `reviewedBy`, `reviewedAt`, `publishedBy`, `publishedAt`, because they could suggest a human expert or disagree with the release |

- Releases, activations and repeat protection are rows in `settings` with the reserved names `content.*` and row IDs starting `cnt_`. Configuration code cannot write them, and content code cannot write anything else there.
- The order's snapshot gets `content: { release, checksum }`. No column changes.

| Internal identity | May                                                                                                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `content_import`  | Add versions as `draft` and mark them `ai_checked`. **The store itself refuses** any other status, any change to a rule, text or checksum, and any row past `ai_checked` |
| `content_admin`   | Read content, approve, send back, publish, roll back, withdraw, each with an activity entry                                                                              |
| `content_reader`  | Read releases, and the withdrawn rows of both tables, which are the withdrawn list. Used by the engine. Writes nothing                                                   |
| `guest_checkout`  | Already reads `settings`. Uses the active release number only                                                                                                            |

In `settings`, content identities see only `cnt_` rows, and every other writing identity is refused there. Today's code would let configuration code write them, so this is new. Publishing gets its own guard row. None of the content identities can see an order's details, a customer or a birth profile. New capabilities: `content.approve` and `content.publish`, **for the owner role only**.

## 17. Threats

| Threat                                       | Protection                                                                     | What remains                                                             |
| -------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Code or markup hidden in a rule or text      | Closed language, exact fields, no markup, letters checked, shown as plain text | -                                                                        |
| Endless or huge rule                         | No repetition, fixed limits, circle check                                      | -                                                                        |
| Unapproved text reaches a customer           | Release takes only approved checksums. Checked at publishing and when loading  | On Appwrite the server key reaches every table. The limit is in our code |
| Somebody approves in your name               | Owner role, authenticator, activity entry, no approval in the import           | A stolen owner session within ten minutes                                |
| Text changed after approval                  | Checksums of item, release and activation                                      | Someone with the project key could rewrite all three                     |
| Two publish at once, or publish and withdraw | Unique activation number. The engine reads the withdrawn list itself           | -                                                                        |
| False "no" from missing data                 | Three answers, two passes, tests with every finding removed one by one         | -                                                                        |
| Harmful or false promise                     | Blocked list, second agent, your approval                                      | A subtle sentence can pass all three                                     |
| Wrong verse                                  | Sanskrit read twice, by two readers                                            | Both are AI                                                              |
| Copied wording                               | Written from Sanskrit, comparison with known sites                             | We cannot compare with every book                                        |
| Chart leaks through logs or trail            | Trail not saved, codes only, leak tests as in Phase 08                         | -                                                                        |
| Instructions hidden in fetched pages         | Agents treat pages as data. Nothing fetched goes into the product              | -                                                                        |

## 18. Appwrite steps

On `arthaveda-dev` only, after the local stages pass, with the `dev` key through `node --env-file=.env.local`. No value is shown. **One approval covers A1 to A8.**

| #   | Step                                                                                                                                                                                               | Changes                  | Undo                                                                                            |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------- |
| A1  | Read only: structure as expected, row counts. Stop at any difference                                                                                                                               | None                     | Not needed                                                                                      |
| A2  | Apply migration `0011`: two empty tables with their fields and indexes, and its line in the migration list. Run it again: no change                                                                | 2 tables                 | They can stay empty and unused. Deleting them is not automatic and would need your separate yes |
| A3  | Without a key: reading and listing both tables and `settings` must be refused                                                                                                                      | None                     | Not needed                                                                                      |
| A4  | Made-up content under a separate `test` name: import, check, approve by a made-up person, publish, roll back, withdraw, two publishing at once, a changed checksum. It cannot touch a real release | Test rows                | A6                                                                                              |
| A5  | Made-up orders dated 2090 with throwaway keys and simulated answers: exact, rough, border, unpublished, withdrawn, missing language, two workers                                                   | Test rows and counters   | A6                                                                                              |
| A6  | Delete exactly the rows that A4 and A5 noted                                                                                                                                                       | Test rows gone           | Cannot be undone. Only rows this run created                                                    |
| A7  | Compare all row counts with A1                                                                                                                                                                     | None                     | Not needed                                                                                      |
| A8  | Import the real first set as **Checked by AI**. Nothing is approved or published                                                                                                                   | About 120 rows that stay | Withdraw, or delete exactly these rows while no release uses them                               |

Entries in the activity log stay. Expected use: about 2,000 reads and 1,500 writes, estimated from Phase 08. **After A8** you can read and approve on a local page that I start for you, with your own sign-in. When you do that is up to you.

**Not touched:** owner, authenticator, team, sign-in methods, keys, deployed Functions, active configuration, and rows that exist already.

## 19. Tests

| Group | Covers                                                                                                                                                                              |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R     | Each of the eleven tests with yes, no, border and unknown. Hostile, endless, circular and oversized rules. Same input, same output                                                  |
| M     | Every finding removed one by one: no statement may appear that needed it, and none may become "no". Rough times, planets and ascendant on a border, both ends of the margin         |
| W     | Every rule of the first set with a made-up chart that fits, one that just does not, and R1 to R12. A second, simple program written from the verses must agree on 10,000 births     |
| X     | Helping and limiting together, `replaces`, undeclared opposites, more than six statements, several periods of one planet                                                            |
| C     | Draft, approve, publish, roll back, withdraw. Unpublished, withdrawn and changed content. Two people publishing at the same moment, a lost answer, an old order after a new release |
| B     | Sentences that must be refused and that must pass, both languages, remedies too                                                                                                     |
| H     | Both languages present, same blanks and numbers, glossary, spelling, no other script                                                                                                |
| T     | Trail complete for each statement, and back to the saved answer                                                                                                                     |
| L     | No birth detail in rules, texts, logs, errors, notes or test files                                                                                                                  |
| E     | Browser: read, approve many, send back, publish, conflict message, phone and desktop, keyboard and screen reader names                                                              |

## 20. Stages

| Stage | Content                                                                                      | Commit when                           |
| ----- | -------------------------------------------------------------------------------------------- | ------------------------------------- |
| 1     | Rule language, text rules, blocked list, glossary checks                                     | Tests R, B                            |
| 2     | The eleven tests, both passes, conflicts, chapters, trail                                    | Tests R, M, X, T                      |
| 3     | Tables, import, approve, publish, withdraw, order pin                                        | Tests C                               |
| 4     | First set as files, the separate content check, corrections, measured size of reports        | Tests W, H. Unconfirmed items are out |
| 5     | Engine stage, waiting orders, checks before paying                                           | Tests M, L                            |
| 6     | Content screens                                                                              | Tests E                               |
| 7     | Independent security review, fixes, second check of the fixes                                | All findings fixed or listed          |
| 8     | Appwrite steps, full check, browser tests in development mode, documents, push, pull request | GitHub's checks pass                  |

Stages 3 and 4 can run side by side. Reviews: full for the rule engine, access, privacy and publishing, lighter for screens. Merging waits for your yes.

## 21. Owner decisions

| No. | Question                                                | Recommendation                                                                                                                                                                          |
| --- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Only rules whose verse was read in Sanskrit?            | **Yes.** Fewer statements, but each can be shown. Popular rules without a source stay out                                                                                               |
| 2   | Tell a customer honestly that no combination was found? | **Yes**, with the kind text F4. About one in fourteen                                                                                                                                   |
| 3   | Vastu chapter                                           | **Leave out** and do not promise it on the product page                                                                                                                                 |
| 4   | Remedies                                                | **Three free, optional practices, the same for everyone.** No gems, yantras, rituals or fasting                                                                                         |
| 5   | Tell customers that AI wrote and checked the text?      | **Yes**, text F2. The alternative is silence. Hinting at an expert is not possible                                                                                                      |
| 6   | Rising sign on a border, exact time                     | **Do not accept the order, and ask for the time on the birth record.** About 2% of births. The alternative is to sell a report whose houses may all be wrong                            |
| 7   | Changing texts                                          | **You approve or send back, I rewrite.** No editor in the browser for now                                                                                                               |
| 8   | Appwrite steps A1 to A8                                 | **Approve with the plan.** A8 puts the first set there unapproved, so you can read it when you like                                                                                     |
| 9   | The first set is short                                  | **Build the engine with it now, and add a second verified set before the launch.** Growing the set first would delay the engine, and the engine makes every later rule cheaper to check |

**One question for you:** do you read Hindi well enough to judge whether a sentence sounds natural? If not, I recommend that the Hindi stays "test" until a Hindi reader you trust has read it once.

## 22. Not in this phase

- AI writing inside the product (Phase 10). Final product, chapter order and price (Phase 11). PDF (Phase 12).
- Content for real customers, live calculation, updating the Functions on Appwrite, lasting keys, any payment.
- Transits, annual charts, Doshas, other languages, a second set of rules such as professions.
- Admin screens for waiting orders (Phase 18). Real WhatsApp sign-in stays off and untouched.

**Still open from before:** AstrologyAPI's written answer about selling reports made from their data, which blocks the first sale. The Appwrite usage check of Phase 04 (C15): please read the billing page by 29 December 2026, and I record it. Neither blocks this plan.
