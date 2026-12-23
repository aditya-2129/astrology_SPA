# Phase 02 | Verification checklist

Status values: `pending`, `pass`, `fail`, `blocked`. Gemini fills sections 1 to 4. A local pass never satisfies a hosted check. Keep output short and free of secrets.

**Rules**

- Routine tests need no credentials and make no network calls. `tests/offline.ts` and `tests/loopback.mjs` stay active and are not weakened.
- Use a fixed clock and a seeded ID source. No sleeping in tests.
- Run everything sequentially with `npm.cmd`. Never run a Next.js build and type generation together.
- For negative tests, assert the error code and that nothing was written.

## 1. Static validation

| ID   | Check                                                                                                              | Status |
| ---- | ------------------------------------------------------------------------------------------------------------------ | ------ |
| T-A1 | Import boundaries hold, and a deliberately bad import sample is caught                                             | pass   |
| T-A2 | Only the approved dependencies were added. Phase 01 versions are unchanged                                         | pass   |
| T-A3 | No enum, namespace or parameter property syntax. Each package's entry point loads in plain Node 24                 | pass   |
| T-B1 | Exactly the 30 approved table IDs, seven with phase 2                                                              | pass   |
| T-B2 | All definitions pass the validator                                                                                 | pass   |
| T-B3 | Duplicate table, column and index IDs are each rejected                                                            | pass   |
| T-B4 | Unknown type, bad bounds, reserved word and long ID are each rejected                                              | pass   |
| T-B5 | Required with default, and an optional column in a unique index, are rejected                                      | pass   |
| T-B6 | Oversized row and oversized index are rejected, with a passing case exactly at each limit                          | pass   |
| T-B7 | Missing, circular and later-phase dependencies are rejected                                                        | pass   |
| T-B8 | Unique constraints exist for slug, SKU, order number, idempotency, job key, token hash and each version identifier | pass   |
| T-B9 | Canonical JSON and row IDs match fixed expected values and are at most 36 characters                               | pass   |
| T-D1 | Every table and the bucket have empty permissions, and row and file security are off                               | pass   |
| T-D2 | Adding any role to any resource fails validation                                                                   | pass   |
| T-D3 | Bucket settings equal permissions.md section 6                                                                     | pass   |
| T-D4 | Team ID and roles equal permissions.md section 5, with no members                                                  | pass   |
| T-D5 | Function definitions: exactly two, empty execute access, exact scopes, no cron, lease longer than timeout          | pass   |
| T-D6 | Each service identity can use its listed tables and is refused on every other                                      | pass   |

## 2. Mock-backed tests

| ID    | Check                                                                                            | Status           |
| ----- | ------------------------------------------------------------------------------------------------ | ---------------- |
| T-C1  | Memory store enforces required fields, types, bounds and unique indexes                          | pass             |
| T-C2  | A failed commit leaves no partial change, at every position in the operation list                | pass             |
| T-C3  | Migrations apply in ID order. A gap, duplicate ID or missing requirement is refused              | pass             |
| T-C4  | Plan and dry run make zero write calls                                                           | pass             |
| T-C5  | First apply creates all resources                                                                | pass             |
| T-C6  | Second apply, in a separate process, makes zero writes including the ledger                      | pass             |
| T-C7  | Interruption after each create, and after resources but before the ledger, recovers on rerun     | pass             |
| T-C8  | Matching existing resources are adopted without changes                                          | pass             |
| T-C9  | Each kind of drift is detected and blocks apply                                                  | pass             |
| T-C10 | Unmanaged resources are reported and untouched                                                   | pass             |
| T-C11 | A missing column or index is planned as a create                                                 | pass             |
| T-C12 | Processing becomes available. Failed, stuck and timed-out states stop with a clear code          | pass             |
| T-C13 | A changed snapshot or ledger checksum is refused. `generate` will not overwrite                  | pass             |
| T-C14 | The admin port has no update or delete method, and no code path calls one                        | pass             |
| T-G1  | Hosted read is refused when any one gate input is missing or wrong                               | pass (stub only) |
| T-G2  | Hosted write is refused when any one gate input is missing or wrong, including a stale plan hash | pass (stub only) |
| T-G3  | Hosted use is refused in CI and in tests                                                         | pass             |
| T-G4  | Older `APPWRITE_*` variables alone never open the gate                                           | pass             |
| T-G5  | Missing credentials are reported by name, never by value                                         | pass             |
| T-G6  | A refused gate creates no SDK client and makes no network call                                   | pass             |
| T-G7  | Appwrite errors map to the store codes, including doubt during commit                            | pass             |
| T-G8  | The adapter stages operations in order and commits once, checked with a stub                     | pass (stub only) |
| T-G9  | The shared contract suite passes for the memory store, and for the adapter on a stateful stub    | pass (stub only) |

## 3. Synthetic integration tests

| ID    | Check                                                                                                    | Status |
| ----- | -------------------------------------------------------------------------------------------------------- | ------ |
| T-E1  | Order and job are created together, or neither exists                                                    | pass   |
| T-E2  | Same key and request returns the same order. No second job and no token                                  | pass   |
| T-E3  | Same key with a different request returns `idempotency_mismatch`                                         | pass   |
| T-E4  | Order number collision retries at most 3 times                                                           | pass   |
| T-E5  | Unknown commit result recovers, whether or not the write was applied                                     | pass   |
| T-E6  | Two workers that read the same job: exactly one claims it                                                | pass   |
| T-E7  | Claiming honours queue, status, due time and candidate limit                                             | pass   |
| T-E8  | An expired lease is taken over. The old worker's checkpoint and finish are both refused                  | pass   |
| T-E9  | Resume skips finished stages                                                                             | pass   |
| T-E10 | Every allowed state change works and every other one is refused                                          | pass   |
| T-E11 | Backoff values, cap, jitter range and attempt limit                                                      | pass   |
| T-E12 | Each failure class leads to its documented state                                                         | pass   |
| T-E13 | Low remaining time saves and returns the job without an error count                                      | pass   |
| T-E14 | Reservation succeeds up to the limit. The next one is refused and the operation is not called            | pass   |
| T-E15 | Concurrent reservations never exceed the limit                                                           | pass   |
| T-E16 | A crash after `pendingOperation` leads to a review hold and no repeat call                               | pass   |
| T-E17 | Settling releases only the unused part, once                                                             | pass   |
| T-E18 | Tokens: raw value never stored, wrong purpose, expired, revoked and over-used all refused                | pass   |
| T-E19 | Seeding twice makes no second change. A different existing row is reported, not overwritten              | pass   |
| T-E20 | Redaction removes seeded keys, tokens, phones, emails and birth data, including nested errors and causes | pass   |
| T-F1  | Environment validation per Function. Live mode and unknown targets are refused                           | pass   |
| T-F2  | The report engine completes a synthetic job and queues exactly one delivery job                          | pass   |
| T-F3  | The delivery engine completes it and the order reaches `completed`                                       | pass   |
| T-F4  | Running either engine again changes nothing                                                              | pass   |
| T-F5  | Bad method, body, version, action and unknown field return 400                                           | pass   |
| T-F6  | Non-synthetic jobs are never claimed                                                                     | pass   |
| T-F7  | Responses and logs contain only the allowed fields                                                       | pass   |

## 4. Packaging and regression

| ID    | Check                                                                                                                    | Status               |
| ----- | ------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| T-F8  | Both packages build twice with identical hashes and stay within the size limit                                           | pass                 |
| T-F9  | Neither package includes the web app, infrastructure, the other engine, Typst, fonts, `.node` files or secrets           | pass                 |
| T-F10 | A package copied outside the repository starts under the network guard and answers a synthetic request                   | pass (loopback stub) |
| T-H1  | Clean install from the lockfile                                                                                          | pass                 |
| T-H2  | Lint, formatting and both TypeScript projects                                                                            | pass                 |
| T-H3  | All unit and integration tests, including unchanged Phase 01, `review-01.test.ts` (14/14), and `review-02.test.ts` (7/7) | pass                 |
| T-H4  | Development and production browser tests, web build and private marker scan                                              | pass                 |
| T-H5  | `.env.local` is byte-identical, compared without printing content or digest                                              | pass                 |
| T-H6  | Diff and index contain no secrets, personal data, generated output or files outside the plan                             | pass                 |
| T-H7  | The web bundle contains no database, infrastructure or Appwrite SDK code                                                 | pass                 |
| T-H8  | No Phase 03 or later feature, and no payment code                                                                        | pass                 |

Hosted CI has never run for this repository. Record it as unverified until a push is approved.

## 5. Hosted verification, separate approval required

| ID   | Check                                                                                               | Status  |
| ---- | --------------------------------------------------------------------------------------------------- | ------- |
| H-01 | Project active, region and Free plan confirmed. Existing resources inventoried                      | pass    |
| H-02 | Hosted plan shows only expected creates. Owner reviews its hash                                     | pass    |
| H-03 | First apply finishes and `verify` reports a match                                                   | pass    |
| H-04 | Second apply makes zero changes                                                                     | pass    |
| H-05 | A duplicate of each Phase 02 unique value is refused                                                | pass    |
| H-06 | Anonymous reads, lists, creates, file access and Function starts are refused                        | pass    |
| H-07 | A synthetic signed-in user outside the team is refused as well                                      | pass    |
| H-08 | Order and job commit together. A forced failure leaves neither                                      | pass    |
| H-09 | At least 20 rounds of two concurrent claims: always exactly one winner. Stale writes are refused    | pass    |
| H-10 | A bounded increment above the limit rolls back the whole transaction                                | pass    |
| H-11 | Both Functions build, deploy and process synthetic jobs. Record duration, memory, size and GB-hours | pass    |
| H-12 | Hourly interval accepted and seen to run. Delayed execution tested                                  | blocked |
| H-13 | Bucket settings accepted, including encryption. Log retention noted                                 | blocked |
| H-14 | Usage and cost page show no charge                                                                  | pass    |

H-05, H-06 and H-08 to H-10 run through one command, after H-03 and H-04, with the same gate and plan hash as `seed`. It ran against `arthaveda-dev` on 23 December 2026. All passed, including the Function start refusals after deployment.

```powershell
node infrastructure/appwrite/src/cli.ts check --target hosted --project <project-id> --plan-hash <hash from plan>
```

- It writes synthetic rows and never deletes. Fixed rows are reused. Each run adds 20 finished H-09 orders and jobs.
- A row left by a failed check keeps that check failing until the cause is understood.
- H-06 covers row read, list and create, and file list, read and create, without a key. Function starts show `skipped` until the Functions exist, so repeat the command after step 6. Appwrite answers a keyless row read with `404 row_not_found`; that counts as refused only for a row the key can see.
- Exit code 0 means no check failed, 1 means at least one did, 3 means the gate refused.

For H-11, `enqueue` (same gate and arguments as `seed`) creates 3 synthetic orders with jobs due now, and `status` (read gate) lists those jobs with their order status.

H-07 needs a temporary synthetic Auth user, which the migration key cannot create. The owner creates and removes it in the Console, or approves another way. With that user's session in `ARTHAVEDA_INFRA_TEST_SESSION`, the `check-user` command (same gate and arguments as `check`) runs H-07. It first confirms that the session works and the user is not an administrator, and stores nothing.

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
