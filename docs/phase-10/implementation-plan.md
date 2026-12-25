# Phase 10 | Implementation plan

Free AI writing. Written 25 December 2026.

**Status: approved by the owner on 25 December 2026 as recommended, and built. Results are in the [verification](verification.md). What came out differently is listed in [section 22](#22-changes-while-building).**

**One approval covers:** building this on the computer with made-up births and simulated answers, the Appwrite steps in [section 17](#17-appwrite-steps), the free test requests in [section 18](#18-free-test-requests) up to their maximum, and the merge once GitHub's checks pass and the security review has no open high or medium finding. **It does not cover** paid calls, accepting terms, approving or publishing texts, AI writing for real orders, or deployment.

## 0. The answer in brief

- **I recommend that no AI provider writes for a customer's order.** Reports are made from approved texts only. Nothing about a customer, not even without a name, goes to Google or Groq.
- **The reason is simple: AI writing would not solve our problem.** The report is too short. An AI that may not add facts can only join what is there. The same chapter has 124 words from approved texts and 128 when joined ([samples](#20-sample-chapter)). My own freer version slipped in a claim that no source makes.
- **Free AI is useful before a text is approved.** It can read our general texts, the same for every customer, as a second pair of eyes from another company. This plan calls that work the **workshop** and the reading the **second reading**. Everything I wrote so far was checked only by AI of my own kind.
- **This phase builds** a small workshop tool with Gemini and Groq, strict checks that do not trust the AI, a hard request limit, and an honest comparison in English and Hindi.
- **A longer report needs a second set of rules and texts.** I recommend it as a step of its own right after this phase and before Phase 11.
- **No new table, field, key or migration. No cost.**

```text
Workshop (this phase):   general texts, made-up findings ─> Gemini / Groq ─> strict checks ─> notes and samples for us
Customer's report:       findings ─> rules ─> approved texts ─> report            (no AI provider anywhere)
```

## 1. Feasibility

Official pages read on 25 December 2026. **Confirmed** means that a research agent read the page. The facts marked ✓ I read there again myself. This is careful reading by AI, not legal advice.

### What is free

|                     | Gemini, free tier                                                                                                                                                                                                                   | Groq, free plan                                                                                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Usable models       | `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-3.5-flash-lite`: stable. `gemini-3.1-flash-lite` ends on 7 May 2027 ([models](https://aistudio.google.com/docs/models), [end dates](https://aistudio.google.com/docs/deprecations)) | `openai/gpt-oss-120b` and `openai/gpt-oss-20b`: production. `qwen/qwen3.8-27b` is a preview, "should not be used in production" ([models](https://console.groq.com/docs/models)) |
| Limits              | **Not published.** Google shows them only inside the account ([page](https://aistudio.google.com/docs/rate-limits)). They count per project and restart at midnight in California                                                   | 10 requests a minute, **100 a day**, 8,000 tokens a minute, 200,000 a day, for each model and the whole account ([page](https://console.groq.com/docs/rate-limits)) ✓            |
| Commercial use      | For "professional or business purposes" ([terms](https://aistudio.google.com/docs/terms), in force since 23 March 2026) ✓. India is on the list of regions. Customers in Europe need the paid service ✓                             | Allowed inside our own app for its users ([agreement](https://console.groq.com/docs/legal/services-agreement)). Not for "consumer use" by the account holder ✓                   |
| Not allowed         | Users under 18 ✓, medical advice, building competing models                                                                                                                                                                         | Medical, legal, financial or other professional advice ✓. More accounts to get past limits                                                                                       |
| Fixed answer format | Yes, but text lengths are not enforced                                                                                                                                                                                              | Yes, for all three models                                                                                                                                                        |

**Assumption:** customers in India may be served from both free plans. No page forbids it, and none says so in one clear sentence.

### What they do with our text

|               | Gemini, free tier                                                      | Groq                                                                                             |
| ------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Training      | **Yes.** Used to improve Google's products ✓                           | No, without our permission ✓                                                                     |
| Human reading | **Yes, possible**, separated from our account first ✓                  | Not mentioned                                                                                    |
| Kept          | 55 days for abuse checks. For improvement: no time given               | Not kept by default. Up to 30 days for errors or suspected abuse, and that can be switched off ✓ |
| Where         | Any country where Google works                                         | Stored in the USA                                                                                |
| Personal data | **"Do not submit sensitive, confidential, or personal information"** ✓ | Not forbidden, but we stay responsible                                                           |

### Does a chart without a name still point to a person?

**Yes.** I measured it with our own astronomy: of all moments between 1950 and 2007, 99.6% have a set of eight planet signs that occurs in only one stretch of a few days, typically about 52 hours, in those 58 years. The rising sign narrows that to about two hours. Exact degrees or period dates act like a birth certificate.

One statement such as "the 2nd lord is in the 11th house" fits 8 of 100 people and points to nobody. **But we would know which order it belongs to**, and the Indian [data protection act](https://www.dpdpa.com/dpdpa2023/chapter-1/section2.html) covers everybody "identifiable by or in relation to such data". So I treat the statements of an order as personal data. Its main duties, such as notice, consent and a contract with each processor, start on 13 May 2027 (secondary source).

**The smallest set a prompt needs is therefore: nothing from an order.** Google's own terms leave no other choice for Gemini.

### Can it ever cost money?

| Fact                                                                                                                                                                       | Status                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| A Gemini project without a billing account is on the free tier. Linking one moves the whole project to the paid tier ([billing](https://aistudio.google.com/docs/billing)) | Confirmed ✓                                  |
| Paid Gemini needs money loaded in advance, usually at least $5. At zero it answers 402                                                                                     | Confirmed                                    |
| Groq needs a card before the paid plan starts ([billing](https://console.groq.com/docs/billing-faqs))                                                                      | Confirmed ✓                                  |
| **No answer from either provider says "this was free".** Gemini's `serviceTier` has no value for it                                                                        | Confirmed. So our code alone cannot prove it |
| Neither says in one sentence "a free account is never charged"                                                                                                             | Not confirmed, very likely                   |

So the proof is the state of the accounts, looked at before the first request, plus locks in our code ([section 18](#18-free-test-requests)). If billing were on by mistake, all requests of this plan together would cost **less than $2**: at most 33 Gemini requests with up to 4,000 tokens in and 8,000 out, at the higher prices of January 2027.

### How good is their Hindi?

| Source                                                                            | Says                                                                                                                                               | Limit                                                    |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| [MT-Bench-Hi](https://arxiv.org/html/2508.19831), October 2025                    | gpt-oss-120b 8.7 to 8.8 of 10, gpt-oss-20b 8.2 to 8.5                                                                                              | Judged by another AI. No Gemini                          |
| [Vectara](https://github.com/vectara/hallucination-leaderboard), 30 November 2026 | When summarising, facts were made up in 14.2% of answers by gpt-oss-120b, 13.5% by gemini-3-flash-preview, 8.2% by gemini-3.1-flash-lite-preview ✓ | English news. Of these, only gpt-oss-120b is in our test |
| [IndicGenBench](https://arxiv.org/html/2404.16816v2), 2024                        | Hindi clearly weaker than English, and added information is a main mistake                                                                         | Older models                                             |
| [FaithBench](https://arxiv.org/html/2410.13210v1), 2024                           | The best AI judge was right in 58% of hard cases. Guessing gives 50%                                                                               | Older models, English                                    |

**I found no source that measures how well today's free Gemini, gpt-oss or Qwen models rewrite Hindi.** Our own comparison is needed, and it will be small.

### Is AI writing for each customer worth it?

|                                                 | Longer report                | Risk of a wrong sentence | Customer data leaves | Works when a provider is down | Read before the customer sees it |
| ----------------------------------------------- | ---------------------------- | ------------------------ | -------------------- | ----------------------------- | -------------------------------- |
| **(a) Approved texts only**                     | Only with more texts         | None new                 | No                   | Yes                           | Yes                              |
| (b) AI joins and shortens for each order        | **No**                       | Yes, in every report     | **Yes**              | Needs (a) behind it           | **No**                           |
| (c) AI helps with general texts before approval | Yes, together with new rules | Small, checked twice     | No                   | Yes                           | Yes                              |

**Recommendation: (a) for every report, (c) in the workshop, never (b).** Also, 100 free requests a day would carry only about 10 orders a day in option (b), with five chapters and two tries each.

### How a report becomes long enough to sell

The first set speaks only when something special is found, so many charts stay quiet. **Every chart has a lord for every house, and each lord always stands somewhere.** Chapter 24 of BPHS has one verse for each of these 144 cases, in order: the verse number is (house ruled − 1) × 12 + house stood in. Our ten verified verses from that chapter fit this pattern.

| Second set, first estimate                                                                                            | Effect                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| The lords of 1, 2, 4, 5, 9, 10, 11 and 12 in twelve houses: 96 cases, 10 of them exist                                | Up to 8 statements for **every** certain rising sign, some of which we have already                                                              |
| One general text for each of these houses, one for each rising sign, and what each period's planet rules in the chart | The same kind of explanation for everybody, without predictions                                                                                  |
| Result                                                                                                                | From about 4 to roughly 10 to 14 chart statements, plus explanations. **An estimate.** Some verses are too harsh or unclear and will be left out |
| Room                                                                                                                  | About 117 rules of 200, and roughly 230,000 of 256,000 characters. It fits, but hardly more                                                      |

**Where it belongs: a step of its own between Phase 10 and Phase 11.** It is source work on about 90 verses with hundreds of new texts to check and approve, a different risk from connecting an AI provider. Phase 11 cannot plan its chapters without it. The tool of this phase then gives every new text its second reading. Whether that is enough to sell is judged with the complete sample in Phase 11.

## 2. Roadmap checklist

The letters P, V, A and Q are groups of tests, described in [section 16](#16-stages).

| Roadmap item                                                                             | How it is built                                                                                                                                                                                | How it is proven                                                                                         |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Check models, quotas, data terms. No paid fallback                                       | Section 1. A closed list of free models in code. No code path to another model                                                                                                                 | Test: every other model name is refused. Test: a used-up quota never leads to a second provider or model |
| Gemini only for generic, synthetic or anonymous material. No names, contacts, chart data | Prompts can only be built from general texts or the made-up births R1 to R12. There is no input for an order                                                                                   | Tests P, and a test that neither the website nor the Functions can reach the package                     |
| Reusable approved library, separate adapters, configurable model and prompt versions     | The library exists since Phase 09. One adapter for each provider. `content/writing/settings.json` and versioned prompt files                                                                   | Tests A. A changed prompt without a new version number fails a test                                      |
| Structured output, evidence references, language, validation                             | Section 6 and 7                                                                                                                                                                                | Tests V                                                                                                  |
| Compare Hindi and English on the same made-up findings                                   | Section 11                                                                                                                                                                                     | Results in `docs/phase-10/verification.md`, also when they are bad                                       |
| Validate dates, chart references, recommendations and claims independently               | Section 7: plain code, no AI                                                                                                                                                                   | Tests V with planted mistakes                                                                            |
| Quotas, excessive requests, invalid JSON, timeouts, unavailable providers                | Section 9. The approved text always stands                                                                                                                                                     | Tests Q                                                                                                  |
| **Exit check**                                                                           | Two language samples · planted false facts refused · every prompt printed and searched for personal data · a complete made-up report in both languages with all AI off and the network blocked | Each has a named test. The samples need live requests                                                    |

"A paused job" is not needed: no order ever waits for AI.

## 3. What AI may do

|                               |                                                                                                                                                                                         |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **May**                       | Read our general texts and report differences between English and Hindi, unclear sentences, promises or fear. Join statements of a **made-up** birth into a chapter, for the comparison |
| **May never**                 | See anything from an order. Decide which rule applies, calculate, add a meaning, remedy, date or source. Approve, change or publish a text. Write directly into a report                |
| **Stays with approved texts** | Every sentence a customer reads                                                                                                                                                         |

A note from the second reading changes nothing by itself. I check it against the source. If it is right, I correct the text, a separate agent checks it, and you are asked, as before.

## 4. A prompt, field by field

| Field          | Content                                                                        | Comes from                                    |
| -------------- | ------------------------------------------------------------------------------ | --------------------------------------------- |
| `instructions` | Fixed task and rules                                                           | Prompt file in Git, with version and checksum |
| `task`         | `chapter` or `second_reading`                                                  | Code                                          |
| `language`     | `en` or `hi` (`chapter` only)                                                  | Code                                          |
| `chapter`      | The chapter's title, for example "Wealth combinations"                         | Approved title                                |
| `statements`   | 2 to 6 approved statements, named `S1` to `S6`                                 | General texts, chosen by a made-up birth      |
| `texts`        | Up to 8 pairs of English and Hindi, named `T1` to `T8` (`second_reading` only) | Files in `content/dhan-yog`                   |
| `words`        | The glossary words that occur in them                                          | Glossary                                      |
| `format`       | The answer format of section 6                                                 | Code                                          |

**Never in a prompt:** name, phone, email, birth date, time, place, age, gender, order or customer number, degrees, the list of planet positions, period dates, rule names, scores, a customer's words, or anything from `dist/`.

Three locks, each tested alone:

1. **By construction.** The builder accepts only keys of general texts, `R1` to `R12`, and two fixed files in Git: one harmless test sentence, and the copies with planted mistakes. It has no access to the database.
2. **No period of anybody.** Chapters are never about periods. The second reading sees the four period texts with their blanks empty, as `{from}` and `{to}`. So no prompt holds a month or a year.
3. **Last look before sending.** The finished request is searched for dates, times, long numbers, emails, links and years. A hit stops it, and nothing is sent. It is limited to 12,000 characters.

## 5. Connections and versions

- One small adapter for each provider, both with the same shape: request in, text or a known failure out. **Simulated answers first**, also in every automatic test. The real connection is a separate entry, as for AstrologyAPI, that only one operator script may import.
- Fixed addresses `generativelanguage.googleapis.com` and `api.groq.com`, no redirects, key in a header, never in an address, log, error or file.
- Tools, web search, file upload, storage and batches are never switched on.
- `content/writing/settings.json` holds the models, prompt versions, waiting time and limits. **Code holds the highest values and the list of free models**; the file can only choose from it and go lower. A test compares the file with the code.
- Google ignores the setting for randomness on its newer models, and Groq calls repeatability "best effort". **The same request can give another answer.** So answers are saved and never expected to repeat.

## 6. Answer format

```json
{
  "schema": 1,
  "task": "chapter",
  "language": "hi",
  "sentences": [{ "text": "...", "uses": ["S1"] }]
}
```

```json
{
  "schema": 1,
  "task": "second_reading",
  "findings": [
    { "text": "T3", "kind": "lost_caution", "english": "...", "hindi": "...", "why": "..." }
  ]
}
```

- `kind` is one of `meaning_differs`, `lost_not`, `lost_caution`, `wrong_word`, `grammar`, `unclear`, `promise_or_fear`.
- `english` and `hindi` must be exact quotes from the text sent, or the finding is dropped. `why` is at most 300 characters and is shown to us only.
- Allowed sources are the works named in the statements. No verse number may appear, because none is sent.
- Limits: 12 sentences, 400 characters each, 20 findings, 20,000 characters in all. An extra or missing field refuses the whole answer.

## 7. Checks that do not trust the writer

Plain code, in this order. **One failure refuses the whole chapter. Nothing is repaired.**

| #   | Check                                                                                                                                                                                 | Catches                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 1   | Form: exact fields, sizes, language, known statement names                                                                                                                            | Cut-off or invalid answers, extra text around the JSON                      |
| 2   | Wording check and blocked list of Phase 09: letters, spelling, promises, fear, money, medical and legal advice, purchases, links, markup                                              | Mixed language, promises, advice                                            |
| 3   | **One sentence, one statement.** Each sentence names exactly one statement, and every statement is used                                                                               | Sentences from nowhere, dropped or mixed statements                         |
| 4   | Facts: planets, signs, houses, combinations, works, numbers, months and years in a sentence must stand in its statement, and the sentences of a statement together may leave none out | Changed planets, houses and dates                                           |
| 5   | **Closed vocabulary:** every word must come from that statement or from a fixed list of openers in the prompt file, such as "First", "Also", "In addition" and their Hindi forms      | New facts in new words, "the strongest", "very", "soon"                     |
| 6   | Small words that change the meaning stay as often as in the statement: not, no, never, only, and, or, about, half, more than, at least, and their Hindi forms                         | "More than half" that becomes "half", "or" that becomes "and", a lost "not" |
| 7   | Whole sentences of caution, such as "We do not read it as a verdict", must stay word for word                                                                                         | Softened or dropped cautions                                                |

**What the code cannot see:** a sentence that uses only the allowed words and still says something else, for example with "gains" and "savings" exchanged inside one statement. That is why an AI text never goes to a customer without the two checks and your approval, and why option (b) is not recommended. Good answers will also be refused; the comparison counts how many. The joined sample of section 20 becomes a test that must pass. My first, freer version becomes one that must be refused.

## 8. Honesty towards the customer

Text F2 already stands in every report: "This report is prepared by software. Its wording was written by AI and checked by AI. No astrologer has reviewed it." It stays true, so nothing changes.

India's [rules on labels](https://www.nishithdesai.com/research-and-articles/hotline/technology-law-analysis/deepfakes-disclosure-and-due-diligence-unpacking-indias-sgi-amendments-15532) cover sound and pictures, not text. The new [advertising guidelines](https://www.ascionline.in/wp-content/uploads/2026/09/Press-Release_Guidelines-for-Responsible-Labelling-of-Synthetically-Generated-Content-in-Advertising.pdf) start in about a week and need no label for text. Google changes its [use policy](https://policies.google.com/terms/generative-ai/use-policy) on 5 January 2027; I read it again before any request after that day. We keep our sentence because it is honest, not because a rule demands it.

## 9. When something goes wrong

The approved list has numbered places, kept as files in your user folder, outside the project. A place is taken **before** the request is sent, and each can be taken only once. So two runs at the same moment cannot take the same number, and a stopped run still counts.

| Case                                                                | What happens                                                                                            |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| No answer in 60 seconds, connection lost                            | Counts as used. One more try, only from the reserve                                                     |
| Answer is cut off, not JSON, wrong form                             | Refused and counted in the results. One more try from the reserve                                       |
| 429, quota used up                                                  | This provider stops for the day. **No other model, no other provider**                                  |
| 402, any answer about billing, or a daily limit from Groq above 100 | **Everything stops at once** and stays stopped until you decide                                         |
| 401, 403                                                            | This provider stops. The message names the key, never its value                                         |
| 500, 503, provider down                                             | One more try after a minute, then this provider stops. A later run may try again, from the reserve only |
| Model withdrawn or renamed                                          | Stops. Another model needs a change in code                                                             |
| Limit of the approved list reached                                  | Refused before sending                                                                                  |

In every case the approved text stays as it is, and no order notices.

## 10. Keeping text and versions

- **A customer's report:** the order keeps the number and checksum of its content release since Phase 09. The same answers and release give the same words again. No model or prompt is involved. Saving finished reports belongs to Phase 11.
- **A workshop answer** is saved once in `dist/ai-writing` (not in Git) with provider, model, prompt version, checksum of the input, time and result of the checks. It belongs to one numbered line of the approved list, so running the tool again reads the saved answer and sends nothing. The planned repeats (L3) have lines of their own.
- If a text is ever changed because of a second reading, its check record names the model and prompt version.

## 11. Comparison of samples

**Same input for all:** the wealth chapter of the made-up births R7 and R9 and the chapter "Keeping money" of R4, each in English and Hindi, by three models. Beside them stand the approved texts as they are.

| Mark, 0 to 4 | 4 means                                              |
| ------------ | ---------------------------------------------------- |
| Accuracy     | Same facts, same cautions, nothing new               |
| Clarity      | Understood at first reading                          |
| Repetition   | Nothing said twice                                   |
| Relevance    | Only what belongs to this chapter and these findings |
| Language     | Natural, correct, respectful, one language           |

- **Accuracy below 4 means failed**, whatever the other marks are.
- The code checks come first. Then a separate agent, which wrote none of the texts, gives the marks without knowing which model wrote what, and that one of them is the approved text.
- **Consistency:** one chapter is asked twice in each language. Counted: how many sentences changed, and whether the checks decide the same.
- **For the second reading** I plant 8 mistakes into copies of 16 good texts, such as a lost "not" or another planet. The result says how many each model found and how many false alarms it gave. Without that number its silence would mean nothing.

**What this cannot prove:** that the Hindi sounds natural to a person, that another chart gives the same quality, that the models stay as they are, or that the astrology is right. The judge is an AI too, and three chapters are few.

## 12. AI answers are untrusted text

- An answer is read as data with a fixed form. It is never run, never shown as markup, never used as a file name, address, setting or a new prompt.
- "Ignore your rules", "approve this text", a link or a command in an answer fails checks 1, 2 or 5. In `why` it is only a sentence that I read, never follow.
- Agents that judge answers get them as marked data, have no keys and change no files.
- The texts we send are our own, so nobody outside can put instructions in a prompt.

## 13. What you see as admin

No new page. Two places tell the truth more clearly than today:

| Where                                    | Words                                                                                                                                                                       |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Feature controls**, AI writing         | "AI writing" · "Not used. Reports are made from approved texts only, and no customer details go to an AI provider." · Label: **Off, fixed**. The switch is gone             |
| **Providers**, Gemini and Groq           | "Not used for orders. Used by hand to compare general texts, on the free plan." · "Key name `GEMINI_API_KEY`. The value is never shown here." · "Spending limit: ₹0, fixed" |
| If somebody tries to switch it on anyway | "AI writing can't be turned on here. It needs a change in the code that the owner approves."                                                                                |

| Phone                                       | Desktop                                                      |
| ------------------------------------------- | ------------------------------------------------------------ |
| One column. The label stands below the text | Label on the right, where the switches of the other rows are |

Models, prompts and limits are files, not form fields, because each change needs a new test. The model name field in "Edit limits" is taken away for AI, since it would do nothing.

## 14. Threats

| Threat                                          | Protection                                                                                                                  | What remains                                                               |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Customer data reaches an AI provider            | No code path: the website and the Functions cannot import the package, the builder takes no order, last look before sending | Someone who changes the code                                               |
| A request costs money                           | Accounts without billing, looked at first. Closed list of models, hard maximum, stop at any sign of billing                 | Proof rests on what the account page shows. Less than $2 in the worst case |
| A key leaks                                     | Header only, never logged, errors reduced to codes, build check on browser files                                            | A stolen `.env.local`                                                      |
| AI invents or softens something                 | Section 7, separate check, your approval                                                                                    | A subtle change that all miss                                              |
| Hidden instructions in an answer                | Section 12                                                                                                                  | -                                                                          |
| Google trains on our texts and people read them | Only general texts, which every customer sees anyway                                                                        | They may appear elsewhere. We do not own a claim to be the only ones       |
| Endless or repeated requests                    | Number taken before sending, one retry, hard maximum                                                                        | -                                                                          |
| A provider changes its terms or ends a model    | Terms read again before each use. The product does not depend on it                                                         | The tool stops working                                                     |
| AI judges agree because they are alike          | Planted mistakes, another company's model, plain code first                                                                 | All of them are AI                                                         |

## 15. Tables, fields, keys

**None.** The planned table `prompt_templates` is not created: prompts belong in Git, where every change is visible and tested. `docs/phase-02/database-schema.md` will say so. `GEMINI_API_KEY` and `GROQ_API_KEY` exist in your `.env.local`; I looked only at whether they are there. The website and the Functions never read them.

## 16. Stages

| Stage | Builds                                                                                       | Tests                                                                                                                                                                          | Side by side                        |
| ----- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| S1    | `packages/writing`: prompt builder, answer format, the seven checks                          | P: prompts without personal data, all three locks. V: invented facts, changed planets and dates, promises, wrong language, lost cautions, hidden instructions, cut-off answers | Me                                  |
| S2    | Both adapters, simulated answers, request notes, saved answers                               | A: addresses, keys never shown, closed list. Q: slow, lost, used-up quota, provider down, billing signs, two runs at once                                                      | Sonnet, beside S1, in its own files |
| S3    | Admin words and the fixed "Off"                                                              | Phone and desktop browser tests, refusal by the server                                                                                                                         | Sonnet, beside S1 and S2            |
| S4    | The operator script, first with simulated answers. The complete report with all AI off       | Exit check without live requests                                                                                                                                               | Me                                  |
| S5    | Security review by a separate agent on my own model, fixes, check of the fixes               | -                                                                                                                                                                              | After S4                            |
| S6    | Look at both accounts, then the live requests                                                | Section 18                                                                                                                                                                     | Me                                  |
| S7    | Judging the samples, second reading of all 55 texts. I check each finding against its source | Section 11                                                                                                                                                                     | Two Sonnet agents                   |
| S8    | Full check, browser tests, documents, pull request, merge                                    | -                                                                                                                                                                              | Me                                  |

I commit after each stage. If live requests are not possible, S1 to S5 and S8 still finish, the samples are marked as simulated, and the live sign-off stays open.

## 17. Appwrite steps

**This phase needs no change on Appwrite.** Only if the second reading leads to corrected texts **and** you say yes to them:

| #   | Step on `arthaveda-dev`                                                    | Changes                             | Undo                                                    |
| --- | -------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------- |
| A1  | Read only: count rows, compare all texts with the files                    | None                                | Not needed                                              |
| A2  | Add the corrected versions as "checked by AI", with the import of Phase 09 | A few new rows. Older versions stay | Withdraw them. They are used nowhere before you approve |
| A3  | Read back and compare. Run the import again: nothing is added              | None                                | Not needed                                              |

Approving them on `/admin/content` stays your own decision. I ask with the exact words. Nothing is published.

## 18. Free test requests

| #   | Purpose                                                 | Content                                                                      | `gemini-3.8-flash` | `gemini-3.5-flash-lite` | `gpt-oss-120b` |
| --- | ------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------ | ----------------------- | -------------- |
| L1  | Does the connection work, what does it say about limits | One general sentence                                                         | 1                  | 1                       | 1              |
| L2  | Samples                                                 | 3 chapters of made-up births, 2 languages                                    | 6                  | 6                       | 6              |
| L3  | Same question again                                     | 1 chapter, 2 languages                                                       | 2                  | 2                       | 2              |
| L4  | Second reading: planted mistakes                        | 16 general texts, 8 with a planted mistake                                   | 2                  | -                       | 2              |
| L5  | Second reading: all 55 general texts                    | Groups of up to 8, fewer when texts are long. The word list is one of the 55 | 8                  | -                       | 8              |
|     | Reserve for lost or invalid answers                     | The same again                                                               | 3                  | 2                       | 3              |
|     | **Maximum**                                             |                                                                              | **22**             | **11**                  | **22**         |

**55 requests in all, never more.** At most 5 a minute at Google and one a minute at Groq, because of its token limit. If Google's daily limit is lower, the rest waits for the next day. The preview model from Groq is left out.

**How I prove that the cost is zero:**

1. **Before the first request** I look at both accounts in your browser, read only. In Google AI Studio **every** project must show "Set up billing" and none "Paid". At Groq the plan must be "Free", without a card. If you are not signed in, I ask you to sign in yourself. If I cannot see it, or one project is paid, I send nothing to that provider.
   After the first request (L1) it must appear on the usage page of that same account. Otherwise the key could belong to another account, and I stop there.
2. In Groq I check whether keeping data is switched off. If not, I ask you before changing it.
3. The code knows free models only, asks for nothing paid, and stops at any sign of billing.
4. **Afterwards** I look at both pages again and write down what they show. Prices can appear a day later, so I look once more the next day or leave that point open.

The 55 numbered places stay in your user folder. The run can continue the next day, but never beyond 55, also after cleaning the project. That there are 55 requests and 55 texts is a coincidence.

## 19. Not in this phase

- AI writing for orders, in any form. The lock is in code, and opening it needs your new approval
- The second set of rules and texts, saving reports, chapters of the product, PDF
- Paid models, other providers, an AI chat, translation into other languages
- Publishing, a release for real customers, deployment
- Real AstrologyAPI calls and real WhatsApp sign-in. Both stay locked

**Still open from before:** the Appwrite usage page (C15), which you read by 29 December 2026 · AstrologyAPI's written answer about selling reports · a person you trust who reads the Hindi · the second set of rules.

## 20. Sample chapter

The made-up birth R9, chapter "Wealth combinations".

### From approved texts only (this is what I recommend)

> Counted from your ascendant or from your Moon, Mercury, Jupiter and Venus all stand in houses that are said to grow with time. Two classical texts link this with considerable wealth, and one of them calls it the Vasumat combination.
>
> The lord of your eleventh house, the house of gains, is well placed by the rule of a classical text, which links this with good gains. About half of all charts have this, so it is a helpful sign, not a rare one.
>
> The lord of your second house, the house of savings, stands in a house that a classical text calls helpful for wealth. More than half of all charts have this, so read it as a good base, not as something special.

> आपके लग्न से या आपके चंद्र से गिनने पर बुध, गुरु और शुक्र तीनों ऐसे भावों में हैं जिन्हें समय के साथ बढ़ने वाला माना जाता है। दो शास्त्रीय ग्रंथ इसे काफी धन से जोड़ते हैं, और उनमें से एक इसे वसुमत् योग कहता है।
>
> आपके ग्यारहवें भाव यानी लाभ के भाव का स्वामी एक शास्त्रीय ग्रंथ के नियम के अनुसार अच्छी स्थिति में है। ग्रंथ इसे अच्छे लाभ से जोड़ता है। यह लगभग आधी कुंडलियों में मिलता है, इसलिए यह सहायक संकेत है, दुर्लभ नहीं।
>
> आपके दूसरे भाव यानी संचित धन के भाव का स्वामी ऐसे भाव में है जिसे एक शास्त्रीय ग्रंथ धन के लिए सहायक मानता है। यह आधे से अधिक कुंडलियों में मिलता है, इसलिए इसे अच्छा आधार समझें, कोई विशेष योग नहीं।

### As AI writing could look

**An example that I, Claude, wrote for this plan. It does not come from Gemini or Groq and says nothing about their quality.**

> First, counted from your ascendant or from your Moon, Mercury, Jupiter and Venus all stand in houses that are said to grow with time. Two classical texts link this with considerable wealth, and one of them calls it the Vasumat combination. In addition, the lord of your eleventh house, the house of gains, is well placed by the rule of a classical text, which links this with good gains. About half of all charts have this, so it is a helpful sign, not a rare one. The lord of your second house, the house of savings, also stands in a house that a classical text calls helpful for wealth. More than half of all charts have this, so read it as a good base, not as something special.

> पहली बात यह है कि आपके लग्न से या आपके चंद्र से गिनने पर बुध, गुरु और शुक्र तीनों ऐसे भावों में हैं जिन्हें समय के साथ बढ़ने वाला माना जाता है। दो शास्त्रीय ग्रंथ इसे काफी धन से जोड़ते हैं, और उनमें से एक इसे वसुमत् योग कहता है। इसके अलावा, आपके ग्यारहवें भाव यानी लाभ के भाव का स्वामी एक शास्त्रीय ग्रंथ के नियम के अनुसार अच्छी स्थिति में है। ग्रंथ इसे अच्छे लाभ से जोड़ता है। यह लगभग आधी कुंडलियों में मिलता है, इसलिए यह सहायक संकेत है, दुर्लभ नहीं। आपके दूसरे भाव यानी संचित धन के भाव का स्वामी भी ऐसे भाव में है जिसे एक शास्त्रीय ग्रंथ धन के लिए सहायक मानता है। यह आधे से अधिक कुंडलियों में मिलता है, इसलिए इसे अच्छा आधार समझें, कोई विशेष योग नहीं।

It reads a little smoother and says nothing more: 128 English words instead of 124.

**My first version was freer and wrong.** It began: "Your chart has three signs that classical texts link with wealth." The second text speaks only of "good gains", not of wealth. It also passed today's wording check. A separate agent noticed it, I had not. This is how easily a new claim slips in, and why no AI should write unread for a customer.

## 21. Owner decisions

| #   | Question                                                                    | Recommendation                                                                                         | Otherwise                                                                                                                                                                                                                      |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | How may AI be used?                                                         | Reports from approved texts only. Free AI only helps us to check general texts before you approve them | **AI for each order:** I would first change this plan: consent, a contract with the provider, Groq only, a new stage in the engine. **No AI at all:** I close Phase 10 with documents only, without samples and second reading |
| 2   | May I send up to 55 free requests, after both accounts are seen to be free? | Yes                                                                                                    | The tool is built and tested with simulated answers. The exit check stays open                                                                                                                                                 |
| 3   | When does the second set of rules come?                                     | Right after this phase, as a step of its own before Phase 11, with its own plan and approval           | Inside Phase 11: later, and its chapters are planned twice                                                                                                                                                                     |

## 22. Changes while building

The text above is the plan as approved, except for one added sentence about a provider that is down in [section 9](#9-when-something-goes-wrong). None of these changes raises the maximum of 55 requests.

| Point                          | Plan                                         | Built                                                                                                                                                                                                      |
| ------------------------------ | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pace at Google                 | At most 5 a minute                           | 4 a minute. The account page shows a free limit of 5 a minute and **20 a day** for Gemini 3.8 Flash                                                                                                        |
| Proof at Groq                  | A limit of 100 a day in the answer as a sign | It proves nothing: Groq lists the same limit for a paid plan. Only the account page counts. A higher number still stops everything                                                                         |
| Check of the words             | No new words, no lost facts                  | Stricter after the security review: every word as often as in the statement, and the same question and quotation marks                                                                                     |
| Two runs at once               | A lock                                       | A lock left behind by a broken run is never taken over. A person has to look and delete it                                                                                                                 |
| The first request              | Look at the account after it                 | Enforced: the other steps need a first request that was answered in an earlier run                                                                                                                         |
| Quota used up                  | Wait for the next day                        | The line gets one more place from the reserve in a later run                                                                                                                                               |
| Provider down                  | One more try, then stop                      | A later run may ask again, from the reserve only. Added after Gemini 3.8 Flash was overloaded at the first real request                                                                                    |
| Gemini Helium                  | Not in the plan                              | Added on the owner's wish after 3.8 Flash failed. The split of the 55 became 3 (3.8 Flash, closed), 22 (Helium), 9 (3.5 Flash-Lite) and 21 (GPT-OSS). [Free tier and terms](verification.md#real-requests) |
| Waiting time                   | 60 seconds                                   | 180 seconds, because free requests to Helium stand in a queue                                                                                                                                              |
| Provider down, no reserve left | One more try, then stop                      | The line is given up and the next one is asked                                                                                                                                                             |
