# Phase 05 | Verification

**Status, 24 December 2026: built, and checked with made-up data on this computer and on `arthaveda-dev`. Not deployed.** Built in [pull request 5](https://github.com/aditya-2129/astrology_SPA/pull/5). The hosted check and one fix came afterwards.

## Final local run

`npm.cmd run check` on Windows, Node 24.15.0: exit 0.

| Part                                                                   | Result                                                                      |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Unit and integration tests                                             | 823 passed in 73 files                                                      |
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

## Appwrite results

24 December 2026, `arthaveda-dev`, approved by the owner. Made-up orders only. Migration `0008` added `customers`, `birth_profiles` and `consents`: 217 parts match, nothing missing, no drift.

`scripts/checkout-hosted.ts` places orders through the endpoints' own code, dated 2090 so the deployed Functions leave them alone.

| No. | Check                                                                          | Result |
| --- | ------------------------------------------------------------------------------ | ------ |
| K1  | One order is saved with all its records in one step                            | Pass   |
| K2  | Name, number, birth date and place are not readable in the database            | Pass   |
| K3  | Only the browser that ordered can open the order                               | Pass   |
| K4  | Without a key, reading, listing and adding are refused on the three new tables | Pass   |
| K5  | Two identical orders at the same moment give one, three times                  | Pass   |
| K6  | Four people ordering at the same moment all succeed                            | Pass   |
| K7  | Cancelling empties the encrypted details                                       | Pass   |
| K8  | Cancelling against a worker: exactly one wins. Guest three times, worker twice | Pass   |
| K9  | The website's own hosted settings open the form and the order                  | Pass   |
| K10 | The clean-up by date closes, empties and separates old orders                  | Pass   |

**Four runs.** The first passed 8 of 10. K4 and K10 failed because of the check itself: it sent an incomplete row, which Appwrite answered before looking at the permission, and one of its own reads failed without a retry. Both were corrected, and the next three runs passed 10 of 10. In the first three runs the worker won every race of K8, so the last one gave the guest a head start.

**One defect found and fixed:** the order form read the same settings again for each of the nine languages. One order now reads 65 rows instead of 291 and writes 16. Opening the form page reads settings once more.

**Afterwards:** all made-up rows removed, the three tables empty, the admin membership check passes. Entries in the activity log stay. The first run used a short-lived key typed by the owner. The others used the `dev` key, as the owner asked; its value was not shown.

**Not proven here:** the built website in a browser against Appwrite, real visitor addresses, cookies on the real domain, and a deployed Function processing a guest order. The Functions there still run the older code. A key limited to rows was not tried.

## Not done

- **Keys:** no lasting encryption keys exist. Each check made its own and dropped them.
- **Legal:** the notice is a draft with missing words in brackets.
- **Operation:** no scheduled clean-up, no removal of whole rows, no human check against floods.
- No test with a screen reader or a real phone.

## Try it

`node scripts/admin-sim-dev.ts`, then open `/order/syn-dhan-yog` on the address it shows. Use made-up details only. Orders disappear when it stops.
