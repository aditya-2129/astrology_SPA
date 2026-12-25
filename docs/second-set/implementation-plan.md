# Second set of rules and texts | Implementation plan

A step of its own between Phase 10 and Phase 11. Written 25 December 2026.

**Status: approved by the owner on 25 December 2026 as recommended, with up to 40 free Groq requests, and built.** The new texts were approved later that day on the word of AI, and nothing is published. Results: [verification](verification.md), [rules and verses](rules.md), [security review](security-review.md). What came out differently is in [section 16](#16-what-was-built-differently).

**One approval covers:** building this on the computer with made-up births and simulated answers, the Appwrite development steps in [section 10](#10-appwrite-steps), up to 40 free Groq requests in [section 11](#11-free-ai-requests), and the merge once GitHub's checks pass and the security review has no open high or medium finding. **It does not cover** approving or publishing texts, paid calls, accepting terms, deployment, or Phase 11.

## 0. The answer in brief

- **Today a typical report says only 3 things about a chart, in about 140 words.** That is too little to sell.
- **The reason:** our 31 rules speak only when something special is found. The old texts say much more: every house has a ruling planet, and that planet always stands somewhere.
- **The plan:** about 136 more rules in seven groups, each with its verse, in English and Hindi. No filler: every statement still rests on a verse and on the customer's own chart.
- **The result, measured on 5,000 made-up births:** about **17 statements** with an exact birth time and about 10 with an approximate one.
- **Also new:** a small table "Your money houses", a kind-of-work statement, and a line for each shorter period of the next five years.
- **An honest rule from the source itself:** when one planet rules two houses and the verses say opposite things, they cancel each other. The report will then draw no conclusion.
- **No new table, field, key or migration. No cost.**

## 1. Why reports are short

Measured with the real rule engine on 5,000 random made-up births in India, 1950 to 2007. Strength values were left out, as our own astronomy does not calculate them. So real reports can have slightly more, above all in the work chapter.

|                                             |        Today | With this plan (trial) |
| ------------------------------------------- | -----------: | ---------------------: |
| Typical report, exact time                  | 3 statements |                     17 |
| Eight of ten reports                        |       2 to 5 |               13 to 22 |
| The shortest of 5,000                       |            0 |                      8 |
| Typical report, approximate time            | not measured |                     10 |
| Eight of ten, approximate time              | not measured |                7 to 13 |
| Reports with a statement on work and income |           8% |                   100% |
| Reports with a statement on a main period   |          25% |                    92% |
| Share of helpful statements                 |            - |           about 2 of 3 |

**Limits of these numbers.** The trial used the planned conditions in a separate small program, not finished rules. Combustion came from commonly used limits, because our astronomy does not decide it. For approximate times it assumed that the signs stay certain, so real numbers will be lower. Some rules will fall out in the checks. The build measures again with the real engine. A separate agent wrote its own program for the first version of these rules and 10,000 other births: 3 statements today, 19 with the plan, where I had 18. After that the rules became stricter ([section 15](#15-what-the-separate-check-found)).

**What the numbers cannot say:** whether 17 statements are worth a price. You can judge that only with the complete sample in Phase 11.

## 2. Sources

All read in Sanskrit on 25 December 2026, by four research agents. The verses marked ✓ I read again myself.

| Text                                                                                                                       | Read                                               | Gives                                                                  |
| -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------- |
| [BPHS 24](https://enjoylearningsanskrit.com/scriptures/parashara/chapter-24)                                               | 96 verses for the lords of 8 houses, and 145-148 ✓ | What the lord of a house means in each house, and how opposites cancel |
| [Brihat Jataka](http://gretil.sub.uni-goettingen.de/gretil/corpustei/transformations/html/sa_varAhamihira-bRhajjAtaka.htm) | 10.1-4 ✓, 20.1-11 ✓, 8                             | Kinds of work, planets in houses, periods                              |
| [Phaladeepika](https://www.ebanglalibrary.com/lessons/ফলদীপিকা-০৫/)                                                        | 5, 8, 15, 16, 19, 20 (20.14 and 20.29 ✓)           | The same, and the rule for shorter periods                             |
| BPHS 13, 15, 21, 22, 23, 47, 48, 72                                                                                        | 13 to 23 and 72 ✓, 47.5-6 ✓, 48 ✓                  | Money houses, periods, points                                          |

**Same caution as in Phase 09:** BPHS was first printed around 1905 and its age is doubted. "Classical" means "in the printed text we use", not "proven". One online edition is not a second edition: verse 24.37 has an evident printing mistake there, so we do not use it.

## 3. The seven groups

| Group | What it says                                                                | Condition                                                                                                                                                                                                                                                                                                                                                                                      | Source                                          | New rules | A typical report gets |
| ----- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | --------: | --------------------: |
| **A** | What the lords of houses 1, 2, 4, 5, 9, 10, 11 and 12 mean where they stand | The lord stands in that house. A condition inside a verse is part of the rule: the lord of 1 in the 12th counts only without a benefic beside it or looking at it                                                                                                                                                                                                                              | BPHS 24                                         |        56 |                     4 |
| **B** | Planets standing in houses 2, 4, 10 and 11                                  | The planet stands there. **A helpful statement** falls away in the lowest sign or when combust, because the text itself takes the good result away then (BJ 20.11 ✓). A difficult one stays                                                                                                                                                                                                    | BJ 20, PD 8                                     |        35 |                     2 |
| **C** | Which kinds of work the old texts name                                      | The planet that rules the D9 sign of the 10th lord                                                                                                                                                                                                                                                                                                                                             | BJ 10.1-3 ✓, PD 5.1-8                           |         7 |    1, only exact time |
| **D** | Many or few points in houses 2, 4, 10 and 11                                | More than 30, or fewer than 25. Between them nothing is said                                                                                                                                                                                                                                                                                                                                   | BPHS 72.3-7 ✓                                   |         8 |                     2 |
| **E** | Three clear combinations                                                    | The 2nd lord in its own or highest sign: supports others and is known for it, no word on wealth (22% of charts) · the 10th lord with a benefic: gains in trade and from public offices (10%) · the lords of 4 and 10 together: a fine home (5%). The last two only in houses 1, 4, 5, 7, 9, 10                                                                                                 | BPHS 13.10, 21.4, 15.4 ✓                        |         3 |                0 or 1 |
| **F** | The main period of each planet, and of the lords of 1, 4, 10                | **Helpful:** own or highest sign, or houses 1, 4, 5, 7, 9, 10, 11, and nothing against it. The signs are in both texts. The list of houses is **our narrow reading** of "a good place". **Difficult:** lowest or enemy sign, combust, or houses 6, 8, 12. Lowest or combust but in the same sign in D9: nothing, because the text calls it mixed. In the 11th with the lord of 3 or 6: nothing | PD 20.14 ✓, 20.22 ✓, BPHS 47.5-6 ✓, 48 ✓, PD 19 |        21 |    1, only exact time |
| **G** | A line for each shorter period                                              | The place of its planet counted from the planet of the main period. The 6th, 8th and 12th ask for patience, the others are easier. Easier is not said when the two planets are natural enemies                                                                                                                                                                                                 | PD 20.28, 20.29 ✓                               |         6 |    3, only exact time |

**136 new rules, 167 in all.** The code allows 200. The number falls when checks take rules out. It never rises without asking you.

**Which places group A uses.** The verse number is (house ruled − 1) × 12 + house stood in.

| Lord of | Helpful in           | Difficult in | Neutral or mixed in | Exists already | Left out, and why                                                              |
| ------- | -------------------- | ------------ | ------------------- | -------------- | ------------------------------------------------------------------------------ |
| 1       | 2, 3, 9, 10, 11      | 12           | -                   | -              | 1, 4, 5, 6: no word on money. 7, 8: contradictory or insulting                 |
| 2       | 1, 2, 4, 5, 9, 10    | -            | -                   | 6, 8, 11, 12   | 3: character. 7: a profession among insults                                    |
| 4       | 2, 3, 4, 5, 9, 10    | 8, 12        | 7                   | -              | 1: printing mistake. 6: insulting. 11: only giving and illness                 |
| 5       | 2, 4, 10, 11         | -            | -                   | -              | 1, 3: insulting. 5, 6, 7, 8, 12: children and illness. 9: partly about the son |
| 9       | 1, 2, 3, 4, 5, 9, 10 | 6, 8, 12     | -                   | 11             | 7: marriage                                                                    |
| 10      | 1, 2, 4, 5, 9, 10    | 6, 8, 12     | -                   | 11             | 3: brothers and character. 7: marriage                                         |
| 11      | 1, 3, 4, 9, 10, 11   | 8            | 12                  | 2              | 5: children. 6: illness. 7: gain through marriage                              |
| 12      | 8                    | 1, 4, 10     | -                   | 2, 11, 12      | 3, 6, 9: character. 5: children. 7: marriage                                   |

"Helpful" here means money, property, work, public honour or general good fortune, and the text names exactly which. Where a verse says where the gain or the spending comes from, such as the mother's family, a public office or good works, the text says it too.

**Always left out**, also when it stands in the same verse: death, illness, children, marriage, affairs, insults, caste, crime, ages and amounts of money. When such a part is left out and it changes the meaning, the text says so.

**Kinds of work, in today's words.** Old lists contain caste, theft and killing. We keep only the harmless items and say plainly which part is our modern reading:

| Planet  | The texts name                               | Left out                               |
| ------- | -------------------------------------------- | -------------------------------------- |
| Sun     | Medicines, wool, metal, public service       | Cheating, gambling, gold as a purchase |
| Moon    | Farming, water products, cloth, travel       | "Dependence on women"                  |
| Mars    | Metals, fire and kitchens, land, daring work | Weapons, violence, theft               |
| Mercury | Writing, calculation, poetry, crafts         | Priest "under a pretext"               |
| Jupiter | Teaching, scholarship, religious work        | Money lending, support by one caste    |
| Venus   | Music, silver, cloth, milk, perfume          | Gems, remarks about women              |
| Saturn  | Hard work, wood, crafts, carrying            | "Low people", killing                  |

The texts also look at the Moon and the Sun, and they differ on which one counts. We use the ascendant only, and the text says that this is one of several ways. It never recommends a job, a business or a change.

## 4. What else the report gets

- **"Your money houses"**, a table in the chart overview: houses 2, 4, 5, 9, 10, 11 and 12 with their sign, their lord and where it stands. Pure facts of the chart, no meaning.
- **One or two sentences at the start of six chapters** that say what the chapter looks at. The same for everyone, and counted separately, never as statements.
- **Order by house:** what belongs to one house stands together. At most 8 statements in a chapter instead of 6. In the trial 1.1% of charts had more in the work chapter. The least important are then left out and listed in the trail.

## 5. Changes in the engine

| Change                                                                                                                                                                                                                                                                                                                                                                          | Why                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Five new tests: `d9_lord_is`, `same_sign_d9`, `points_total`, `sub_period_from_main`, `natural_enemy`                                                                                                                                                                                                                                                                           | Groups C, D, F and G. The language stays closed: no formulas, no free text                                |
| **Opposites of one planet cancel.** If one planet rules two houses and its verses say opposite things **about the same matter**, such as money, neither is shown, and one sentence says why. About different matters both stay, as the text says. This covers the new group A and the seven older rules from the same chapter. A general rule does not come back in their place | BPHS 24.146-147 ✓. In up to about 15% of charts. Today's engine does not know this                        |
| Two rules that can never be true together need no note on how they fit                                                                                                                                                                                                                                                                                                          | Otherwise every pair of places would need one                                                             |
| A special rule replaces a general one                                                                                                                                                                                                                                                                                                                                           | "The lord stands in the 9th" replaces "the lord is well placed". Nobody reads the same thing twice        |
| A release may have 28 saved parts instead of 16, and 448,000 characters instead of 256,000                                                                                                                                                                                                                                                                                      | The estimate is about 258,000. The numbering in the database leaves room for 32, so nothing changes there |
| `INTERPRETATION_VERSION` 2                                                                                                                                                                                                                                                                                                                                                      | A report says which engine made it                                                                        |

**48 more verses to read first:** a planet's other house can be the 3rd, 6th, 7th or 8th. We make no statements about those, but their verses count when opposites cancel. I read them in stage 2, so the share can rise.

The source also says that a strong planet gives the full result and a weak one a quarter. We do not measure that. One sentence in the report says so.

An older release still gives the same statements as before, except where that verse now cancels two of them. No real order exists.

## 6. A correction to an approved text

**While reading I found a gap in the first set.** The text on the main period of the 2nd lord (`period.second`) names only the pleasant verse, Phaladeepika 20.3. BPHS 48.2 speaks of hardship in the same period ✓. It also names fear of death, which we leave out. (The first new words hinted at that and could frighten a reader. Since the [audit](../audit-2026-12-25.md) they say only that this text sees a difficult time.) The check in Phase 09 did not find this. The new version says that the texts differ, like the one for the 11th lord already does, and that one gets BPHS 48.7 as a further source. Both need your approval again.

The first set is also checked against every verse read now. Anything else I find is listed for you.

## 7. Wording

- The rules of Phase 09 stay: no promise, no fear, no advice on investing, health or law, nothing to buy.
- **Difficult statements are shown, gently.** In the trial about one statement in three was difficult or neutral, and 46% of the main periods were difficult by the old rules. Leaving them out would be dishonest. Each says what the text sees, that it is no verdict, and never frightens.
- **Against monotony:** 18 sentences that all begin with "A classical text links this" are tiring. No more than two statements in a chapter may begin with the same four words. A test checks this for the 12 made-up births in both languages.
- Difficult words are explained where they first appear.

## 8. Checks before you are asked

1. I write rule, English and Hindi from the verse.
2. **Separate agents** that did not write them compare each rule with the Sanskrit, each English text with the verse, and each Hindi text with the English. They do not see earlier results.
3. The free Groq model reads all new texts as a second company's opinion.
4. Code checks blocked words, glossary, length and both languages.
5. Another agent reads three complete made-up reports in both languages from start to end: repetition, contradictions, tone.
6. **What cannot be confirmed is taken out.** Then I tell you in plain words what was found, and ask for your approval.

**What this cannot prove:** that astrology is true, that customers like the text, or that the Hindi sounds natural to everybody. A person you trust should still read the Hindi before real customers do.

## 9. Tests and stages

| Stage | Work                                                                                            | Can run beside |
| ----- | ----------------------------------------------------------------------------------------------- | -------------- |
| 1     | Engine changes with tests                                                                       | 2              |
| 2     | Rules and texts, groups A to G, in both languages                                               | 1              |
| 3     | Separate checks, Groq reading, corrections, second check of what changed                        | 4              |
| 4     | Money-house table, chapter openings, `/admin/content` with about 167 rules on phone and desktop | 3              |
| 5     | Measure again with the real engine, three complete sample reports, security review              | -              |
| 6     | Appwrite steps, full check, documents, pull request, merge                                      | -              |

**Tests:** every rule once true, once false, once unknown and once on a border · the count of each rule against a second, separately written program · every group with missing findings · one planet with opposite verses · all 144 places of the lords, so that none is mixed up · 5,000 births without a crash, a conflict or an empty report · an approximate time never shows C, F or G · no blocked word in any finished report · an older release still works · the largest release can be saved and read back · no personal data in logs.

**Threats:**

| Threat                                      | Answer                                                                             |
| ------------------------------------------- | ---------------------------------------------------------------------------------- |
| A wrong verse behind a statement            | Separate check against the Sanskrit. A fixed table of all places is tested         |
| Many texts are approved without being read  | I say so openly. The release stays marked `test`, and real customers cannot get it |
| A larger release slows or breaks publishing | Tested at full size on the computer and on `arthaveda-dev`                         |
| Frightening text about a difficult period   | Blocked words, separate check, complete reading                                    |
| Chart data reaches Groq                     | Only general texts are sent, as in Phase 10. The locks there stay                  |

## 10. Appwrite steps

On `arthaveda-dev` only, after the local stages pass.

| #   | Step                                                                                                                          | Changes                  | Undo                                                              |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------- |
| S1  | Read only: structure and row counts                                                                                           | None                     | Not needed                                                        |
| S2  | Made-up content of full size under a separate `test` name: import, approve by a made-up person, publish, read back, roll back | Test rows                | S3                                                                |
| S3  | Delete exactly those rows and compare with S1                                                                                 | Test rows gone           | Cannot be undone. Only rows this run created                      |
| S4  | Import the new and corrected texts as **Checked by AI**                                                                       | About 430 rows that stay | Withdraw, or delete exactly these rows while no release uses them |

**Not touched:** existing rows, your account and authenticator, keys, Functions, active configuration. Approving comes later and only with your separate yes. Publishing is not part of this plan.

## 11. Free AI requests

| Provider and model         | Purpose                                                         | Content                 |   Most |
| -------------------------- | --------------------------------------------------------------- | ----------------------- | -----: |
| Groq `openai/gpt-oss-120b` | Read all new and changed texts, 8 pairs at a time               | General texts, no chart |     20 |
| The same                   | Texts with planted mistakes, to see whether it still finds them | Made-up                 |      4 |
| The same                   | Corrected texts once more, and lost answers                     | General texts           |     16 |
| **Together**               |                                                                 |                         | **40** |

The free plan allows 100 a day. The account is on the Free plan, without payment details. The tool stops at the first sign of billing. Numbered places as in Phase 10 make 41 impossible. Gemini is not used, because it was slow and answered only 10 of 21 requests.

## 12. Not in this step

- Transits, annual charts, professions in detail, marriage, health, other products and languages
- Page layout, price, product promise and saving reports (Phase 11), PDF (Phase 12)
- AI writing for customers, publishing, real orders, paid calls, deployment

## 13. Decisions

| #   | Question                                      | I recommend                                          | Other way                                                                            |
| --- | --------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | How much do we add?                           | **All seven groups**, about 136 rules                | Only group A: about 7 statements in a typical report. Less to check, but still short |
| 2   | Do we show difficult statements?              | **Yes, gently**                                      | Only good ones: pleasant, but one-sided and dishonest                                |
| 3   | May the free Groq model read the new texts?   | **Yes, at most 40 requests**                         | Only my own kind of AI checks them                                                   |
| 4   | May I correct the approved text of section 6? | **Yes**, with your approval of the new version later | Leave it: the text stays one-sided                                                   |

## 14. Sample chapter

**An example, not approved.** The made-up birth R9 with an exact time. A separate agent checked a first version. I corrected what it found, and the corrected version has not been checked again.

**Today, the whole chapter "Work and income":**

> The lord of your tenth house, the house of work, is strong, and at ease by its sign in the birth chart or in the finer D9 chart. A classical text links this with good work and a good name.

**With the second set:**

<!-- sample:en -->

> This chapter looks at two houses: the tenth, which stands for work, and the eleventh, which stands for gains.
>
> **Your house of work**
>
> The lord of your tenth house stands in its own house. A classical text links this with skill in many kinds of work, with drive, happiness and truthfulness.
>
> This planet is Venus, and Mercury stands beside it. For such company in a good house, the same text speaks of gains in trade and from public offices.
>
> For Mercury in this house, one old text speaks of undertakings that succeed and of learning. Another names comfort and courage. For Venus, one text names wealth, and another a good name and a pleasant way of earning.
>
> Which kind of work? The old texts read this from the finer D9 chart, and they know more than one way to do it. Counted from your ascendant, it leads to Mercury. For Mercury they name writing, calculation, poetry and crafts. In today's words, we would say work with language, numbers or skilled hands. Take it as something to think about, not as advice to change your work.
>
> **Your house of gains**
>
> The Sun stands in your eleventh house. Two classical texts see this as a sign of much wealth. That is what the tradition says, not an estimate of any amount.
>
> Rahu is there too. A later text links this with prosperity. The older one does not speak of Rahu here.

<!-- sample:hi -->

> इस अध्याय में दो भावों पर विचार किया गया है: दसवाँ भाव, जो कर्म यानी काम-काज का है, और ग्यारहवाँ भाव, जो लाभ का है।
>
> **आपका कर्म भाव**
>
> आपके दसवें भाव का स्वामी अपने ही भाव में है। एक शास्त्रीय ग्रंथ इसे कई तरह के कामों में कुशलता, पराक्रम, सुख और सच्चाई से जोड़ता है।
>
> यह ग्रह शुक्र है, और बुध इसके साथ है। अच्छे भाव में ऐसे साथ के लिए यही ग्रंथ व्यापार में और सरकारी कार्यालयों से लाभ की बात करता है।
>
> इस भाव में बुध के लिए एक पुराना ग्रंथ आरंभ किए कामों की सफलता और विद्या का उल्लेख करता है। दूसरा ग्रंथ सुख और साहस का उल्लेख करता है। शुक्र के लिए एक ग्रंथ धन का, और दूसरा अच्छे नाम तथा सुखद आजीविका का उल्लेख करता है।
>
> किस तरह का काम? पुराने ग्रंथ इसे सूक्ष्म नवांश कुंडली से देखते हैं, और इसके एक से अधिक तरीके बताते हैं। लग्न से गणना करने पर यहाँ बुध आता है। बुध के लिए वे लेखन, गणना, काव्य और शिल्प का उल्लेख करते हैं। आज की भाषा में हम इसे भाषा, संख्याओं या हाथ के हुनर का काम कहेंगे। इसे सोचने की एक दिशा समझें, काम बदलने की सलाह नहीं।
>
> **आपका लाभ भाव**
>
> सूर्य आपके ग्यारहवें भाव में है। दो शास्त्रीय ग्रंथ इसे बहुत धन का संकेत मानते हैं। यह परंपरागत कथन है, किसी रकम का अनुमान नहीं।
>
> राहु भी वहीं है। बाद का एक ग्रंथ इसे समृद्धि से जोड़ता है। उससे पुराना ग्रंथ यहाँ राहु की बात नहीं करता।

<!-- sample:end -->

The statement of today stays and comes last. It is left out here because it is already shown above.

**"Your money houses" for the same birth:**

| House              | Sign        | Its lord | Stands in house |
| ------------------ | ----------- | -------- | --------------: |
| 2, savings         | Virgo       | Mercury  |              10 |
| 4, home            | Scorpio     | Mars     |               2 |
| 5, a helpful house | Sagittarius | Jupiter  |               3 |
| 9, fortune         | Aries       | Mars     |               2 |
| 10, work           | Taurus      | Venus    |              10 |
| 11, gains          | Gemini      | Mercury  |              10 |
| 12, spending       | Cancer      | Moon     |               4 |

## 15. What the separate check found

Two agents that did not write this plan checked it on 25 December 2026. One read the Sanskrit and the sample again, the other calculated the numbers with its own program. Their main findings, all corrected above:

| Found                                                                                              | Correction                                                                                       |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Three wrong places in the table of group A, and five doubtful ones or wrong reasons                | Two taken out, others moved or explained. I also took out two that speak of a son or of marriage |
| The text takes away only **good** results in a lowest sign, not all                                | Difficult statements stay                                                                        |
| One combination was described as wealth. The verse speaks of supporting others                     | The new wording says exactly that                                                                |
| "Both texts agree" on the good houses for a period was not shown                                   | Marked as our own narrow reading. Two exceptions of the source added                             |
| Opposites cancel only about the same matter, and other houses of the planet count too              | Rule changed, and 48 more verses are read first                                                  |
| A shorter period of an enemy planet is not "easier"                                                | Nothing is said then                                                                             |
| The sample lacked a statement on trade that this birth gets, and joined two sources into one claim | Added and separated                                                                              |
| "काम का भाव" can be understood as the house of desire. Some sentences sounded translated           | Reworded                                                                                         |

**Not checked again:** Phaladeepika 19 for the nine planets. It was read by one agent only. The checks of [section 8](#8-checks-before-you-are-asked) cover every rule and text before anything is offered for approval.

## 16. What was built differently

- **Four new tests instead of five.** `sub_period` does what `sub_period_from_main` and `natural_enemy` were meant to do.
- **Opposites cancel in 34% of charts, not in 15%.** The 48 further verses made the difference, as section 5 expected.
- **Median 16 statements instead of 17**, because rules became stricter in the checks.
- **Main periods in 65% of reports instead of 92%.** Where the old texts disagree or a verse has a condition that we cannot check, the report says nothing.
- **Seven chapters have opening sentences, not six.** The sentence about helpful and difficult signs and the one about cancelling are said once in a report, not in every chapter.
- The chapter "Strengths and weaknesses" is now called "Strengths and points for care".
