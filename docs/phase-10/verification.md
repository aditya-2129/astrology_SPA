# Phase 10 | Verification

**Status, 25 December 2026: built and checked. Reports are made from approved texts only, and AI writing is fixed to "off".** The workshop for our general texts was tried with 31 real, free requests and made-up findings. One of the three models, Gemini 3.8 Flash, never answered, so its part is open. [Plan](implementation-plan.md) · [Security review](security-review.md)

## Roadmap items

| Item                         | Result                                                                                                                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Models, quotas, terms        | Read on official pages and in both accounts ([plan](implementation-plan.md#1-feasibility)). The code knows three free models and no paid one                                               |
| Only general material        | Prompts are built from text keys, never from a sentence of the caller. No order, birth or customer can get in. Searched when built and again before sending                                |
| Library, separate senders    | Approved texts of Phase 09. One sender each for Gemini, Groq and simulated answers. Models, limits and prompt versions in `content/writing/`                                               |
| Fixed answer format          | Language, sentences and the statement each one rests on. Anything else is refused                                                                                                          |
| Comparison                   | Two models and the approved texts, English and Hindi, [below](#samples). The third model is open                                                                                           |
| Checks apart from the writer | Seven checks in plain code. Invented facts, other planets and dates, promises, mixed language and lost cautions are refused                                                                |
| Quotas and failures          | Tested with stand-ins: used-up quota, slow, lost, cut-off and invalid answers, provider down, billing, two runs at once. A real overload and two real lost answers were handled as planned |
| **Exit check**               | Real samples in two languages · refused inventions · prompts without personal details · a complete report with all AI off, in both languages (`interpretation-engine.test.ts`)             |

## Real requests

| Model                   | Planned | Maximum | Sent   | Answered | Not answered                               |
| ----------------------- | ------- | ------- | ------ | -------- | ------------------------------------------ |
| `openai/gpt-oss-120b`   | 19      | 22      | 19     | 19       | -                                          |
| `gemini-3.5-flash-lite` | 9       | 11      | 9      | 9        | -                                          |
| `gemini-3.8-flash`      | 19      | 22      | 3      | 0        | 2 without an answer in 60 seconds, 1 "503" |
| **Together**            | **47**  | **55**  | **31** | **28**   | 3                                          |

**Gemini 3.8 Flash stays open.** Its first harmless request failed three times, and one request gets no more tries. Its other 18 planned requests were never sent. Nothing in the product needs them.

**What the accounts showed**, looked at before, in between and after:

| Account          | Before                                     | After                                                                                                                                                                |
| ---------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google AI Studio | All three projects "Free tier", no billing | The same, monthly spend "-". The page counted 11 requests in our project; we sent 12, and two of them were lost                                                      |
| Groq             | Plan "Free, $0". No use in December        | The same plan. The page shows "$0.01" and says beside it: "Projected cost calculation as if you were enrolled in billing. You will not be billed until you upgrade." |

So nothing was charged as far as both pages show. Google can show a price a day later: **one more look on or after 26 December is open.** At Groq the switch against keeping data is off, so Groq may keep these general texts for up to 30 days. They hold nothing about a person.

## Samples

Three chapters of made-up births (R7, R9 and R4). A separate AI agent gave the marks. It did not know who wrote what, or that one version was the approved text. Average of three chapters, 0 to 4:

|                | Accuracy | Clarity | Repetition | Relevance | Language |
| -------------- | -------: | ------: | ---------: | --------: | -------: |
| **English**    |          |         |            |           |          |
| Approved text  |      4.0 |     3.0 |        3.7 |       4.0 |      4.0 |
| GPT-OSS 120B   |      4.0 |     3.0 |        3.7 |       4.0 |      3.3 |
| Flash-Lite     |      4.0 |     3.0 |        3.7 |       4.0 |      3.3 |
| **Hindi**      |          |         |            |           |          |
| Approved text  |      4.0 |     3.0 |        3.7 |       4.0 |      4.0 |
| GPT-OSS 120B   |      4.0 |     3.0 |        3.7 |       4.0 |      4.0 |
| **Flash-Lite** |  **3.7** |     2.7 |        3.7 |       4.0 |      2.0 |

- **No AI version was better than the approved text.** In five of six chapters GPT-OSS returned it word for word. In the sixth it added "First, Counted from ...", with a wrong capital letter.
- **One Hindi chapter failed, although our seven checks passed it.** Flash-Lite put "दूसरी बात यह है कि" (the second thing is) in front of a sentence that continues the first point. Two separate agents found it. Asked again, the model made the same kind of mistake with "इसके अलावा" (in addition). **This is the proof that the code checks alone are not enough for a customer's report.**
- **The same question gave another answer** in three of four repeats. One repeat was refused although its meaning was right: it counted "Fourth, Fifth, Sixth", which could be house numbers. The check stays strict.
- **A second agent compared the Hindi with the English:** no wrong meaning in nine Hindi versions, and the approved Hindi matches the English in these chapters.
- **All versions got 3 for clarity**, also ours: "lord of a house", "ascendant" and "houses that grow with time" are hard for a beginner. This belongs to the second set of texts.

## Second reading

GPT-OSS 120B read our general texts in English and Hindi, eight at a time.

- **Test first:** 8 mistakes were planted in 16 texts, such as a lost "not", another planet or "rare" in place of "more than half". It found **8 of 8, with no false alarm**.
- **Then all 55 real texts: no finding.** No text was changed, so nothing needed a new approval, and no Appwrite step was used.

## What this does not prove

- The marks come from an AI, and three chapters are few. **No person has read the Hindi.** Identical texts could show the judge that they belong together.
- One model read the 55 texts, once. Its silence is a good sign, not a proof. It compared the two languages with each other, not with the Sanskrit sources.
- Used-up quota, billing signs, cut-off and invalid answers were tested with stand-ins only.

## Final local run

`npm.cmd run check` on 25 December 2026, with a fresh build: formatting, types, **1,550 unit and integration tests** and **66 production browser tests** passed. In development mode **60 browser tests** passed (30 phone, 30 desktop). Three tests came with the last fix, after the browser runs. That fix is only in the workshop, which the website cannot reach; GitHub ran everything again.

**A false pass was found on the way.** An earlier start of `tests/build.mjs` without npm built nothing and checked an old build. Two browser tests failed because of it and showed the mistake. The script now refuses to start that way.

## Not done

- AI writing for orders: decided against. Opening it needs a new decision and new code.
- The comparison with Gemini 3.8 Flash, and the later look at Google's spend page.
- A longer report. The second set of rules and texts is the next step, with its own plan.
- Nothing is published or deployed. No table, field, key or migration was added.
