# Phase 10 | Verification

**Status, 25 December 2026: built and checked. Reports are made from approved texts only, and AI writing is fixed to "off".** The workshop for our general texts was tried with 52 real, free requests and made-up findings. Gemini 3.8 Flash never answered. On the owner's wish Gemini Helium took its place; it answered 10 of 21 requests, so its part is not complete. [Plan](implementation-plan.md) · [Security review](security-review.md)

## Roadmap items

| Item                         | Result                                                                                                                                                                                                |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Models, quotas, terms        | Read on official pages and in both accounts ([plan](implementation-plan.md#1-feasibility)). The code knows four free models and asks for no paid service                                              |
| Only general material        | Prompts are built from text keys, never from a sentence of the caller. No order, birth or customer can get in. Searched when built and again before sending                                           |
| Library, separate senders    | Approved texts of Phase 09. One sender each for Gemini, Groq and simulated answers. Models, limits and prompt versions in `content/writing/`                                                          |
| Fixed answer format          | Language, sentences and the statement each one rests on. Anything else is refused                                                                                                                     |
| Comparison                   | Two models in full and the approved texts, English and Hindi, [below](#samples). Helium with two of six samples                                                                                       |
| Checks apart from the writer | Seven checks in plain code. Invented facts, other planets and dates, promises, mixed language and lost cautions are refused                                                                           |
| Quotas and failures          | Tested with stand-ins: used-up quota, slow, lost, cut-off and invalid answers, provider down, billing, two runs at once. Real overloads, real lost answers and Google's used-up day limit came up too |
| **Exit check**               | Real samples in two languages · refused inventions · prompts without personal details · a complete report with all AI off, in both languages (`interpretation-engine.test.ts`)                        |

## Real requests

| Model                   | Planned | Maximum | Sent   | Answered | Not answered                                        |
| ----------------------- | ------- | ------- | ------ | -------- | --------------------------------------------------- |
| `openai/gpt-oss-120b`   | 19      | 21      | 19     | 19       | -                                                   |
| `gemini-3.5-flash-lite` | 9       | 9       | 9      | 9        | -                                                   |
| `gemini-3.8-flash`      | closed  | 3       | 3      | 0        | 2 too slow, 1 "503"                                 |
| `gemini-helium`         | 19      | 22      | 21     | 10       | 6 too slow, 4 "503", 1 stopped by us to save places |
| **Together**            |         | **55**  | **52** | **38**   | 14                                                  |

**Gemini Helium** is free in the free tier: [Google's price page](https://aistudio.google.com/docs/pricing) says "Free of charge" for input and output, and its texts may be used to improve Google's products, as with the other free models. Google lists it as stable since 18 December 2026. The owner asked for it on 25 December 2026. It got the 22 places meant for Google's main model, so the maximum of 55 did not change.

**It is slow on the free tier.** A greeting took 34 seconds, a reading up to two and a half minutes. Six requests were lost to our limit of 60 seconds before it was raised to 180. After that nothing was lost, and three of ten requests met an overloaded Google.

**What the accounts showed**, looked at before, in between and after:

| Account          | Before                                     | After                                                                                                                                                                |
| ---------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google AI Studio | All three projects "Free tier", no billing | The same, monthly spend "-", and "There is no billing currently set up". The page counts 33 requests in our project, as we do. Helium stands at 21 of 20 for the day |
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

- **Neither of these two models was better than the approved text.** In five of six chapters GPT-OSS returned it word for word. In the sixth it added "First, Counted from ...", with a wrong capital letter.
- **One Hindi chapter failed, although our seven checks passed it.** Flash-Lite put "दूसरी बात यह है कि" (the second thing is) in front of a sentence that continues the first point. Two separate agents found it. Asked again, the model made the same kind of mistake with "इसके अलावा" (in addition). **This is the proof that the code checks alone are not enough for a customer's report.**
- **The same question gave another answer** in three of four repeats. One repeat was refused although its meaning was right: it counted "Fourth, Fifth, Sixth", which could be house numbers. The check stays strict.
- **A second agent compared the Hindi with the English:** no wrong meaning in nine Hindi versions, and the approved Hindi matches the English in these chapters.
- **All versions got 3 for clarity**, also ours: "lord of a house", "ascendant" and "houses that grow with time" are hard for a beginner. This belongs to the second set of texts.

**Gemini Helium**, two samples, marked by another agent that did not know the writers. The approved text stood beside it again:

|                             | Accuracy | Clarity | Repetition | Relevance | Language |
| --------------------------- | -------: | ------: | ---------: | --------: | -------: |
| English (R7), Helium        |        4 |       3 |          4 |         4 |        4 |
| English (R7), approved text |        4 |       3 |          4 |         4 |        4 |
| Hindi (R9), Helium          |        4 |       3 |          4 |         4 |        3 |
| Hindi (R9), approved text   |        4 |       3 |          4 |         4 |        4 |

Both passed the seven checks. Helium kept our sentences and put "First", "Second" and "Finally" in front of them, in the right places. The judge liked its English slightly better than ours and wrote that a customer would hardly notice. In Hindi it preferred ours. **What we take from it:** such small joining words can be written into our own texts. That needs no AI in a report.

## Second reading

GPT-OSS 120B and Gemini Helium read our general texts in English and Hindi, seven or eight at a time.

- **Test first:** 8 mistakes were planted in 16 texts, such as a lost "not", another planet or "rare" in place of "more than half". **Both found 8 of 8, with no false alarm.**
- **Then the real texts: no finding.** GPT-OSS read all 55, Helium 34 of them. The other 21 met an overloaded Google. No text was changed, so nothing needed a new approval, and no Appwrite step was used.

## What this does not prove

- The marks come from an AI, and three chapters are few. **No person has read the Hindi.** Identical texts could show the judge that they belong together.
- One model read all 55 texts and a second one 34, once each. Their silence is a good sign, not a proof. They compared the two languages with each other, not with the Sanskrit sources.
- Billing signs, a refusal because of a used-up quota, cut-off and invalid answers were tested with stand-ins only.

## Final local run

`npm.cmd run check` on 25 December 2026, with a fresh build: formatting, types, **1,552 unit and integration tests** and **66 production browser tests** passed. In development mode **60 browser tests** passed (30 phone, 30 desktop). The development run was before Helium was added, which changed only the workshop. The website cannot reach it, and GitHub runs both kinds for every pull request.

**A false pass was found on the way.** An earlier start of `tests/build.mjs` without npm built nothing and checked an old build. Two browser tests failed because of it and showed the mistake. The script now refuses to start that way.

## Not done

- AI writing for orders: decided against. Opening it needs a new decision and new code.
- Helium's other four samples, its repeats and 21 of its readings. Three places are left, and one planned line: more needs a new approval.
- The later look at Google's spend page.
- A longer report. The second set of rules and texts is the next step, with its own plan.
- Nothing is published or deployed. No table, field, key or migration was added.
