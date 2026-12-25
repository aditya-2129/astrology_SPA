# Phase 07 | Implementation plan

AstrologyAPI catalogue and integration. Written 24 December 2026.

**Status: approved by the owner on 24 December 2026** for building with simulated answers and for Appwrite steps A1 to A6. Decisions 1 to 6 follow the recommendations in [section 16](#16-owner-decisions). **Paid calls are not approved.** No AstrologyAPI call was made for this plan.

**Scope:** local work and the steps of [section 13](#13-appwrite-steps) on `arthaveda-dev`, with made-up birth details and simulated answers. Paid calls are a separate, optional list in [section 14](#14-optional-live-test-calls). Approving this plan does not approve them.

## 0. The answer in brief

**Can we use AstrologyAPI?** Technically yes, and it is cheap: about **₹1.46 for the calls of one Dhan Yog report**. Legally it is **probable, not certain**. Their website says you may cache results and present the data under your own brand. Their Terms of Use, which are the contract, never say so, and forbid building "a similar or competitive service". So: **build everything with simulated answers, keep live use off, and get a written answer before the first sale.**

**The design:**

- One new server-only package talks to AstrologyAPI. The website cannot import it.
- An operation works only if the code lists it, and live use also needs a live check. Everything else stops before a request.
- Money is reserved in the database **before** a request is sent. No room in the budget means no request.
- An answer is checked strictly, encrypted and saved before the next request.
- If we cannot know what happened to a request, the order waits for a person. It is never sent again by itself.
- Only date, time, coordinates and time offset leave our server. No name, number, email or order number.

```text
job ─> plan ─> cost estimate ─> saved answer? ── yes ──> use it, no request
                                     └ no ─> reserve money + note the call ─> request ─> check ─> save + settle
                                                    └ no budget: stop                └ unknown: hold for a person
```

## 1. Feasibility

Public pages read on 24 December 2026. **Confirmed** means an official page says so. We have not tried any of it.

### Signing in: wallet or subscription

| Point        | Wallet (pay as you go)                                                                      | Subscription                                               |
| ------------ | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Proof        | One access token in the header `x-astrologyapi-key`                                         | User ID and API key as HTTP Basic sign-in                  |
| Payment      | Money is taken from a prepaid balance with each call. Minimum top-up ₹500                   | Monthly plan. Indian astrology starts at ₹1,500 a month    |
| Reach        | One token for every wallet operation                                                        | Only the operations of that plan. Stops when the plan ends |
| Where to get | Credentials page of their dashboard                                                         | Same page, one key pair for each plan                      |
| Request      | `POST https://json.astrologyapi.com/v1/...` with JSON. Browsers are refused, so server only | Same address                                               |

Sources: [pay as you go](https://astrologyapi.com/developers/v1/guides/pay-as-you-go), [tokens and API keys](https://astrologyapi.com/developers/v1/guides/tokens-vs-api-keys), [pricing](https://astrologyapi.com/pricing).

**The pages disagree on one thing.** The wallet guide says one token covers Vedic, Western and PDF. The [API reference](https://astrologyapi.com/developers/v1/api-reference) says the core operations use Basic sign-in. Each operation page we need offers both. Only a live call settles it. `ASTROLOGY_API_KEY` has a value in `.env.local`. We do not know whether it is a wallet token.

### May we sell reports made from their answers?

| Question                | What they publish                                                                                                                                                                                                                                                                                                | What the contract says                                                                                                                                                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Selling branded reports | Yes for their ready-made PDFs: "sell under your own brand" ([article](https://astrologyapi.com/blog/white-label-astrology-reports)). For calculations: the JSON endpoints "return raw data, so you can present it under your own brand" ([article](https://astrologyapi.com/blog/how-to-build-an-astrology-app)) | **Silent.** No sentence grants the right. It says that all their intellectual property stays theirs, and forbids access "in order to build a similar or competitive service" ([Terms](https://astrologyapi.com/legal/terms-service), 7 October 2026) |
| Storing and reusing     | Birth chart answers may be cached "indefinitely" ([checklist](https://astrologyapi.com/developers/v1/guides/production-checklist)). Period answers that depend on today may not ([guide](https://astrologyapi.com/developers/v1/guides/kundli-api-integration))                                                  | **Silent**                                                                                                                                                                                                                                           |
| Which one wins          | -                                                                                                                                                                                                                                                                                                                | The Terms call themselves the entire agreement                                                                                                                                                                                                       |

**My reading, not legal advice:** the publisher clearly expects customers like us, but a help article is weak protection. AstrologyAPI also sells finished reports and websites, so "similar service" could be turned against us. Other points in the Terms: they may stop access without notice, purchases are not refunded, there is no guarantee, and a paying customer gives them permission to show its logo.

**Question to send them. I will not send it without your approval:**

> We run a website that sells personalised astrology reports in India under our own brand. We plan to use your JSON calculation endpoints through a pay-as-you-go wallet. We write the report text ourselves. Please confirm in writing:
>
> 1. May we sell PDF reports, under our own brand, that contain values from your JSON endpoints (planet positions, charts, Dasha dates, strengths)? Must we name you?
> 2. May we also print, translate or reword your text answers, such as remedies and house reports?
> 3. How long may we store the answers? May we use them again for the same customer, and keep them after we stop using your service?
> 4. Does the clause about "a similar or competitive service" apply to this use?
> 5. Does a wallet access token work for all JSON endpoints under `/v1`?
> 6. Is a call charged if it fails, times out or returns an error? Is there a request ID, or a way to avoid paying twice?
> 7. What are the request limits, and do wallet prices include GST?
> 8. For JSON endpoints you say that submitted details are not kept. Does this include server, security and error logs? Which countries process them? How do we sign your data processing agreement?

**What is safe without the answer:** the connection, the checks, simulated answers, limits, tables and a small live test with made-up details. **What must wait:** any report sold, any real customer's birth details, and any use of their written texts.

### What they offer

| Area                | Offered                                                                                                                                                          | Languages (their list)                                                                                            |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Calculations        | Planets, ascendant, 21 chart types with D1, D2, D4, D9, D10, Vimshottari, Yogini and Char Dasha, Shadbala, Bhavabala, Ashtakavarga, annual charts, KP, Lal Kitab | Mostly 8: English, Hindi, Marathi, Bengali, Tamil, Telugu, Malayalam, Kannada. Strengths and charts: English only |
| Chart images        | North, south and east style as SVG or PNG                                                                                                                        | English, Hindi                                                                                                    |
| Interpretations     | House, sign and ascendant texts                                                                                                                                  | English, Hindi. Nakshatra text: English                                                                           |
| Remedies            | Gemstone, Rudraksha, Puja, Sade Sati, Lal Kitab                                                                                                                  | The 8. Lal Kitab: English, Hindi                                                                                  |
| Numerology          | Number table, report, favourable days, lord, mantra                                                                                                              | The 8                                                                                                             |
| Place and time zone | Place search and historical offset                                                                                                                               | English                                                                                                           |

Source: the [136 Vedic operation pages](https://astrologyapi.com/developers/v1/vedic).

**Missing or unclear:**

1. **No operation finds Dhan Yogas in a birth chart.** Only the annual chart has a Yoga list. We must work them out with our own reviewed rules from planets, houses and lords (Phase 09).
2. No Gujarati or Punjabi in the Vedic operations. We planned both. Our own reviewed text covers all languages.
3. No way to choose the Ayanamsha in the operations we need. `birth_details` shows the one used, so we check it.
4. No birth-time correction, and no operation for a missing time.
5. Planet positions for any day exist (`planet_panchang`), but it is unclear how they fit our Vedic transits. That is Phase 08.
6. No published request limits, answer times, request ID, answer version or protection against double charging.
7. Three operations are in the price list without a documentation page: `graha_drishti`, `panchadha_maitri`, `vedic_horoscope`. They stay out.
8. Sample answers contain faults: misspelt names such as `Naksahtra`, a longitude sent as text, `isRetro` sometimes text and sometimes true/false, and a chart image sample that is not valid JSON.

### Cost

From the [price list](https://astrologyapi.com/credits-calculator) in rupees, 24 December 2026: nearly every operation here costs **₹0.10**. Place search costs ₹0.06.

| One Dhan Yog report                                     | Calls  | Cost      |
| ------------------------------------------------------- | ------ | --------- |
| Core calculations ([section 5](#5-dhan-yog-call-plan))  | 13     | ₹1.30     |
| Birthplace and historical time offset                   | 2      | ₹0.16     |
| **Normal total**                                        | **15** | **₹1.46** |
| Later options: 3 remedies, annual charts for five years | 13     | ₹1.30     |
| **Fullest version**                                     | **28** | **₹2.76** |

With 18% GST, if it is added, the normal total is ₹1.72. Their ready-made professional PDF costs ₹60.

### Birth details

| Confirmed                                                                                                                                                                                         | Not confirmed                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| JSON calculations: they do not keep the submitted details, only which operation was called and whether it worked ([storage page](https://astrologyapi.com/legal/data-storage-retention-deletion)) | Whether this includes security and error logs                                           |
| Ready-made PDFs are kept for three months                                                                                                                                                         | The exact country for our calls. They name AWS and Google Cloud in **India and the US** |
| They say they never train models on user data ([privacy policy](https://astrologyapi.com/legal/privacy-policy))                                                                                   | Any contract on data. Their processing agreement applies only when both sides sign it   |

**The least we can send:** day, month, year, hour, minute, latitude, longitude and time offset. I would send the town's coordinates rounded to two decimals (about 1 km). That changes the chart by about a hundredth of a degree. Place search needs the place name only. Numerology needs a name, so it is not in this plan.

Before launch, the privacy notice must name AstrologyAPI and the countries. The notice has a gap waiting for this.

### Assumptions to settle

| Assumption                                                                                                                 | Why it matters                                      | Settled by                  |
| -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------- |
| Our key is a wallet token                                                                                                  | Otherwise no live call works                        | Live test, or you know      |
| Failed calls are free. They say this only about [subscriptions](https://astrologyapi.com/pricing/indian-astrology-pricing) | Budget counting. We count them as paid until proven | Their answer, live test     |
| Real answers look like the samples                                                                                         | Our checks would refuse them                        | Live test                   |
| Historical time offsets are right                                                                                          | A wrong hour gives a wrong chart                    | Live test, then Phase 08    |
| Prices stay the same                                                                                                       | Estimates                                           | Price check before live use |

## 2. Roadmap checklist

| Roadmap item                                                              | How it is built                                          | How it is proven                                                                 |
| ------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Wallet sign-in, terms for branded reports and reuse, permission gaps      | Section 1, with the question to send                     | Sources. **The gap stays open until they answer**                                |
| Inventory of calculations, images, texts, remedies, numerology, languages | Sections 1 and 4, then `coverage.md`                     | A test compares `coverage.md` with the code list                                 |
| Inputs, outputs, dependencies, cost, time, birth inputs, version          | One typed entry for each operation in the code           | A test refuses an incomplete entry                                               |
| Server-only connection, simulated answers, checks, errors, disabled       | Section 6                                                | Tests P, V and D in section 15                                                   |
| Call plans, cost estimate, no paid request for each typed letter          | Sections 5 and 7. Place search only after a button press | Tests B. A test proves that the website has no way to call it                    |
| Approval for live budget, compare answers and charges                     | Section 14                                               | **Open until you approve and it is run**                                         |
| Reuse, usage records, time limits, limited retries, no blind repeat       | Sections 7 to 9                                          | Tests C, B and R                                                                 |
| **Exit check**                                                            | Coverage list with documented, simulated and live status | Tests with a request counter: disabled and out of budget means **zero requests** |

The first and sixth items, and live status in the exit check, cannot be ticked from simulated work alone.

## 3. What exists and is reused

| Existing part                                            | Use here                                                                                                                           |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `beginOperation` and `settleOperation` in the jobs code  | Reserve and settle. Today they take one counter and write no usage row. They are extended, and nothing calls them yet except tests |
| `jobs.pendingOperation`                                  | Already holds a job for review when a worker dies during a call                                                                    |
| `usage_counters` with a limit that the database enforces | Daily and monthly budgets                                                                                                          |
| Leases, retries and waiting times                        | Unchanged                                                                                                                          |
| `createFieldCipher` and `keyedDigest`                    | Encrypt saved answers, and compare inputs without readable details                                                                 |
| Designs of four provider tables                          | Migration `0010`                                                                                                                   |
| Provider settings in the configuration                   | Stay `mock` with a limit of ₹0. Live mode remains refused                                                                          |
| `mock-astrology`                                         | Becomes the simulated connection                                                                                                   |

Nobody reads `birth_profiles` in this phase. A saved profile has a place name but no coordinates, and choosing the right town is Phase 08. Calculations therefore start from complete made-up inputs.

## 4. Coverage list

Status today: **everything is documented only.** Nothing is simulated or checked live yet. All paths are under `/v1`. "Birth" means the eight values above. Every answer except place search belongs to one person.

### Used by Dhan Yog

| Operation                          | Input                          | Output that we check                                                         | Cost       | Needs first    | Exact time | Valid for                                               |
| ---------------------------------- | ------------------------------ | ---------------------------------------------------------------------------- | ---------- | -------------- | ---------- | ------------------------------------------------------- |
| `geo_details`                      | Place name, rows               | Name, latitude, longitude as text, zone, country                             | ₹0.06      | -              | No         | The order                                               |
| `timezone_with_dst`                | Coordinates, date `mm-dd-yyyy` | Offset in hours. Must agree with the milliseconds                            | ₹0.10      | Chosen place   | No         | The order                                               |
| `birth_details`                    | Birth                          | Repeats our input, which must match. Ayanamsha, sunrise, sunset              | ₹0.10      | Offset         | Yes        | Always                                                  |
| `astro_details`                    | Birth                          | Ascendant, Moon sign, Nakshatra, Tithi and others                            | ₹0.10      | Offset         | Yes        | Always                                                  |
| `planets`                          | Birth                          | Nine planets and the ascendant, each once. Degree, sign and house must agree | ₹0.10      | Offset         | Yes        | Always                                                  |
| `horo_chart/D2`, `D4`, `D9`, `D10` | Birth                          | Twelve signs, each planet once. English only                                 | ₹0.10 each | Offset         | Yes        | Always                                                  |
| `shadbala`                         | Birth                          | Seven planets. The parts must add up to the total. English only              | ₹0.10      | Offset         | Yes        | Always                                                  |
| `bhavabala`                        | Birth                          | Twelve houses. The parts must add up. English only                           | ₹0.10      | Offset         | Yes        | Always                                                  |
| `sarvashtak`                       | Birth                          | Twelve signs. The total must be 337                                          | ₹0.10      | Offset         | Yes        | Always                                                  |
| `major_vdasha`                     | Birth                          | Nine periods without gaps, dates `d-m-yyyy h:m`                              | ₹0.10      | Offset         | Yes        | Always                                                  |
| `sub_vdasha/:md`                   | Birth, planet                  | Nine periods that fill the chosen main period                                | ₹0.10      | `major_vdasha` | Yes        | Always. The choice of periods depends on the order date |

"Always" is about astronomy. We still delete with the customer's details. I ran the sums, the 337 total and the chart checks over the documented samples: they fit.

### Listed, but disabled

| Operations                                                                                             | Cost                | Why not now                                                                             |
| ------------------------------------------------------------------------------------------------------ | ------------------- | --------------------------------------------------------------------------------------- |
| `horo_chart_image/:chartId`                                                                            | ₹0.10               | We draw our own chart from `planets`. This avoids foreign SVG code in our reports       |
| `planets/extended`                                                                                     | ₹0.10               | Adds Uranus, Neptune, Pluto, which are not needed                                       |
| `planet_nature`, `planet_ashtak/:planet_name`, `bhav_madhya`, `ayanamsha`                              | ₹0.10               | Possible evidence for Phase 08 or 09. One description page is wrong                     |
| `basic_gem_suggestion`, `rudraksha_suggestion`, `puja_suggestion`                                      | ₹0.10               | Their written text. Waits for the terms and for our own remedy review                   |
| `varshaphal_details`, `varshaphal_planets`, `varshaphal_year_chart`, `varshaphal_yoga` and six others  | ₹0.10 for each year | Optional five-year outlook. Phase 08 decides                                            |
| `current_vdasha_all`, `current_vdasha_date`                                                            | ₹0.10               | Depend on the day of the call. The main and sub-periods give the same facts for any day |
| `sadhesati_*`, `kalsarpa_details`, `manglik`, `pitra_dosha_report`                                     | ₹0.10               | Later products                                                                          |
| `general_house_report`, `general_rashi_report`, `general_ascendant_report`, `general_nakshatra_report` | ₹0.10               | Their written text                                                                      |
| `numero_*`                                                                                             | ₹0.10               | Need a name. For the numerology product                                                 |
| `planet_panchang`                                                                                      | ₹0.10               | Vedic transits, Phase 08                                                                |
| Panchang, Muhurta, matching, KP, Lal Kitab, Jaimini, Char and Yogini Dasha, biorhythm                  | ₹0.10 to ₹0.30      | No product needs them yet                                                               |
| Western, tarot, horoscopes, PDF, audio, chat, palm, face, Vastu, human design                          | Various             | Not planned. Tropical results must not replace Vedic ones                               |

These get a line in `coverage.md` but no code. An operation without code cannot be called.

## 5. Dhan Yog call plan

| Step | Calls                                                                                           | Report chapters                                      |
| ---- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| 1    | `birth_details`. Stops everything if our input or the Ayanamsha is not as expected, after ₹0.10 | Introduction                                         |
| 2    | `astro_details`, `planets`                                                                      | Chart, wealth combinations, strengths and weaknesses |
| 3    | `horo_chart` D2 (wealth), D4 (property), D9, D10 (career)                                       | Wealth, property and vehicles, career and business   |
| 4    | `shadbala`, `bhavabala`, `sarvashtak`                                                           | Strengths, money retention, income                   |
| 5    | `major_vdasha`, then `sub_vdasha` for the main periods in the next five years                   | Dasha periods, five-year outlook                     |

- The shortest main period is six years, so five years touch at most two. The most is **13 calls, ₹1.30**.
- Calls run one after another. All answers are requested in English, so our own reviewed text does the translation.
- Remedies, Vastu and summary come from our own reviewed content.
- **Unknown birth time:** these calculations need a time. The plan stops before the first request and asks for review. It never fills in noon or midnight. Approximate times are Phase 08.
- The estimate adds the most the plan can cost, minus saved answers. It is shown and checked before the first request. If the day's or month's budget cannot carry the whole report, nothing starts.

## 6. The connection

New package `packages/astrology`, used by the report-engine code and operator scripts only.

| Part        | Rule                                                                                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Catalogue   | Typed list in code: path, inputs, checks, cost, status. Database settings can switch an operation off or raise its assumed cost. They can never add one or lower a check |
| Two senders | **Simulated**, for all product code. **Live**, used only by the test tool of section 14. The product cannot select it in this phase                                      |
| Address     | Fixed: `https://json.astrologyapi.com/v1/`. Redirects are refused, so the token cannot be sent elsewhere                                                                 |
| Request     | Exactly the listed fields, checked for range and real dates. One call at a time for each job                                                                             |
| Time limit  | 10 seconds, setting between 1 and 30                                                                                                                                     |
| Answer      | At most 256 KB, JSON only, exact fields, ranges and sums as in section 4. Unknown extra fields are dropped and reported by a code                                        |
| Version     | They publish none. We store `v1`, the date of the documentation and a digest of our own check                                                                            |
| Simulated   | Consistent made-up charts for several births, plus wrong, incomplete, slow, lost and refused answers. Every simulated result is marked and can never count as real       |

### Errors

| What happened                                    | Code                 | Money            | Next                                        |
| ------------------------------------------------ | -------------------- | ---------------- | ------------------------------------------- |
| Operation disabled, unknown or not checked       | `operation_disabled` | None             | Stop. No request                            |
| Input wrong or time missing                      | `input_invalid`      | None             | Review. No request                          |
| Budget used up                                   | `budget_exhausted`   | None             | Waits for the next day or month. No request |
| Certainly not sent (no connection)               | `not_sent`           | Given back       | Retry, at most twice                        |
| 429, too many requests                           | `provider_busy`      | Counted as spent | Retry later as a new call, at most twice    |
| 401, 402 or 403: key or balance                  | `provider_refused`   | Counted as spent | Review. All further calls of this run stop  |
| Other 4xx                                        | `request_refused`    | Counted as spent | Review. The same request would fail again   |
| 5xx, time limit, connection lost, worker stopped | `result_unknown`     | Counted as spent | **Review. Never repeated by itself**        |
| Answer arrived but is wrong or incomplete        | `answer_invalid`     | Counted as spent | Review. The answer is not saved             |

Their guide recommends repeating 5xx and time-outs. We do not, because they do not say whether such a call is charged. The cost of this choice is that a short fault at AstrologyAPI leaves orders waiting for a person. If they confirm that failed calls are free, you can relax the rule for 5xx later.

## 7. Budget: stopping before the request

| Limit                 | Proposed          | Where                                                     |
| --------------------- | ----------------- | --------------------------------------------------------- |
| One report            | ₹3.00             | Usage rows of the order. One worker holds a job at a time |
| One day (Indian time) | ₹50, 34 reports   | `usage_counters`, enforced by the database                |
| One month             | ₹500, 342 reports | Same                                                      |

These are the highest values the code accepts, without GST. Settings can only lower them. **For real money the limit in the settings stays ₹0**, so the simulated runs use separate counters and prove the same rules.

**One call, step by step:**

1. Operation allowed? Saved answer? Room in the order's limit?
2. One transaction: raise the day and month counters up to their limit, add a `provider_usage` row `reserved`, note the call on the job. If any part fails, nothing is saved and **nothing is sent**.
3. If the database does not confirm step 2, nothing is sent.
4. Send. Check the answer.
5. One transaction: save the encrypted answer, mark the usage `confirmed`, clear the note, move the job forward.

If the worker stops between 2 and 5, the next worker sees the note and holds the job. Two workers cannot both do step 2, because the job's version number changes. A reservation is given back only when the request was certainly not sent.

A person can release a held job through a tested function that needs a reason. The uncertain call stays counted, and a new call gets its own reservation. A screen for this is Phase 18.

## 8. Saved answers

- **Reuse inside one order only:** retries, a corrected layout or a new report version. Another order, even with the same birth details, calculates again. That costs ₹1.46 and never links two customers.
- The match covers the order, birth profile version, operation, our check version, normalised input, language and simulated or live. A corrected birth detail therefore never finds the old answer.
- Answers are encrypted with the customer data key. The digest for matching needs a key too, because birth dates are easy to guess.
- An altered or unreadable answer counts as damaged, and so does a paid answer that a wrong key cannot match. The job goes to review and does not pay again by itself.
- **Deleted with the customer's birth details**, at the latest on the same date. The clean-up by date and the customer's own deletion are extended. Rows are emptied, as everywhere else. If AstrologyAPI sets a shorter time, it wins.

## 9. Tables and settings

### Migration `0010-astrology-provider`

Four tables that were designed in Phase 02. This makes 21 of 33.

| Table                 | Holds                                                           | Change to the design                                |
| --------------------- | --------------------------------------------------------------- | --------------------------------------------------- |
| `astrology_endpoints` | Cost, on or off, and status of each operation version           | None                                                |
| `calculation_plans`   | Calls and highest cost of a product                             | None                                                |
| `calculation_cache`   | Encrypted answers with an end date                              | Add `mode` (simulated or live) and `birthProfileId` |
| `provider_usage`      | One row for each call: reserved, confirmed, released, uncertain | Add `mode`. No personal data                        |

No access for browsers, as with every table. A new internal identity, `calculation`, may use these four tables, `usage_counters`, and `orders` and `jobs`. It cannot read customers or birth profiles.

A report causes about 150 database writes. The free plan has 250,000 a month, so about 1,600 reports if nothing else wrote. This is an estimate. Step A5 measures it.

### Settings

| Setting                                         | Value in this phase                                                          |
| ----------------------------------------------- | ---------------------------------------------------------------------------- |
| `ARTHAVEDA_ASTROLOGY`                           | `off` (default) or `simulated`. `live` is refused                            |
| `ASTROLOGY_API_KEY`                             | Read by the live test tool only. The product and the Functions never read it |
| `ARTHAVEDA_DATA_KEY_V1`, `ARTHAVEDA_LOOKUP_KEY` | Later needed by the report Function too. Tests use throwaway keys in memory  |

No lasting key is created. No outside package is added.

## 10. Keeping details and keys private

- The token lives in one object that cannot be printed or turned into text. It is sent only to the fixed address.
- Errors carry a code only, never the request, the answer, the address with values or the original error text.
- Logs keep their existing short list of allowed fields: operation name, code, duration, job ID.
- `provider_usage` and job notes hold operation names and amounts, no input and no digest of one.
- The website, admin, checkout and account packages cannot import the new package. A test checks this, and the build check searches the browser files for the address, the setting names and a marker.
- Tests put a made-up birth date, coordinates and token into every failure and search all logs, errors, usage rows and job rows for them.

## 11. Threats

| Threat                                                       | Protection                                                                           | What remains                                                        |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Paying twice after a lost answer                             | Reserve first, hold when unknown, never repeat                                       | One lost answer costs ₹0.10 and a person's time                     |
| Two workers, or the same job twice                           | Lease, version number and unique call key                                            | -                                                                   |
| A flood of orders empties the wallet                         | Day, month and report limits. Checkout already limits orders                         | An attacker can use up a day's budget and delay others              |
| A changed setting switches on an operation or raises a limit | Code list and code limits win                                                        | Someone who can change the code                                     |
| Stolen token                                                 | Server only, fixed address, no redirects, not in logs                                | They publish no way to limit a token. Keep the wallet balance small |
| Wrong or manipulated answer in a report                      | Strict checks, sums, repeated input, no foreign HTML or SVG                          | A believable but wrong calculation. Reference charts are Phase 08   |
| Personal data leaks                                          | Fewest fields, encryption, codes instead of texts                                    | AstrologyAPI sees birth details with our account                    |
| Linking two customers with the same birth details            | No reuse across orders, keyed digests                                                | -                                                                   |
| Simulated results sold as real                               | A mark on every row and in the match                                                 | -                                                                   |
| They change prices or answers, or stop access                | Checks fail closed, prices are rechecked, reports are drawn again from saved answers | No second provider. New reports would stop                          |
| Terms do not allow our use                                   | Live use stays off until a written answer                                            | Until then the business risk is open                                |

## 12. Code

| Place                                                            | Work                                                                                                            |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `packages/astrology` (new)                                       | Catalogue, checks, plan and estimate, errors, simulated and live sender, runner                                 |
| `packages/database`                                              | Four tables, extended reserve and settle, usage and cache storage, release of a held job, clean-up, access list |
| `functions/report-engine`                                        | A `calculate` stage that runs only when a simulated calculation is supplied. Existing jobs behave as before     |
| `infrastructure/appwrite`                                        | Migration `0010`                                                                                                |
| `scripts/astrology-hosted.ts`, `scripts/astrology-live-check.ts` | Tools for sections 13 and 14                                                                                    |
| `docs/phase-07`                                                  | `coverage.md`, `verification.md`, `security-review.md`                                                          |

## 13. Appwrite steps

On `arthaveda-dev` only, after the local stages pass, with the `dev` key through `node --env-file=.env.local`. No value is shown. Made-up data, throwaway keys in memory, simulated answers. **One approval covers A1 to A6.**

| #   | Step                                                                                                                                                                                                                                               | Changes                            | Undo                                                                                |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------- |
| A1  | Read only: migration plan and row counts. Stop if anything except the four tables is missing or different                                                                                                                                          | None                               | Not needed                                                                          |
| A2  | Apply migration `0010`: create `astrology_endpoints`, `calculation_plans`, `calculation_cache`, `provider_usage`                                                                                                                                   | 4 empty tables, a migration record | Delete the four tables and the record. Nothing else refers to them. Only if you ask |
| A3  | Apply again, then verify                                                                                                                                                                                                                           | None expected                      | Not needed                                                                          |
| A4  | Without a key: read, list and add on the four tables must be refused                                                                                                                                                                               | None                               | Not needed                                                                          |
| A5  | Made-up run: a full plan, reuse, two workers at the same moment, two jobs for the last budget, used-up budget, disabled operation, lost answer, worker stopped, release, deletion. Jobs are dated 2090, so the deployed Functions leave them alone | Made-up rows and test counters     | A6                                                                                  |
| A6  | Delete exactly the rows this run noted, then compare row counts with A1                                                                                                                                                                            | Test rows gone                     | Not needed                                                                          |

**Not touched:** owner user, authenticator, team, sign-in methods, keys, Functions, existing rows and tables. The operation list is not stored there permanently yet. That belongs to deployment.

This run adds a little to the usage page that is still to be read for Phase 04 (check C15). I would note the time of the run next to it.

## 14. Optional live test calls

**Not covered by the plan's approval.** They need your separate yes with an amount. Best done after stage 5, when the checks exist.

Made-up birth: **10 May 1990, 19:55, Mumbai (19.07, 72.88), +5.5**, a variation of their public example. It belongs to no customer.

| No.   | Call                                                                      | Learns                          | Expected       |
| ----- | ------------------------------------------------------------------------- | ------------------------------- | -------------- |
| 1     | `birth_details` with a made-up token                                      | What a refusal looks like       | ₹0.00          |
| 2     | `birth_details`. **Stop here if the key or the price is not as expected** | Wallet sign-in works, Ayanamsha | ₹0.10          |
| 3-4   | `astro_details`, `planets`                                                | Real answers                    | ₹0.20          |
| 5-8   | `horo_chart/D2`, `D4`, `D9`, `D10`                                        | Real answers                    | ₹0.40          |
| 9-11  | `shadbala`, `bhavabala`, `sarvashtak`                                     | Sums hold                       | ₹0.30          |
| 12-14 | `major_vdasha`, two `sub_vdasha`                                          | Periods fit, date format        | ₹0.30          |
| 15    | `timezone_with_dst`, Mumbai, 10 May 1990                                  | +5.5                            | ₹0.10          |
| 16    | `timezone_with_dst`, Kolkata, 1 July 1943                                 | India's wartime offset of +6.5  | ₹0.10          |
| 17    | `geo_details`, "Aurangabad"                                               | More than one town              | ₹0.06          |
| 18    | `planets` once more, same input                                           | Same answer, charged again?     | ₹0.10          |
| 19    | `planets` with month 13                                                   | Error form, charged or not?     | ₹0.00 to ₹0.10 |

**Expected: ₹1.66 to ₹1.76, about ₹2.08 with GST. Hard maximum: ₹3.00 and 19 requests**, both fixed in the tool. It stops at the first unknown result and never repeats a call. A mark on disk stops a second run.

Before it: the key must be a wallet token with a balance or free credits. I would not top up. To compare the real charge, the wallet balance has to be read before and after on their dashboard: by you, or by me in your browser if you allow it. Answers are kept locally outside Git, and only facts such as "matches" go into the documents.

## 15. Stages and tests

| Stage | Content                                                                                | Commit after                         |
| ----- | -------------------------------------------------------------------------------------- | ------------------------------------ |
| 1     | Catalogue, input and answer checks, `coverage.md`                                      | Tests V                              |
| 2     | Plan, estimate, simulated sender, live sender with a stand-in for the network, errors  | Tests P, D                           |
| 3     | Migration `0010`, reserve and settle, usage, budgets, release                          | Tests B, R                           |
| 4     | Saved answers, deletion, clean-up                                                      | Tests C                              |
| 5     | Runner, report-engine stage, privacy tests, live test tool (not run)                   | Tests E, L                           |
| 6     | Independent security review, fixes, second check of the fixes                          | All findings fixed or listed as open |
| 7     | Appwrite steps, full check, browser tests in development mode, documents, pull request | GitHub's checks pass                 |

| Group | Tests                                                                                                                                                                                 |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V     | Documented samples pass. Missing, extra, wrong type, impossible degree, planet twice, wrong sum, gap between periods, wrong repeated input and too large are refused                  |
| P     | Order of calls, two main periods at most, exact estimate, missing time stops                                                                                                          |
| D     | Disabled, unknown and unchecked operation: request counter stays **0**. Live mode is refused. Redirects are refused                                                                   |
| B     | Report, day and month limit used up: counter stays **0**. Two jobs want the last ₹0.10: one gets it. Settings cannot raise a limit. A new day opens again                             |
| R     | Slow, lost and cut-off answer, 5xx, worker stopped before and after the request, database result unknown at each step: never a second request. 429 and "not sent" retry at most twice |
| C     | Repeat uses the saved answer. Changed input, version, language, mode or order does not. Damaged answer is not used. Deletion empties everything                                       |
| E     | Two workers on one job: one request for each call. A stopped plan continues with the missing calls only                                                                               |
| L     | No birth detail, coordinate or token in logs, errors, usage, jobs or browser files                                                                                                    |

Every test uses made-up data and no network.

## 16. Owner decisions

| No. | Question                               | Recommendation                                                                                                                                                            |
| --- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Build although the terms are unclear?  | **Yes, simulated only.** No sale and no real customer data before a written answer. Allow me to prepare the question above for you to send                                |
| 2   | Calculations, or their ready-made PDF? | **Calculations with our own text.** Their PDF is clearly allowed, but the professional one costs ₹60, needs more data, is kept three months, and is not a Dhan Yog report |
| 3   | Highest budgets                        | **₹3 a report, ₹50 a day, ₹500 a month.** Real spending stays at ₹0 until you switch it on later                                                                          |
| 4   | A call with an unknown result          | **Hold the order for a person**, never repeat by itself, as you asked. Orders can wait when AstrologyAPI has a fault                                                      |
| 5   | Reuse of answers                       | **Only inside one order**, deleted with the birth details                                                                                                                 |
| 6   | Appwrite steps A1 to A6                | **Approve with the plan**                                                                                                                                                 |
| 7   | Live test                              | **Decide after stage 5.** 19 calls, hard maximum ₹3.00                                                                                                                    |

## 17. Not in this phase

- Finding the right town, approximate and unknown times, comparing with reference charts, transits (Phase 08). Wealth rules and remedies (Phase 09). AI, text and PDF (Phases 10 to 12).
- Real orders using calculations, reading customers' birth profiles, live use in the product.
- Updating the Functions on Appwrite, lasting keys, wallet top-up, subscription, contact with AstrologyAPI.
- A screen for costs and held orders (Phase 18). Payments (Phase 22).
- Real WhatsApp sign-in stays off and untouched.
