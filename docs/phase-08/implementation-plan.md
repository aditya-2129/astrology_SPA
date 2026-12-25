# Phase 08 | Implementation plan

Calculation engine. Written 25 December 2026.

**Status: approved by the owner on 25 December 2026 as recommended, with the downloads and Appwrite steps, without paid calls. Built.** Results and the few differences from this plan are in the [verification](verification.md). The plan below is unchanged.

**Scope:** local work, the downloads and outside requests of [section 14](#14-downloads-and-outside-requests), and the steps of [section 15](#15-appwrite-steps) on `arthaveda-dev`, with made-up births and simulated answers. **Paid calls are a separate, optional list in [section 16](#16-optional-live-test-calls).** Approving this plan does not approve them.

## 0. The answer in brief

- **The customer chooses the town** from a list that shows district, state and country. The list is our own file, so a search costs nothing and goes to nobody.
- **We work out the historical time offset ourselves**, from the time zone data built into Node. It knows India's wartime clock. Where that data is weak, the order waits for a person.
- **An approximate time gets a margin** ("within 15 minutes"). We keep only what is the same over the whole margin.
- **Without a birth time there is no Dhan Yog report.** The customer learns this before ordering.
- **Our own astronomy checks every paid answer.** It decides what is certain. It never replaces a missing answer.
- **Annual charts, Doshas, remedies and transits stay out.** The reasons are in section 1.
- **No new table, field or lasting key.** One outside package and one public data file are added.
- **Cost of one complete calculation: at most ₹1.30**, without GST. It was ₹1.46 with their town and offset calls, which are no longer needed.

```text
form ─> choose town ─> offset + margin ─> "can we prepare this?" ─> order (sealed)
job ─> open birth details ─> certain enough? ─ no ─> hold, ₹0
                                  └ yes ─> paid calls ─> checks ─> one common format + list of what is left out
```

## 1. Feasibility

Public pages read on 25 December 2026, and calculations on this computer. **Confirmed** means an official page says so, or we measured it.

### Finding the right town

| Fact                                                                                                                                                        | Status                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| AstrologyAPI's `geo_details` returns name, coordinates, country and zone. **No state or district**                                                          | Confirmed: [page](https://astrologyapi.com/developers/v1/vedic/geo_details), and our live answer                                   |
| Our live search for "Aurangabad" gave two towns that look the same to a customer: both "Aurangabad, IN"                                                     | Confirmed, saved answer 17                                                                                                         |
| GeoNames offers free files with state, district, zone, other names and population. Licence CC BY 4.0: commercial use is allowed with a credit               | Confirmed: [readme](https://download.geonames.org/export/dump/readme.txt), [licence](https://creativecommons.org/licenses/by/4.0/) |
| `cities500` holds about 185,000 places worldwide with more than 500 people, or that are seats of an administration. `cities15000` holds about 25,000        | Confirmed, same readme                                                                                                             |
| India alone has 558,036 populated places in GeoNames, so many villages are not in `cities500`                                                               | Confirmed: [statistics](https://www.geonames.org/statistics/india.html)                                                            |
| The data comes "as is", without a promise of accuracy                                                                                                       | Confirmed, same readme                                                                                                             |
| For a village that is missing, the nearest listed town is good enough. 20 km east or west moves the ascendant by about 0.2 degrees, like 48 seconds of time | Calculated. Near a border it can matter, and section 4 marks that                                                                  |

**Who chooses:** the customer, because only they know which Aurangabad it was. An operator could only guess. An operator steps in only for a correction that the customer asks for.

### Historical time offsets

| Fact                                                                                                                                          | Status                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The usual source is the public-domain [tz database](https://data.iana.org/time-zones/theory.html). Node 24.15.0 carries version 2026a         | Confirmed, measured                                                                                                                                          |
| It gives India +6:30 from 1 October 1941 to 15 May 1942, and from 1 September 1942 to 15 October 1945                                         | Confirmed: [Asia file](https://raw.githubusercontent.com/eggert/tz/main/asia), measured in Node                                                              |
| Its authors call the only source of these war dates dubious                                                                                   | Same file. The offset itself agrees with the live answer. **The exact nights are not certain**                                                               |
| Before 1970 the data "does not suffice for applications requiring accurate handling of all past times everywhere"                             | Confirmed: [theory page](https://data.iana.org/time-zones/theory.html)                                                                                       |
| Example: Node gives Amsterdam in 1935 the same clock as Brussels                                                                              | Measured. I know Amsterdam had its own time then, but did not look up a source                                                                               |
| Bombay kept its own time (+4:51) until 1955, and Calcutta (+5:53:20) until 1948. The database does not contain this                           | Weak sources: Wikipedia ([Bombay](https://en.wikipedia.org/wiki/Bombay_Time), [Calcutta](https://en.wikipedia.org/wiki/Calcutta_Time)), based on hobby pages |
| AstrologyAPI's guide says a birth in India "takes tzone: 5.5" and does not mention the war. Its service correctly answered +6.5 for July 1943 | Confirmed: [guide](https://astrologyapi.com/developers/v1/guides/birth-time-timezones), saved answer 16                                                      |
| AstrologyAPI does not say where its offsets come from                                                                                         | Confirmed, same guide                                                                                                                                        |

**So:** we calculate the offset ourselves. For birth years since 1970 the database is made for this. The live test of section 16 compares their service with ours. If both use the tz database, which I assume, agreement proves that they read it alike, not that history was so. Truly independent proof for old births would be a birth paper or a newspaper of that time.

### What can honestly be calculated

Measured with our own ascendant formula: 4,000 made-up births per line, anywhere in India. The numbers show how often the ascendant changes its sign inside the margin.

| Margin       | Birth chart (D1) | D4   | D9   | D10  | Dates of the periods move by up to (Venus, the longest) |
| ------------ | ---------------- | ---- | ---- | ---- | ------------------------------------------------------- |
| ± 1 minute   | 2%               | 7%   | 15%  | 17%  | 5 days                                                  |
| ± 5 minutes  | 8%               | 35%  | 74%  | 83%  | 25 days                                                 |
| ± 15 minutes | 25%              | 94%  | 100% | 100% | 75 days                                                 |
| ± 30 minutes | 51%              | 100% | 100% | 100% | 5 months                                                |
| ± 60 minutes | 94%              | 100% | 100% | 100% | 10 months                                               |

- **All houses depend on the ascendant.** Wealth is read from houses 1, 2, 5, 9 and 11. If the ascendant is unsure, there is no honest Dhan Yog report.
- The planets' own signs move slowly. Inside an hour only the Moon is likely to change anything.
- Even an exact minute moves period dates by days. **Reports should name the month, never the day.**
- Unknown time: the Sun and the slow planets usually keep their sign all day. The Moon changes its sign on 44% of days, and its Nakshatra on nearly all. No ascendant, houses, divided chart points, strengths or period dates can be given.
- AstrologyAPI's [guide](https://astrologyapi.com/developers/v1/guides/unknown-birth-time) suggests using noon with a warning. **We do not**, because our rules forbid an invented time. It offers no correction of birth times.

### Annual charts, Doshas and transits

Costs were read from their price list on 24 December 2026 for Phase 07, without GST. Today the page did not show them to my reading tool.

| Area                                                                                                  | Offered                                                                                                                                                                                                    | Cost                                                       | Advice                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Annual charts, `varshaphal_*`, ten operations                                                         | Yes, one year for each call. [The details](https://astrologyapi.com/developers/v1/vedic/varshaphal_details) name Lahiri                                                                                    | ₹0.10 each. Five years cost ₹0.50 for every operation used | **Leave out.** The Dasha periods already carry the five-year outlook. We have no independent reference, and the annual ascendant needs an exact time |
| Doshas: `manglik`, `kalsarpa_details`, `sadhesati_*`, `pitra_dosha_report`                            | Yes. Mostly their own written text, partly HTML ([example](https://astrologyapi.com/developers/v1/vedic/kalsarpa_details))                                                                                 | ₹0.10 each                                                 | **Leave out.** Not about wealth, and the right to use their text is open                                                                             |
| Remedies                                                                                              | Yes, their written text                                                                                                                                                                                    | ₹0.10 each                                                 | **Leave out.** Phase 09 reviews our own                                                                                                              |
| Transits named as such                                                                                | Only under Western: [`tropical_transits`](https://astrologyapi.com/developers/v1/western/tropical_transits/daily), [`natal_transits`](https://astrologyapi.com/developers/v1/western/natal_transits/daily) | Not looked up                                              | **Never.** Not Vedic                                                                                                                                 |
| [`planet_panchang`](https://astrologyapi.com/developers/v1/vedic/planet_panchang), planets on any day | Under Vedic. The page names no zodiac, no Ayanamsha and no use for transits                                                                                                                                | ₹0.10                                                      | **Not proven Vedic.** Leave out. Two optional live calls can settle it                                                                               |

### Conventions

| Convention                                            | Status                                                                                                          |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Ayanamsha: Lahiri. Theirs was 0.004 degrees from ours | Confirmed live, one birth. Checked in every answer                                                              |
| Houses: whole signs                                   | Confirmed live, one birth. Checked in every answer                                                              |
| Rahu and Ketu: **mean node**                          | Not documented. Measured: their Rahu is 0.00003 degrees from the mean node, and 0.6 from the true one           |
| D2, D4, D9, D10: the usual Parashara rules            | Confirmed live, one birth                                                                                       |
| Dasha year: 365.25 days                               | Confirmed live, one birth. Other schools use other years                                                        |
| Ashtakavarga: the usual Parashara tables              | **New:** our own calculation gives exactly their 84 values                                                      |
| Shadbala: the part for exaltation                     | **New:** our own calculation gives their values for all seven planets. The other parts are not recalculated yet |

The last two close a gap that the [Phase 07 review](../phase-07/security-review.md#accepted) had to accept: until now a mix-up in only these two answers went unnoticed.

### Reference charts

| Source                                                                                                  | Independent? | May we use it?                                                                                                                                               | Advice                                     |
| ------------------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| [NASA/JPL Horizons](https://ssd.jpl.nasa.gov/horizons/manual.html): planet positions for any moment     | Yes          | Public service, no account named. Their [site](https://ssd.jpl.nasa.gov/about/) asks for a citation. **No page I read states terms for reusing the numbers** | **Use**, for made-up births, with credit   |
| [astronomy-engine](https://github.com/cosinekitty/astronomy), a calculation package                     | Yes          | MIT licence, no dependencies, tested to ± 1 arcminute by its author                                                                                          | **Use** in the product as a second opinion |
| [Swiss Ephemeris](https://www.astro.com/swisseph/swephinfo_e.htm)                                       | Yes          | AGPL, which would mean opening our whole project, or CHF 700                                                                                                 | Not needed                                 |
| [Jagannatha Hora](https://www.vedicastrologer.org/jh/), a Windows program with strengths and all charts | Yes          | Free. Commercial terms are not stated                                                                                                                        | Optional: an astrologer can compare by eye |
| Astro-Databank and printed collections                                                                  | Partly       | Details of real people. I could not read the terms                                                                                                           | **No**                                     |

**What stays unproven:** no reference we may use covers all of Shadbala and Bhavabala. We check their sums, the exaltation part and the fixed part. The other parts rest on AstrologyAPI alone, and each such finding says so.

### Cost of one Dhan Yog calculation

| Case                                                    | Calls | Without GST |
| ------------------------------------------------------- | ----- | ----------- |
| Exact time, five years touch two main periods           | 13    | **₹1.30**   |
| Exact time, one main period                             | 12    | ₹1.20       |
| Approximate time (no strengths, see section 4)          | 8-11  | ₹0.80-1.10  |
| Unknown time, or held before the first call             | 0     | ₹0.00       |
| Calculated again after a correction, both runs together | 26    | ₹2.60       |

The limits of ₹3 a report, ₹50 a day and ₹500 a month stay. If GST of 18% is added, ₹1.30 becomes ₹1.53. A second correction after two full runs would pass ₹3 and waits for a person.

### Assumptions to settle

| Assumption                                                         | If wrong                                | Settled by                        |
| ------------------------------------------------------------------ | --------------------------------------- | --------------------------------- |
| Real answers for other births, zones and countries pass our checks | Orders are held. No wrong report        | Live test                         |
| Appwrite's Node carries the same time zone data                    | The engine refuses to start calculating | A start-up check, then deployment |
| The compact town file is small enough for the website              | Fewer foreign towns                     | Stage 1 measures it               |
| Prices stay the same                                               | Estimates                               | Price check before live use       |

## 2. Roadmap checklist

| Roadmap item                                                                                   | How it is built                                                | How it is proven                                                                                                              |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Ambiguous birthplaces, coordinates, offset, local time                                         | Town list and explicit choice, sealed snapshot. Section 3      | Tests P and T, browser tests                                                                                                  |
| Exact, approximate and unknown paths                                                           | One rule for the margin. Section 4                             | Tests M. Every left-out result is listed with a reason                                                                        |
| Normalise charts, houses, Ayanamsha, nodes, signs                                              | One common format. Section 5                                   | Tests N, with the saved live answers on this computer only                                                                    |
| Map charts, periods, strengths, Ashtakavarga, annual results, Doshas, remedies where supported | The first four are mapped. The last three get a written reason | Tests N. **The box is ticked with this note**, if you agree with decision 6                                                   |
| Vedic transits checked separately                                                              | Checked: not proven. No substitute in the code                 | Section 1, and a test that no transit or tropical operation exists                                                            |
| Source, date and version, ranges, order, completeness                                          | Sections 6 and 7                                               | Tests F                                                                                                                       |
| Reuse and invalidation                                                                         | Section 8                                                      | Tests C                                                                                                                       |
| **Exit check**                                                                                 | Reference cases of section 13                                  | A results table with every difference. It proves our code and the simulator. **Real answers stay open without the live test** |

## 3. Birthplace and time offset

**Town file.** A script turns the GeoNames files into one compact file in the repository: all of `cities500` for India, Nepal, Bangladesh, Pakistan, Sri Lanka and Bhutan, and `cities15000` for the rest. Each line holds the ID, name, other names in Latin and Devanagari letters, district, state, country, coordinates, zone and population. The file carries its date, its checksum and the credit. A new workspace, `packages/places`, reads it on the server only.

**In the form:**

1. The customer types a town and presses **Find town**. Nothing is searched while typing.
2. At most ten matches appear, larger towns first: "Aurangabad, Aurangabad district, Bihar, India". **None is preselected, even when there is only one.**
3. The customer chooses one. Changing the text removes the choice.
4. Not listed: "Choose the nearest larger town." An order without a chosen town is not possible.

**On the server.** The browser sends only the town's ID. Name, coordinates and zone come from our file. Then the offset is worked out:

| Case                                                                                 | What happens                                                                                  |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| One possible offset                                                                  | Used                                                                                          |
| The clock showed this time twice, for example 14 October 1945, 23:30, in India       | The form asks: before or after the clocks went back? "I don't know" makes it an unsure offset |
| This time never existed, because clocks went forward                                 | The form asks to check the time                                                               |
| Born since 1970                                                                      | Sure                                                                                          |
| India, 1906 to 1969                                                                  | Used, except the next line                                                                    |
| India within 7 days of a war change, greater Mumbai before 1956, Kolkata before 1949 | **Unsure: the order waits for a person** before any paid call                                 |
| Before 1970 outside India, or India before 1906                                      | **Unsure**, the same                                                                          |

**Saved**, all encrypted inside the two existing fields of `birth_profiles`:

- `subjectSealed`: name, local date, local time exactly as typed, margin in minutes.
- `placeSealed`: town ID, name, district, state, country, latitude, longitude, zone, offset in seconds, how sure it is and why, version of the town file and of the time zone data.

The readable columns `timezoneId` and `utcOffsetMinutes` stay empty. A wartime offset would tell the birth years, and the column holds whole minutes only. `inputHash` covers all of it.

The report engine works out the offset again and compares. A difference holds the order. At its start it checks four known offsets, among them India 1943, and refuses to calculate if one is wrong.

## 4. Exact, approximate and unknown

One rule for all: **take the earliest and the latest possible moment, and keep only what is the same at both ends and everywhere between.** The paid calls always use the time the customer typed.

| Customer says                                       | Margin    | Path                                                                                 |
| --------------------------------------------------- | --------- | ------------------------------------------------------------------------------------ |
| "I know the exact time"                             | None      | Everything. A result that changes within one minute is kept and marked `near_border` |
| "I know it roughly", within 5, 15, 30 or 60 minutes | As chosen | Rising sign the same over the margin: the shorter list below. Otherwise no order     |
| "I know it roughly", less sure than an hour         | -         | Treated as unknown                                                                   |
| "I don't know it"                                   | -         | **No order for this report.** The form says why. An existing order is held at ₹0     |

| Result                                 | Exact | Approximate, rising sign certain                                | Unknown  |
| -------------------------------------- | ----- | --------------------------------------------------------------- | -------- |
| Ascendant sign, houses and their lords | Yes   | Yes                                                             | Left out |
| Ascendant degree and Nakshatra         | Yes   | Nakshatra only if it stays the same                             | Left out |
| Planet signs and Nakshatras            | Yes   | Each one that stays the same                                    | Left out |
| D2, D4, D9, D10: planets               | Yes   | Each one that stays the same                                    | Left out |
| D2, D4, D9, D10: ascendant and houses  | Yes   | Only if it stays the same, which is rare                        | Left out |
| Ashtakavarga                           | Yes   | Only if all signs stay the same                                 | Left out |
| Shadbala, Bhavabala                    | Yes   | **Left out and not bought.** Several parts depend on the minute | Left out |
| Main periods                           | Yes   | With the earliest and latest date of each change                | Left out |
| Sub-periods                            | Yes   | Only if their dates move by 30 days or less                     | Left out |
| Tithi, Yoga, Karana and similar        | Yes   | Left out                                                        | Left out |

For an unknown time, some planet signs would be certain. We leave them out as well, because they do not make a wealth report. A later product may use them.

**Every left-out result is listed** with its name and one reason: `time_unknown`, `changes_in_margin`, `needs_exact_time`, `not_supported`, `not_verified` or `offset_unsure`. The list belongs to the result. A later chapter that needs a missing finding cannot be written.

The website can tell the customer beforehand, because the rising sign needs only our own small formula. It moves to `packages/core`. The website still cannot import the calculation package.

**What remains:** a customer can claim more certainty than they have. The form points them to birth papers, but nothing can prove it.

## 5. One common format

`packages/astrology/src/findings.ts`. Built from the saved answers, always with the same result for the same answers.

```text
CalculationResult
  schemaVersion 1, plan "dhan_yog" v2, mode simulated|live
  conventions   zodiac sidereal, ayanamsha lahiri + value, houses whole_sign, node mean, dasha year 365.25
  time          precision, margin in minutes, offset status            (no birth details)
  findings      id -> value, certainty, source
  omitted       id -> reason
```

| Finding                                     | Value                                                              |
| ------------------------------------------- | ------------------------------------------------------------------ |
| `d1.ascendant`, `d1.house.1` to `12`        | Sign, lord, planets in the house                                   |
| `d1.planet.sun` to `ketu`                   | Degree, sign, house, Nakshatra, quarter, lord, retrograde, combust |
| `d2`, `d4`, `d9`, `d10` with the same parts | Sign and house                                                     |
| `dasha.main.1` to `9`, `dasha.sub.1.1` ...  | Planet, start and end, each with an earliest and latest date       |
| `strength.planet.*`, `strength.house.*`     | Value, needed value, percent, rank                                 |
| `points.sign.*`                             | Total, and the points of each planet                               |
| `panchang.*`                                | Tithi, Yoga, Karana                                                |

- Planets, signs and Nakshatras get fixed IDs from our own lists. Their spellings, such as "Bharni" and "Uttra Shadha", are mapped. An unknown spelling refuses the answer.
- `certainty` is `certain`, `near_border` or `range`.
- Text from the provider is never a finding. Only fixed names and numbers are.

## 6. Source, date and version

Every finding holds the operation it came from, `calculatedAt`, the provider version we noted, the version of our check, the version of the mapping, and `simulated` or `live`. It also says how it was checked: `recalculated` (by us), `consistent` (sums and relations hold) or `provider_only`. Reports can therefore never present a weak finding as a proven one.

The date comes from the saved answer, not from the day the result is read again.

## 7. Checks

| Kind          | Check                                                                                                                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Range         | All checks of Phase 07 stay                                                                                                                                                                               |
| Our own sky   | **New:** Moon and planets within 0.05 degrees of astronomy-engine, Rahu of the mean node, direction of movement. Until now only the Sun and the ascendant were compared. The Moon decides all Dasha dates |
| Recalculated  | **New:** all 84 Ashtakavarga values, the exaltation part of Shadbala, sub-periods to the day                                                                                                              |
| Dates         | No gap, right order and length, birth inside the first period, five years covered                                                                                                                         |
| Completeness  | Every finding of the plan is present or in the left-out list. Never both, never neither                                                                                                                   |
| Contradiction | Same sign, house and Nakshatra in all answers. Divided charts follow from the degrees. Houses follow from the ascendant                                                                                   |
| Certainty     | Nothing marked certain changes inside the margin                                                                                                                                                          |

A failed check holds the order with a code. It never drops the finding quietly and never picks one of two answers.

## 8. Reuse

| Question                          | Rule                                                                                                                   |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| When is a saved answer used again | Same order, birth profile revision, question, plan, check version, language and mode. As in Phase 07                   |
| Corrected birth detail            | New revision, so no old answer matches. The old answers are emptied in the same transaction                            |
| New check or provider version     | Not used. It is asked again, inside the limit of ₹3                                                                    |
| New version of our mapping only   | The same answers are mapped again. No new cost                                                                         |
| Time window                       | The five years start on the order date, so a retry asks the same. Everything ends with the birth details               |
| The common format                 | **Not saved.** It is rebuilt from the encrypted answers. The job notes its checksum, counts and versions, nothing else |

## 9. Reading birth details

- A new internal identity, `birth_reader`, may read `birth_profiles` by ID and nothing else. It cannot list, and it cannot see customers. The calculation identity still cannot read profiles.
- The engine takes the profile ID from the order, and checks that the profile belongs to the same customer and is not deleted. It opens both fields, throws the name away at once, and passes on only date, time, margin, coordinates and offset.
- **Key: `ARTHAVEDA_DATA_KEY_V1`, which the engine already needs for saved answers.** No new key. `ARTHAVEDA_LOOKUP_KEY` is needed as before. Both must be the same values as on the website. Tests and Appwrite checks use throwaway keys. Creating lasting ones is a later step that needs you.
- The built-in made-up birth disappears from the engine. An order without readable details is held.

## 10. Corrections and review

| Code                                          | Meaning for a person                          | Paid before? |
| --------------------------------------------- | --------------------------------------------- | ------------ |
| `birth_time_needed`                           | No birth time, or the margin is too wide      | No           |
| `offset_unsure`                               | Old or unclear clock time. Confirm the offset | No           |
| `offset_differs`                              | Website and engine disagree on the offset     | No           |
| `place_missing`                               | Old order without a chosen town               | No           |
| `details_unreadable`                          | Wrong key or damaged details                  | No           |
| `answer_invalid`, `result_unknown` and others | As in Phase 07                                | Maybe        |

**Correcting.** A tested function for a person, `correctBirthDetails`, works for an order that is waiting or held. In one transaction it adds a new revision, points the order to it, empties the replaced revision and all old answers, queues the job again and writes an activity entry with a reason code only. If a worker is busy with the order, the worker wins and the person tries again.

**Confirming an unsure offset** is the same function with an offset chosen by a person. The result says that a person chose it.

- An order with an unsettled paid call is released first, as in Phase 07. Its money stays counted.
- After the details were deleted, or once the order is finished, nothing can be corrected. New report versions come with Phase 11.
- **There is no screen yet.** Admin screens for orders are Phase 18, and contact by WhatsApp is Phase 17. Until then a correction needs a developer. That is fine for made-up data, not for real customers.

## 11. Screens and words

Phone and desktop use the same order. On a phone the matches are full-width rows at least 44 px high. On a desktop they stand in the 640 px form column.

| Where                  | Words                                                                                                                                                                                   |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Town                   | "Place of birth" · hint "Town or city, for example Nashik." · button **Find town**                                                                                                      |
| Matches                | "Choose the right place" · "Not here? Choose the nearest larger town."                                                                                                                  |
| Nothing found          | "We found no town with this name. Try another spelling or the nearest larger town."                                                                                                     |
| Credit                 | "Town list: GeoNames, CC BY 4.0, shortened by us."                                                                                                                                      |
| Rough time             | "How close is this time?" · Within 5 minutes · Within 15 minutes · Within half an hour · Within an hour · Less sure                                                                     |
| Clock shown twice      | "The clocks were set back that night, so this time came twice. Which one was it?" · The first · The second · I don't know                                                               |
| Time never existed     | "The clocks were set forward that night, so this time did not exist. Please check it."                                                                                                  |
| No time                | "This report needs a birth time. Without it we can't work out the houses and periods it is about, and we never guess. A birth certificate, hospital record or older relative may help." |
| Margin too wide        | "With this margin we can't tell which sign was rising, and this report depends on it. If you can find a closer time, we can prepare it."                                                |
| Review, rough time     | "Because the time is rough, your report leaves out:" and the list in plain words, such as "strengths of planets and houses"                                                             |
| Review, place          | "Aurangabad, Bihar, India" and "Clock time then: 5 hours 30 minutes ahead of UTC"                                                                                                       |
| Order page, held order | "We are checking your order. It takes longer than usual. You don't need to do anything now." Today it says that it is being prepared                                                    |

No birth detail appears on the order page, as before. **Admins see nothing new.** The codes of section 10 get their plain words in the code, ready for Phase 18.

New endpoints, with the origin check, size limit and headers of the others: `POST /api/checkout/places` (text in, at most ten towns out) and `POST /api/checkout/birth` (is it possible, and what is left out). Both save nothing and log no input.

## 12. Privacy and threats

- Birth details stay out of addresses, logs, errors, usage rows, job notes, activity entries and browser files. The page keeps them in memory only. Tests put made-up markers into every failure and search for them, as in Phase 07.
- Town searches go to our server only. AstrologyAPI receives date, time, coordinates with two decimals and offset. Never the town's name.
- The saved paid answers in `dist/` stay on this computer. Tests that read them are skipped where the file is missing, so GitHub never needs them.
- Test files hold made-up births only.

| Threat                                    | Protection                                                     | What remains                                                             |
| ----------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Wrong town with the same name             | Explicit choice with district and state                        | A customer can still press the wrong one. The review step shows it again |
| Wrong hour for an old birth               | Own calculation, unsure cases are held                         | The history books can be wrong                                           |
| Browser sends false coordinates or offset | It can send only a town ID, and everything is worked out again | -                                                                        |
| A pretended exact time                    | Clear wording, `near_border` marks                             | Cannot be proven                                                         |
| Somebody else's chart in one answer       | Our own sky, recalculated points                               | A few parts of the strengths                                             |
| Engine reads other people's details       | Read by ID only, taken from the order                          | On Appwrite the server key reaches every table. The limit is in our code |
| Engine key leaks                          | One key, server only, not in logs                              | It opens names and numbers too, as already known from Phase 05           |
| Old answers after a correction            | New revision, old answers emptied in the same step             | -                                                                        |
| Correction while a worker calculates      | Version numbers: one wins                                      | -                                                                        |
| Endless corrections empty the wallet      | ₹3 for each order, whatever the revision                       | -                                                                        |
| Search flooded by a robot                 | Short input, ten results, no database use, origin check        | Some load on the website                                                 |
| Altered town file or package              | Checksum tested, exact package version in the lockfile         | We trust GeoNames and the package author                                 |
| Markup in a town name                     | Checked when the file is built, always shown as text           | -                                                                        |
| Time zone data differs between machines   | Start-up check, versions saved, engine compares                | -                                                                        |
| Simulated results taken for real          | `mode` in every finding                                        | -                                                                        |

**New tables: none. New fields: none. New migration: none. New keys: none.** New are two internal identities (`birth_reader`, `birth_correction`), one activity code (`order.birth_corrected`), one workspace (`packages/places`), one data file and one outside package.

## 13. Tests and reference cases

| Group | Tests                                                                                                                                                                                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P     | Same name in two states, in one state, in two countries. Old names, Hindi letters, PIN code or phone number typed. Unknown ID, invented coordinates. No preselection                                                                                   |
| T     | 00:00, 23:59, 31 December, 29 February, 29 February in a year without one. India on each side of all four war changes. Clock shown twice, never existed. New York, London 1970, Kathmandu 1985/86, Sydney. An altered time zone table stops the engine |
| M     | Each margin, rising sign on both sides of a border, unknown time without any request, every row of the table in section 4                                                                                                                              |
| N     | Each answer becomes the common format. All spellings. The same answers give the same checksum                                                                                                                                                          |
| F     | Missing answer, gap, planet in two places, Moon moved by one degree, points of another person, strengths of another person: held                                                                                                                       |
| C     | Retry pays nothing. Correction finds no old answer. New mapping pays nothing. Third full run stops at ₹3                                                                                                                                               |
| W     | Two workers on one order. Correction against worker, cancellation against correction, clean-up against correction                                                                                                                                      |
| L     | No detail in logs, errors, rows, addresses or browser files                                                                                                                                                                                            |
| E     | Browser tests on phone and desktop: choose between two towns, rough time with its list, no time, clock shown twice, keyboard only                                                                                                                      |

**Reference cases, all made up, for your approval with this plan:**

| #   | Birth                                         | Shows                           |
| --- | --------------------------------------------- | ------------------------------- |
| R1  | 10 May 1990, 19:55, Mumbai                    | The live answer we already have |
| R2  | 15 August 1985, 00:00, Delhi                  | Midnight                        |
| R3  | 31 December 1999, 23:59, Chennai              | Year boundary                   |
| R4  | 29 February 1988, 06:10, Kolkata              | Leap day                        |
| R5  | 1 July 1943, 08:30, Nagpur                    | Wartime offset                  |
| R6  | 14 October 1945, 23:30, Lucknow               | Clock shown twice               |
| R7  | 20 March 1978, 12:20, Aurangabad, Bihar       | Same name                       |
| R8  | 20 March 1978, 12:20, Aurangabad, Maharashtra | Same name                       |
| R9  | 4 July 1982, 09:15, New York                  | Summer time abroad              |
| R10 | 15 January 1970, 07:40, London                | Winter with +1                  |
| R11 | 1 June 1985, 17:05, Kathmandu                 | +5:30 before 1986               |
| R12 | 21 December 1995, 22:45, Sydney               | Southern half of the Earth      |

For each we compare planet positions with JPL Horizons, minus the Lahiri value, and publish every difference in `verification.md`. Everything else in these charts follows from positions and rules that we recalculate. The simulator uses astronomy-engine from this phase on, so its charts are the real sky. **For all cases except R1 this proves our code, not AstrologyAPI.** The live test proves more.

## 14. Downloads and outside requests

Approved together with the plan. All are free and need no account that I know of. If one asks for an account or terms, I stop and ask.

| #   | What                                                                                                                                      | Size                     | Sent                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | -------------------------------------------------------- |
| D1  | `cities500.zip`, `cities15000.zip`, `admin1CodesASCII.txt`, `admin2Codes.txt` from [GeoNames](https://download.geonames.org/export/dump/) | 13, 3.2, 0.15 and 2.3 MB | Nothing                                                  |
| D2  | npm package `astronomy-engine` 2.1.19, exact version                                                                                      | 1.8 MB unpacked          | Nothing                                                  |
| D3  | JPL Horizons: about 100 single requests with pauses, for the moments of R1 to R12                                                         | Small                    | Date and time in UTC of made-up births. No place or name |

Only the compact town file and the JPL numbers go into the repository, both with credit. Your approval also covers these for a public repository.

## 15. Appwrite steps

On `arthaveda-dev` only, after the local stages pass, with the `dev` key through `node --env-file=.env.local`. No value is shown. Made-up births, throwaway keys in memory, simulated answers. **One approval covers A1 to A5.**

| #   | Step                                                                                                                                                                                                                                          | Changes                        | Undo                                         |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------- |
| A1  | Read only: structure as expected, row counts. Stop at any difference                                                                                                                                                                          | None                           | Not needed                                   |
| A2  | Without a key: reading and listing `birth_profiles`, `customers` and `calculation_cache` must be refused                                                                                                                                      | None                           | Not needed                                   |
| A3  | Made-up orders dated 2090, so the deployed Functions leave them alone: exact time, rough time, unknown time, unsure offset, wrong key, two workers at the same moment, correction with new calculation, correction against a worker, clean-up | Made-up rows and test counters | A4                                           |
| A4  | Delete exactly the rows that this run noted                                                                                                                                                                                                   | Test rows gone                 | Cannot be undone. Only rows this run created |
| A5  | Compare all row counts with A1                                                                                                                                                                                                                | None                           | Not needed                                   |

A few entries in the activity log stay, because that log only grows. Expected use: about 1,500 reads and 1,200 writes, estimated from the Phase 07 run.

**Not touched:** structure, owner, authenticator, team, sign-in methods, keys, deployed Functions, and rows that exist already.

## 16. Optional live test calls

**Not covered by the plan's approval.** They need your separate yes with the amount. Best after stage 6, when all checks exist. Only births from section 13 are used. They belong to nobody.

| No.   | Call                                                                                                              | Learns                                                         | Expected |
| ----- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | -------- |
| 1     | `planets` for R5 (wartime). **Stop here if it does not fit**                                                      | Their chart agrees with our offset                             | ₹0.10    |
| 2-6   | `planets` for R2, R4, R9, R10, R12                                                                                | Midnight, leap day, abroad, southern half                      | ₹0.50    |
| 7-10  | `timezone_with_dst` for Kolkata 15 June 1942, New York 4 July 1982, London 15 January 1970, Kathmandu 1 June 1985 | Their offsets against ours: +5.5, -4, +1, +5.5                 | ₹0.40    |
| 11-22 | The other twelve calls of a full report for R5                                                                    | A second complete chart: points, strengths, periods, mean node | ₹1.20    |
| 23-24 | `planet_panchang` for 1 January 2027 and 1 January 2030                                                           | Whether it is Vedic, and whether it answers for the future     | ₹0.20    |

**Expected: ₹2.40, or ₹2.83 if GST is added. Hard maximum: ₹3.00 at list prices and 24 requests**, both fixed in the tool. If R5 touches one main period only, it is ₹0.10 less. The tool stops at the first unknown result, never repeats a call, and leaves a mark that refuses a second run. No top-up. Answers stay on this computer, outside Git. The old tool stays locked.

## 17. Stages

| Stage | Content                                                                                      | Commit when                     |
| ----- | -------------------------------------------------------------------------------------------- | ------------------------------- |
| 1     | Town file, search, offsets                                                                   | Tests P, T                      |
| 2     | Our own sky, margins, new checks, JPL comparison, simulator with the real sky                | Tests M, F, first results table |
| 3     | Common format, left-out list, versions, plan version 2                                       | Tests N                         |
| 4     | Engine reads sealed details, holds, correction, reuse                                        | Tests C, W                      |
| 5     | Form, review and order page on phone and desktop                                             | Tests E                         |
| 6     | Privacy tests, tools for sections 15 and 16 (live tool not run)                              | Tests L                         |
| 7     | Independent security review, fixes, second check of the fixes                                | All findings fixed or listed    |
| 8     | Appwrite steps, full check, browser tests in development mode, documents, push, pull request | GitHub's checks pass            |

Merging waits for your yes.

## 18. Owner decisions

| No. | Question                                       | Recommendation                                                                                                                                        |
| --- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Who chooses the town, and from which list?     | **The customer, from the free GeoNames list**, with a small credit in the form                                                                        |
| 2   | No birth time                                  | **Do not take the order**, and say why. The alternative is an order that can never be finished                                                        |
| 3   | Rough birth time                               | **Ask how rough. Prepare a shorter report only if the rising sign is certain.** Within half an hour, about half of the customers would be turned away |
| 4   | Old births with an unsure clock time           | **Hold for a person** before any paid call. Few living customers are affected                                                                         |
| 5   | Add `astronomy-engine` as a second opinion     | **Yes.** Free, MIT licence. Without it we cannot check the Moon or judge a rough time                                                                 |
| 6   | Annual charts, Doshas, remedies, transits      | **Leave all out for now**                                                                                                                             |
| 7   | Reference cases R1 to R12 with NASA data       | **Approve.** Some parts of the strengths stay unproven. An astrologer could compare them later                                                        |
| 8   | Downloads D1 to D3 and Appwrite steps A1 to A5 | **Approve with the plan**                                                                                                                             |
| 9   | Live test, at most ₹3.00                       | **Separate.** Decide now or after stage 6                                                                                                             |

## 19. Not in this phase

- Wealth rules, meaning of findings, remedies (Phase 09). AI, text and PDF (Phases 10 to 12).
- Annual charts, Doshas, transits, finding a birth time, other Ayanamshas or house systems.
- Live use in the product, updating the Functions on Appwrite, lasting keys, top-up, contact with AstrologyAPI.
- Admin screens for held orders and corrections (Phase 18). Messages to customers (Phase 17). Payments (Phase 22).
- Real WhatsApp sign-in stays off and untouched.

**Still open from before:** AstrologyAPI's written answer about selling reports made from their data, and the Appwrite usage check of Phase 04 (C15), which has been due since 25 December 2026. Neither blocks this plan. The first blocks the first sale.
