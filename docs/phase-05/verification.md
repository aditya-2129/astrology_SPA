# Phase 05 | Verification

**Status, 24 December 2026: built and checked on this computer with made-up data. Not deployed and not checked on Appwrite, so the phase is not closed.** [Pull request 5](https://github.com/aditya-2129/astrology_SPA/pull/5).

## Final local run

`npm.cmd run check` on Windows, Node 24.15.0: exit 0.

| Part                                                                   | Result                                                                      |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Unit and integration tests                                             | 817 passed in 72 files                                                      |
| Production browser tests                                               | 46 passed: 20 on a phone size, 20 on a desktop size, 6 local hosted sign-in |
| ESLint, Prettier, route types, both TypeScript projects                | Passed                                                                      |
| Mock infrastructure plan, Function packaging, guarded production build | Passed                                                                      |

Known warnings: module type and colour variables, as in earlier phases. The lockfile gained only the new workspace, no outside package. No clean install was done.

## Checklist

| Roadmap item                             | Evidence                                                                          |
| ---------------------------------------- | --------------------------------------------------------------------------------- |
| Orders without login, data use explained | `checkout-orders.test.ts` A-01 to A-03, `checkout.spec.ts` X-01 and G-01          |
| Numbers, buyer and subject apart         | `customer-rules.test.ts` B-01, B-03, B-04, `checkout-orders.test.ts` B-02         |
| Provisional record, nothing revealed     | `checkout-orders.test.ts` C-01, C-02, C-04, C-05, `guest-records.test.ts` C-03    |
| Choices and notice version               | `guest-records.test.ts` D-01 to D-03                                              |
| Narrow, revocable access                 | `checkout-access.test.ts` E-01 to E-07                                            |
| No duplicates                            | `checkout-orders.test.ts` F-01 to F-06, `checkout.spec.ts` G-02                   |
| Retention and deletion                   | `retention.test.ts` H-01 to H-05                                                  |
| **Exit check**                           | `checkout.spec.ts` X-01 and X-02, at 360 and 1280 px. Key screens also fit 320 px |

Reports and cached results have a decided period but no table yet, so their deletion is a rule only.

The browser files and generated pages were searched for made-up personal data, key names and simulator markers: none found. The change was searched for real contact details and secrets: none found. Screenshots were looked at, not only tested.

The [independent review](security-review.md) found ten defects in two rounds, all fixed. Its open risks are listed there.

## Not done

- **Appwrite:** migration `0008` is not applied and no keys exist. Hosted checks need a separate approval ([list](implementation-plan.md#13-stages)).
- **Legal:** the notice is a draft with missing words in brackets.
- **Operation:** no scheduled clean-up, no removal of whole rows, no human check against floods.
- No test with a screen reader or a real phone.

## Try it

`node scripts/admin-sim-dev.ts`, then open `/order/syn-dhan-yog` on the address it shows. Use made-up details only. Orders disappear when it stops.
