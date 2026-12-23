# Phase 02 | Verification checklist

Status values: `pending`, `pass`, `fail`, `blocked`. Gemini fills sections 1 to 4. A local pass never satisfies a hosted check. Keep output short and free of secrets.

**Rules**

- Routine tests need no credentials and make no network calls. `tests/offline.ts` and `tests/loopback.mjs` stay active and are not weakened.
- Use a fixed clock and a seeded ID source. No sleeping in tests.
- Run everything sequentially with `npm.cmd`. Never run a Next.js build and type generation together.
- For negative tests, assert the error code and that nothing was written.

## 1. Static validation

| ID   | Check                                                                                                              | Status  |
| ---- | ------------------------------------------------------------------------------------------------------------------ | ------- |
| T-A1 | Import boundaries hold, and a deliberately bad import sample is caught                                             | pending |
| T-A2 | Only the approved dependencies were added. Phase 01 versions are unchanged                                         | pending |
| T-A3 | No enum, namespace or parameter property syntax. Each package's entry point loads in plain Node 24                 | pending |
| T-B1 | Exactly the 30 approved table IDs, seven with phase 2                                                              | pending |
| T-B2 | All definitions pass the validator                                                                                 | pending |
| T-B3 | Duplicate table, column and index IDs are each rejected                                                            | pending |
| T-B4 | Unknown type, bad bounds, reserved word and long ID are each rejected                                              | pending |
| T-B5 | Required with default, and an optional column in a unique index, are rejected                                      | pending |
| T-B6 | Oversized row and oversized index are rejected, with a passing case exactly at each limit                          | pending |
| T-B7 | Missing, circular and later-phase dependencies are rejected                                                        | pending |
| T-B8 | Unique constraints exist for slug, SKU, order number, idempotency, job key, token hash and each version identifier | pending |
| T-B9 | Canonical JSON and row IDs match fixed expected values and are at most 36 characters                               | pending |
| T-D1 | Every table and the bucket have empty permissions, and row and file security are off                               | pending |
| T-D2 | Adding any role to any resource fails validation                                                                   | pending |
| T-D3 | Bucket settings equal permissions.md section 6                                                                     | pending |
| T-D4 | Team ID and roles equal permissions.md section 5, with no members                                                  | pending |
| T-D5 | Function definitions: exactly two, empty execute access, exact scopes, no cron, lease longer than timeout          | pending |
| T-D6 | Each service identity can use its listed tables and is refused on every other                                      | pending |

## 2. Mock-backed tests

| ID    | Check                                                                                            | Status  |
| ----- | ------------------------------------------------------------------------------------------------ | ------- |
| T-C1  | Memory store enforces required fields, types, bounds and unique indexes                          | pending |
| T-C2  | A failed commit leaves no partial change, at every position in the operation list                | pending |
| T-C3  | Migrations apply in ID order. A gap, duplicate ID or missing requirement is refused              | pending |
| T-C4  | Plan and dry run make zero write calls                                                           | pending |
| T-C5  | First apply creates all resources                                                                | pending |
| T-C6  | Second apply, in a separate process, makes zero writes including the ledger                      | pending |
| T-C7  | Interruption after each create, and after resources but before the ledger, recovers on rerun     | pending |
| T-C8  | Matching existing resources are adopted without changes                                          | pending |
| T-C9  | Each kind of drift is detected and blocks apply                                                  | pending |
| T-C10 | Unmanaged resources are reported and untouched                                                   | pending |
| T-C11 | A missing column or index is planned as a create                                                 | pending |
| T-C12 | Processing becomes available. Failed, stuck and timed-out states stop with a clear code          | pending |
| T-C13 | A changed snapshot or ledger checksum is refused. `generate` will not overwrite                  | pending |
| T-C14 | The admin port has no update or delete method, and no code path calls one                        | pending |
| T-G1  | Hosted read is refused when any one gate input is missing or wrong                               | pending |
| T-G2  | Hosted write is refused when any one gate input is missing or wrong, including a stale plan hash | pending |
| T-G3  | Hosted use is refused in CI and in tests                                                         | pending |
| T-G4  | Older `APPWRITE_*` variables alone never open the gate                                           | pending |
| T-G5  | Missing credentials are reported by name, never by value                                         | pending |
| T-G6  | A refused gate creates no SDK client and makes no network call                                   | pending |
| T-G7  | Appwrite errors map to the store codes, including doubt during commit                            | pending |
| T-G8  | The adapter stages operations in order and commits once, checked with a stub                     | pending |
| T-G9  | The shared contract suite passes for the memory store, and for the adapter on a stateful stub    | pending |

## 3. Synthetic integration tests

| ID    | Check                                                                                                    | Status  |
| ----- | -------------------------------------------------------------------------------------------------------- | ------- |
| T-E1  | Order and job are created together, or neither exists                                                    | pending |
| T-E2  | Same key and request returns the same order. No second job and no token                                  | pending |
| T-E3  | Same key with a different request returns `idempotency_mismatch`                                         | pending |
| T-E4  | Order number collision retries at most 3 times                                                           | pending |
| T-E5  | Unknown commit result recovers, whether or not the write was applied                                     | pending |
| T-E6  | Two workers that read the same job: exactly one claims it                                                | pending |
| T-E7  | Claiming honours queue, status, due time and candidate limit                                             | pending |
| T-E8  | An expired lease is taken over. The old worker's checkpoint and finish are both refused                  | pending |
| T-E9  | Resume skips finished stages                                                                             | pending |
| T-E10 | Every allowed state change works and every other one is refused                                          | pending |
| T-E11 | Backoff values, cap, jitter range and attempt limit                                                      | pending |
| T-E12 | Each failure class leads to its documented state                                                         | pending |
| T-E13 | Low remaining time saves and returns the job without an error count                                      | pending |
| T-E14 | Reservation succeeds up to the limit. The next one is refused and the operation is not called            | pending |
| T-E15 | Concurrent reservations never exceed the limit                                                           | pending |
| T-E16 | A crash after `pendingOperation` leads to a review hold and no repeat call                               | pending |
| T-E17 | Settling releases only the unused part, once                                                             | pending |
| T-E18 | Tokens: raw value never stored, wrong purpose, expired, revoked and over-used all refused                | pending |
| T-E19 | Seeding twice makes no second change. A different existing row is reported, not overwritten              | pending |
| T-E20 | Redaction removes seeded keys, tokens, phones, emails and birth data, including nested errors and causes | pending |
| T-F1  | Environment validation per Function. Live mode and unknown targets are refused                           | pending |
| T-F2  | The report engine completes a synthetic job and queues exactly one delivery job                          | pending |
| T-F3  | The delivery engine completes it and the order reaches `completed`                                       | pending |
| T-F4  | Running either engine again changes nothing                                                              | pending |
| T-F5  | Bad method, body, version, action and unknown field return 400                                           | pending |
| T-F6  | Non-synthetic jobs are never claimed                                                                     | pending |
| T-F7  | Responses and logs contain only the allowed fields                                                       | pending |

## 4. Packaging and regression

| ID    | Check                                                                                                          | Status  |
| ----- | -------------------------------------------------------------------------------------------------------------- | ------- |
| T-F8  | Both packages build twice with identical hashes and stay within the size limit                                 | pending |
| T-F9  | Neither package includes the web app, infrastructure, the other engine, Typst, fonts, `.node` files or secrets | pending |
| T-F10 | A package copied outside the repository starts under the network guard and answers a synthetic request         | pending |
| T-H1  | Clean install from the lockfile                                                                                | pending |
| T-H2  | Lint, formatting and both TypeScript projects                                                                  | pending |
| T-H3  | All unit and integration tests, including the unchanged Phase 01 cases                                         | pending |
| T-H4  | Development and production browser tests, web build and private marker scan                                    | pending |
| T-H5  | `.env.local` is byte-identical, compared without printing content or digest                                    | pending |
| T-H6  | Diff and index contain no secrets, personal data, generated output or files outside the plan                   | pending |
| T-H7  | The web bundle contains no database, infrastructure or Appwrite SDK code                                       | pending |
| T-H8  | No Phase 03 or later feature, and no payment code                                                              | pending |

Hosted CI has never run for this repository. Record it as unverified until a push is approved.

## 5. Hosted verification, separate approval required

| ID   | Check                                                                                               | Status  |
| ---- | --------------------------------------------------------------------------------------------------- | ------- |
| H-01 | Project active, region and Free plan confirmed. Existing resources inventoried                      | blocked |
| H-02 | Hosted plan shows only expected creates. Owner reviews its hash                                     | blocked |
| H-03 | First apply finishes and `verify` reports a match                                                   | blocked |
| H-04 | Second apply makes zero changes                                                                     | blocked |
| H-05 | A duplicate of each Phase 02 unique value is refused                                                | blocked |
| H-06 | Anonymous reads, lists, creates, file access and Function starts are refused                        | blocked |
| H-07 | A synthetic signed-in user outside the team is refused as well                                      | blocked |
| H-08 | Order and job commit together. A forced failure leaves neither                                      | blocked |
| H-09 | At least 20 rounds of two concurrent claims: always exactly one winner. Stale writes are refused    | blocked |
| H-10 | A bounded increment above the limit rolls back the whole transaction                                | blocked |
| H-11 | Both Functions build, deploy and process synthetic jobs. Record duration, memory, size and GB-hours | blocked |
| H-12 | Hourly interval accepted and seen to run. Delayed execution tested                                  | blocked |
| H-13 | Bucket settings accepted, including encryption. Log retention noted                                 | blocked |
| H-14 | Usage and cost page show no charge                                                                  | blocked |

H-07 needs a temporary synthetic Auth user, which the migration key cannot create. The owner creates and removes it in the Console, or approves another way.

## 6. Roadmap items and what proves them

| Phase 02 roadmap item                         | Local evidence              | Hosted evidence        |
| --------------------------------------------- | --------------------------- | ---------------------- |
| Inspect project, region, plan and limits      | None                        | H-01, H-13             |
| Specify 30 tables and migration order         | T-B1 to T-B9                | Not needed             |
| Repeatable migration and seed commands        | T-C1 to T-C14, T-E19        | H-02 to H-04           |
| Unique identifiers                            | T-B8, T-C1                  | H-05                   |
| Private bucket, permissions and admin Team    | T-D1 to T-D6                | H-06, H-07, H-13       |
| Package both Functions                        | T-F8 to T-F10               | H-11                   |
| Leases, retries, idempotency, atomic creation | T-E1 to T-E17               | H-08 to H-10           |
| Sites settings, environments, recovery        | Architecture sections 9, 10 | Not needed             |
| **Exit check**                                | Cannot be met locally       | H-03, H-04, H-06, H-11 |

## 7. Live criteria that stay open after Phase 02

- Typst size and memory on the hosted runtime (Phase 12).
- Behaviour under realistic load, full restore test and quota headroom (Phase 21).
- Continuous availability on the Free plan. See conflict C-2.
- Customer, guest and administrator authorisation with real sessions (Phases 04 to 06, 16).
