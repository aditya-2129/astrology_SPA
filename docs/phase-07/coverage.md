# Phase 07 | Coverage list

What AstrologyAPI offers, what our code can use, and how far each part is proven. Sources: the [operation pages](https://astrologyapi.com/developers/v1/vedic) and the [price list](https://astrologyapi.com/credits-calculator), read on 24 December 2026. Paths are below `https://json.astrologyapi.com/v1/`. Prices are without GST.

## Status

| Status     | Meaning                                                            |
| ---------- | ------------------------------------------------------------------ |
| documented | Described on their pages. We never tried it                        |
| simulated  | Our request and our check are tested with samples and made-up data |
| live       | A real answer passed our check                                     |

**All 14 operations in the code are live-checked, with one made-up birth on 25 December 2026** ([results](verification.md#live-test)). This is no permission to use them: the product cannot make real calls. An operation without a line in the first table has no code and cannot be called.

## Operations in the code

A test compares this table with `packages/astrology/src/catalogue.ts`. "Birth" means day, month, year, hour, minute, latitude, longitude and time offset.

<!-- operations:start -->

| Operation           | Path                | Input                      | What we keep                                      | Cost  | Needs first                         | Exact birth time | True for  | Languages                   | Check | Status |
| ------------------- | ------------------- | -------------------------- | ------------------------------------------------- | ----- | ----------------------------------- | ---------------- | --------- | --------------------------- | ----- | ------ |
| `geo_details`       | `geo_details`       | Place name, number of rows | Towns with coordinates, zone and country          | ₹0.06 | -                                   | No               | The order | English                     | v1    | live   |
| `timezone_with_dst` | `timezone_with_dst` | Coordinates, date          | Hours ahead of UTC on that day                    | ₹0.10 | `geo_details`                       | No               | The order | English                     | v1    | live   |
| `birth_details`     | `birth_details`     | Birth                      | Ayanamsha, sunrise and sunset                     | ₹0.10 | `timezone_with_dst`                 | Yes              | Always    | Their 8, we ask for English | v1    | live   |
| `astro_details`     | `astro_details`     | Birth                      | Ascendant, Moon sign, Nakshatra, Tithi and others | ₹0.10 | `timezone_with_dst`                 | Yes              | Always    | Their 8, we ask for English | v1    | live   |
| `planets`           | `planets`           | Birth                      | Nine planets and the ascendant                    | ₹0.10 | `timezone_with_dst`                 | Yes              | Always    | Their 8, we ask for English | v1    | live   |
| `horo_chart_d2`     | `horo_chart/D2`     | Birth                      | Twelve signs with their planets                   | ₹0.10 | `timezone_with_dst`                 | Yes              | Always    | English                     | v1    | live   |
| `horo_chart_d4`     | `horo_chart/D4`     | Birth                      | Twelve signs with their planets                   | ₹0.10 | `timezone_with_dst`                 | Yes              | Always    | English                     | v1    | live   |
| `horo_chart_d9`     | `horo_chart/D9`     | Birth                      | Twelve signs with their planets                   | ₹0.10 | `timezone_with_dst`                 | Yes              | Always    | English                     | v1    | live   |
| `horo_chart_d10`    | `horo_chart/D10`    | Birth                      | Twelve signs with their planets                   | ₹0.10 | `timezone_with_dst`                 | Yes              | Always    | English                     | v1    | live   |
| `shadbala`          | `shadbala`          | Birth                      | Strength of seven planets                         | ₹0.10 | `timezone_with_dst`                 | Yes              | Always    | English                     | v1    | live   |
| `bhavabala`         | `bhavabala`         | Birth                      | Strength of twelve houses                         | ₹0.10 | `timezone_with_dst`                 | Yes              | Always    | English                     | v1    | live   |
| `sarvashtak`        | `sarvashtak`        | Birth                      | Points of twelve signs                            | ₹0.10 | `timezone_with_dst`                 | Yes              | Always    | Their 8, we ask for English | v1    | live   |
| `major_vdasha`      | `major_vdasha`      | Birth                      | Nine main periods                                 | ₹0.10 | `timezone_with_dst`                 | Yes              | Always    | Their 8, we ask for English | v1    | live   |
| `sub_vdasha`        | `sub_vdasha/:md`    | Birth, main period         | Nine sub-periods of one main period               | ₹0.10 | `timezone_with_dst`, `major_vdasha` | Yes              | Always    | Their 8, we ask for English | v1    | live   |

<!-- operations:end -->

All answers belong to one order and end with the customer's birth details, however long the astronomy stays true.

## What each check refuses

| Operation                      | Besides missing fields, wrong types and impossible values                                                       |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `geo_details`                  | More towns than asked for, text with markup                                                                     |
| `timezone_with_dst`            | Hours that do not fit the milliseconds, another date                                                            |
| `birth_details`                | Input that is not repeated exactly, an Ayanamsha that is not Lahiri                                             |
| `astro_details`                | A sign with the wrong lord                                                                                      |
| `planets`                      | A degree that does not fit its sign, Nakshatra or house, a missing or double planet, Rahu and Ketu not opposite |
| `planets` with `astro_details` | A different ascendant, Moon sign or Nakshatra quarter, or a Sun or ascendant that is not where we calculate it  |
| `horo_chart` D2, D4, D9, D10   | Signs out of order, a planet missing or twice, or a sign that does not follow from the degrees in `planets`     |
| `shadbala`, `bhavabala`        | Parts that do not add up, a wrong percentage or ranking                                                         |
| `sarvashtak`                   | Rows that do not add up, or a total other than 337                                                              |
| `major_vdasha`, `sub_vdasha`   | Gaps, wrong order or length, a birth outside the first period, sub-periods that do not fill their main period   |

Unknown extra fields are dropped and reported by a code.

## Offered, but without code

| Operations                                                                                             | Cost                | Status     | Why not now                                                                      |
| ------------------------------------------------------------------------------------------------------ | ------------------- | ---------- | -------------------------------------------------------------------------------- |
| `horo_chart_image/:chartId`                                                                            | ₹0.10               | documented | We draw our own charts. English and Hindi only                                   |
| `planets/extended`, `planet_nature`, `planet_ashtak/:planet_name`, `bhav_madhya`, `ayanamsha`          | ₹0.10               | documented | Possible evidence for Phase 08 or 09                                             |
| `basic_gem_suggestion`, `rudraksha_suggestion`, `puja_suggestion`                                      | ₹0.10               | documented | Their written text. Waits for the terms and our own remedy review                |
| `varshaphal_*` (ten operations)                                                                        | ₹0.10 for each year | documented | Annual charts. Phase 08 decides                                                  |
| `current_vdasha_all`, `current_vdasha_date`                                                            | ₹0.10               | documented | Depend on the day of the call. The main and sub-periods say the same for any day |
| `sadhesati_*`, `kalsarpa_details`, `manglik`, `pitra_dosha_report`                                     | ₹0.10               | documented | Later products                                                                   |
| `general_house_report`, `general_rashi_report`, `general_ascendant_report`, `general_nakshatra_report` | ₹0.10               | documented | Their written text, English and Hindi. Nakshatra text in English only            |
| `numero_*`                                                                                             | ₹0.10               | documented | Need a name. For the numerology product                                          |
| `planet_panchang`                                                                                      | ₹0.10               | documented | Transits, Phase 08                                                               |
| Panchang, Muhurta, matching, KP, Lal Kitab, Jaimini, Char and Yogini Dasha, biorhythm                  | ₹0.10 to ₹0.30      | documented | No product needs them yet                                                        |
| Western, tarot, horoscopes, PDF, audio, chat, palm, face, Vastu, human design                          | Various             | documented | Not planned. Tropical results must not replace Vedic ones                        |
| `graha_drishti`, `panchadha_maitri`, `vedic_horoscope`                                                 | Priced              | no page    | Their documentation pages do not exist                                           |

## Not offered

- An operation that finds Dhan Yogas in a birth chart. Our own reviewed rules follow in Phase 09.
- Gujarati and Punjabi in the Vedic operations.
- A choice of Ayanamsha in these operations. `birth_details` shows the one used, and we check it.
- Birth-time correction, or calculation without a birth time.
- Published request limits, request IDs, answer versions, or protection against double charging.
