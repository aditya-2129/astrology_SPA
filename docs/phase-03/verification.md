# Phase 03 local verification

23 December 2026. Windows, Node 24.15.0, npm 11.12.1. In-memory store, synthetic data, mock providers. Nothing hosted.

## Checks, run one at a time per [testing](../testing.md)

| Command                                                   | Result                                                                                                                                                                                         |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm.cmd test -- tests/unit`                              | 15 files, 77 tests passed                                                                                                                                                                      |
| `npm.cmd test -- tests/integration`                       | 21 files, 116 tests passed                                                                                                                                                                     |
| `npm.cmd run test:e2e` with `E2E_DEV=1`                   | 2 passed                                                                                                                                                                                       |
| `npm.cmd run check`                                       | Exit 0. Lint, both TypeScript projects, 36 files and 193 tests, mock plan (13 creates), packaging (about 1.11 MB per Function), guarded build (18 static and 12 server files), 2 browser tests |
| Mock `apply` twice, `seed`, `seed-config` twice, `verify` | Repeat apply wrote nothing. Repeat seed created nothing. 159 matches, no drift                                                                                                                 |
| `npm.cmd run config:demo`                                 | Publish, change and rollback in one process. Three orders kept retry limits 5, 2, 5. Unsafe spend setting rejected                                                                             |

## Owner review corrections

Run on 23 December 2026 in the `phase-03-review` worktree, one command at a time. These results supersede the counts above. Codex verified a clean install with `npm.cmd ci --no-audit --no-fund --prefer-offline` (410 packages, exit 0, lockfile unchanged). npm warned that ESLint 9.39.5 is deprecated. Codex then reran the checks below, including both browser modes.

- `npm.cmd test -- tests/unit`: 16 files, 109 tests passed.
- `npm.cmd test -- tests/integration`: 23 files, 127 tests passed.
- `npm.cmd run check`: exit 0, including lint, type checks, all tests, mock plan, packaging, guarded build and 2 production browser tests.
- `npm.cmd run config:demo`: three orders kept retry limits 5, 2, 5. Unsafe spend setting rejected.
- `npm.cmd run test:e2e` with `E2E_DEV=1`: 2 passed on the Codex rerun (mobile and desktop).
- Aggregate Vitest ran 236 tests in 39 files. Mock apply twice, seed, configuration seed twice and verification all exited 0. The second configuration seed created no rows.

Corrections and their tests:

- Immutable cached releases and cached historical reads: `tests/integration/configuration-integrity.test.ts`.
- Strict frozen defaults and duplicate identities, enforced on load: `tests/unit/config-release.test.ts` and the integrity test.
- Rule operands per operator: `tests/unit/config-release.test.ts`.
- Symmetric seed comparison: `tests/integration/configuration-seed-compare.test.ts`.
- Order snapshot contents, integrity and legacy compatibility: `tests/integration/configuration-integrity.test.ts`.

## Where each requirement is tested

| Requirement                                                                 | Test file                                       |
| --------------------------------------------------------------------------- | ----------------------------------------------- |
| Registry, unsafe input, precedence, mandatory limits, projection            | `tests/unit/config-registry.test.ts`            |
| Workflows, concurrency, faults, rollback, retire, size, paging, permissions | `tests/integration/configuration.test.ts`       |
| Late writes, concurrent edits and retirement, language cycles               | `tests/integration/configuration-races.test.ts` |
| Order pinning, retries, cache refresh, emergency disables, fail closed      | `tests/integration/configured-orders.test.ts`   |
| Seed validation, repeat and customisations                                  | `tests/integration/configuration-seed.test.ts`  |
| Upgrade from `0005`, repeat apply, drift, permissions                       | `tests/integration/migration-0006.test.ts`      |

## Independent review

One read-only Claude Sonnet review of publication and order retry code found no serious defect and three low-severity edge cases: a late-applied draft write could duplicate a draft, two language writes could form a fallback cycle, and rollback did not check retired products. All three were fixed with tests in `c9a3648`. The reviewer did not re-review the fixes.

## Independent review of 58b1328

Antigravity (Gemini Helium High) reviewed the corrected source and regression tests in read-only mode. It passed all five code corrections. It accepted the clean installation evidence from Codex without independently running npm. The install used an empty worktree dependency directory and allowed npm to reuse its package cache.

Additional observations outside the six findings include stricter checks on source and product metadata, duplicate and visibility checks before seed writes, and comparing individual source pins during historical reads. The reader already checks the order snapshot, release and product version checksums. Phase 02 synthetic fixtures retain their original constant label for replay compatibility. No hosted behaviour was tested.

## Warnings

- `MODULE_TYPELESS_PACKAGE_JSON` when Node runs scripts, and `NO_COLOR`/`FORCE_COLOR` from Playwright.
- In the original run before corrections, the work ran in a git worktree. `npm ci --offline` failed on an uncached `zod-validation-error` tarball, so installed dependencies were copied from the main checkout. The review run above resolved this limitation. `package-lock.json` is unchanged.
- The worktree has no `.env.local`. The file in the main checkout was not opened, copied or edited.

## Limits of this evidence

- The Appwrite adapter has not exercised these queries or transactions.
- No web route, Function or admin screen uses the configuration engine.
- Review is a state plus a checksum approval. Separate reviewer roles need Phase 04 authentication.
- Backoff, delivery, chapter, renderer and rule settings are validated and frozen but nothing consumes them yet. Only job `maxAttempts` affects an order's job.
- Form, calculation, report and template definitions are frozen by ID. Their tables belong to later phases.

## Final corrections, `039d9da`

Run on 23 December 2026 by Claude Code in the `phase-03-review` worktree, one command at a time. These results supersede all counts above.

### Corrections

| Finding                                                                          | Correction                                                     | Tests                                                                                |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Source and product metadata not strictly validated                               | `packages/core/src/config/release.ts`, `configuration-live.ts` | `tests/unit/config-metadata.test.ts`, `tests/integration/configuration-pins.test.ts` |
| Seed duplicates, visibility and existing relationships not checked before writes | `infrastructure/appwrite/src/seed-config.ts`                   | `tests/integration/configuration-seed.test.ts`                                       |
| Pinned sources not verified individually                                         | `configuration-reader.ts`, `configured-orders.ts`              | `tests/integration/configuration-pins.test.ts`                                       |

Existing unit fixtures gained real-shaped checksums and IDs, and two integration helpers now keep the activation row checksum consistent. No assertion was removed.

### Results

| Check                                                     | Result                                                                                                                                  |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `npm.cmd ci --no-audit --no-fund --prefer-offline`        | 410 packages, exit 0, lockfile hash unchanged                                                                                           |
| `npm.cmd test -- tests/unit`                              | 17 files, 160 tests passed (was 109)                                                                                                    |
| `npm.cmd test -- tests/integration`                       | 24 files, 206 tests passed (was 127)                                                                                                    |
| `npm.cmd run test:e2e` with `E2E_DEV=1`                   | 2 passed                                                                                                                                |
| `npm.cmd run check`                                       | Exit 0: lint, format, both TypeScript projects, 366 tests, mock plan, packaging, guarded build, 2 production browser tests              |
| Mock `apply` twice, `seed`, `seed-config` twice, `verify` | Repeat apply wrote nothing, repeat configuration seed created nothing, 159 matches, no drift. Fresh state file in a temporary directory |
| `npm.cmd run config:demo`                                 | Orders kept retry limits 5, 2, 5. Unsafe spend setting rejected                                                                         |

Warnings: ESLint 9.39.5 deprecation and `MODULE_TYPELESS_PACKAGE_JSON`.

### Independent review

Antigravity CLI 1.6.3, `gemini-helium-high`, plan mode, from an empty directory, with selected source and tests as sanitised input. No tool calls.

First pass, on the three corrections: A1, A2, A3, B2, B6 partial; B1, B3, B4, B5, C passed; hosted readiness not yet. Its input was truncated, so it did not see the unit tests. Confirmed and fixed: coercion of catalogue columns, unverified activation and release records, ignored rollback checksum, unshaped control records, seed checks skipped for existing rows and retired products, and `null` versus absent in write recovery.

Second pass, on those fixes and the unit tests: B2, B3 and four fixes passed; column coercion and activation checks partial. It found no critical or high defect. Its four remaining gaps were then fixed with tests. **Those last fixes were not independently re-reviewed.**

Not adopted:

- Treating `""` in an optional column as invalid: kept as unset until hosted read-back is known.
- Requiring `parts = 0` on rollback activations: they record the target release's part count.
- Byte-based release splitting: 16,000 UTF-16 units are at most 48,000 bytes. Confirm in H3-06.

B6 rests on the author's install output; the reviewer did not run npm.

### Known limitations (optional improvements or later phases)

- Every retained published product version is validated, so tightening a price, currency or language limit can block publication until old versions are retired.
- Changing the registry keys needs a release schema version and a path that still loads earlier releases, before live orders exist.
- The seed's `language.policy` is checked against the seed, not against a language an operator has since disabled. Publication still refuses it.
- Flag, language and provider columns are still converted on read, relying on the store's column types.

## Hosted tooling, local only

Added the hosted `seed-config`, `preview-config`, `publish-config`, `check-config` and `restore-config` commands, and access probes for the three new tables. Nothing was run against a hosted project.

- `npm.cmd run check`: exit 0, 378 tests in 42 files, build and 2 production browser tests. `E2E_DEV=1` browser tests: 2 passed.
- On the mock target: apply, seed, seed-config, preview, publish, repeat publish, `check-config` twice and verify all exited 0.
- Tests: `tests/integration/hosted-config.test.ts`.

One Antigravity review (`gemini-helium-high`, plan mode, sanitised input). Verdicts: write gate, publish, real-Appwrite risk and probe rows partial; recovery failed. Fixed afterwards: recovery blocked by a damaged new release, ordering left disabled after an unconfirmed write, no operator recovery command, publication of an unfinished seed, raw error text on hosted runs, and an untested publish after probing. Recorded in the [hosted plan](hosted-verification-plan.md) rather than changed: single-round concurrency, the paging boundary, reserved probe keys and byte limits. **The fixes were not independently re-reviewed.**

## Hosted checks

H3-01, 23 December 2026, owner approved. Read-only `plan` against `arthaveda-dev` with `ARTHAVEDA_INFRA_ALLOW=read`. The key was read from `.env.local` and passed to the CLI process without being printed or copied.

- Plan hash `e5a9c2bec6a549c77ff51dd8b5d0dc30a2f4b05c8b300ae6f170e6e0101de8a1`
- 3 to create (`feature_flags`, `languages`, `service_providers`), 124 matched, 0 unmanaged, no drift
- 2 pending Function entries, which need separate deployment approval
- Nothing was written. Charges and quotas were not checked.

H3-02 to H3-07, 23–24 December 2026, under the owner's approval of the remaining plan steps. Project `arthaveda-dev`, synthetic data, key passed to each CLI process without being printed.

| ID    | Result                                                                                                                                                                                                     |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H3-02 | Pass. Apply with hash `e5a9c2be…` created 3 tables and 1 ledger row. New plan hash `6a7f30d9dacf723dc8dc3a79a401cc3ff61927434a46604a48ee5d75465968e7`: 159 matched, no drift. Repeat apply wrote nothing   |
| H3-03 | Pass. `check` passed H-05, H-06, H-06 function start, H-08, H-09 and H-10. On 24 December `check-user`, run by the owner with a temporary synthetic user, passed H-07 and H-07 function start              |
| H3-04 | Pass. `seed-config` created 9 languages, 4 flags, 6 providers and 12 settings, then nothing on repeat. Activation 1 published, checksum `d7d26c94faa09b3c0245a410605a87df2c04bdbd52b13a806f768a8bd0ca712c` |
| H3-05 | Pass                                                                                                                                                                                                       |
| H3-06 | Pass. A multi-part release with multi-byte text was accepted and read back                                                                                                                                 |
| H3-07 | Pass                                                                                                                                                                                                       |

Afterwards `restore-config --to-activation 1` reported nothing to roll back or re-enable, so activation 1's release is active and ordering is enabled. The limits in the [plan](hosted-verification-plan.md) still apply. Row counts, charges and quotas were not checked. The synthetic rows remain.

## Re-review of the recovery fixes

24 December 2026, Antigravity (`gemini-helium-high`, plan mode, sanitised input). Raw errors, unfinished seed, damaged-release rollback and publish after probing: pass. Ordering restore and the recovery command: partial.

Fixed afterwards (the first part was later reversed, see [Ordering recovery](#ordering-recovery-24-december-2026)): `restore-config` re-enabled ordering even if the release could not be restored, and decides rollback by release number rather than checksum. `npm.cmd run check` passed with 379 tests. Run locally only, and not re-reviewed.

Accepted as limits: no retry if the ordering flag changes during restore; a disable still in flight after a timeout can land later, so run `restore-config` again; if `check-config` is killed, read the baseline activation from history.

## Charges

24 December 2026, Appwrite Console billing page, read only: Free plan, no payment method on file, no invoices. Organization usage for the cycle 30 November to 30 December was far below the listed limits (database reads 1.9K of 500K, writes 1.3K of 250K, storage 16.2 MB of 2 GB, executions 9 of 750K). The page says estimates may lag by up to 4 hours.

## Closure status

**Phase 03 closed on 24 December 2026.** All hosted checks H3-01 to H3-07 passed. The limits recorded above and in the [plan](hosted-verification-plan.md) remain. Removing the temporary test user and restoring the project's sign-in setting were the owner's Console tasks. Both are done: a read-only check of `arthaveda-dev` on 24 December 2026 found no users and email/password sign-in off.

## Ordering recovery, 24 December 2026

Tested with made-up data and simulated services only (the in-memory store, the stubbed hosted client and the mock target). **Not run against Appwrite.** This replaces the statement under "Re-review of the recovery fixes" that `restore-config` re-enables ordering even if the release cannot be restored.

**Rule: an unsuccessful release restoration never turns ordering on, whoever turned it off.**

- Release restored (`rolled_back` or `unchanged`): `restore-config` turns `ordering.enabled` on only if the flag is off and `updatedBy` is `hosted-check`.
- Release `failed`: the flag is read for the report and never written. `updatedBy` is kept, so a later successful recovery can still turn ordering on.
- `check-config`: if H3-05 or H3-06 cannot restore its release, H3-07 is not run and does not touch the flag. It is reported as failed with `not_run:release_not_restored`. An H3-05 or H3-06 failure after which the release was restored does not stop H3-07.
- `unchanged` is reported only when the active release can be read. A damaged release already failed, because the rollback preview loads and validates it first. One gap was found and closed: an active activation record naming the right release with the wrong release checksum was reported as `unchanged`, although the configuration reader refuses it. It is now `failed`.

The result reports `release` (`rolled_back`, `unchanged` or `failed`, with `releaseError` as a code only) and `ordering`:

| `ordering`                             | Meaning                                                                  | `ok`                       |
| -------------------------------------- | ------------------------------------------------------------------------ | -------------------------- |
| `turned_on`                            | Release restored. The check had turned ordering off. It is on again      | true                       |
| `already_on`                           | On. Nothing written                                                      | true unless release failed |
| `left_off_changed_by_other`            | Release restored. Off, and `updatedBy` is someone else or empty. Kept    | true                       |
| `left_off_release_not_restored`        | Release failed. Off, whoever wrote it last. Deliberately left off        | false                      |
| `left_off_no_flag_row`                 | No flag row. None created                                                | true unless release failed |
| `not_restored_changed_during_recovery` | The flag changed between read and write. The change kept                 | false                      |
| `not_restored_error`                   | Read or write failed, or its outcome is unknown. No claim about the flag | false                      |

A failed release always makes `ok` false, and `ok: false` exits non-zero. H3-07 passes its cleanup only when the check's own restore turned ordering on (or the disable was never confirmed and ordering is on).

H3-05 had also failed at random: 11 digits in a row in its random tag made the notice text look like a phone number. The notice now puts a full stop between the two halves of the tag, and a test runs all three checks with an all-digit tag.

Evidence, `tests/integration/hosted-config.test.ts` (53 tests):

- Run against the previous rule before the fix: 20 tests failed and 33 passed.
- The activation record case was then made stricter (its row checksum kept consistent) and failed on both targets before the `unchanged` correction.
- `npm.cmd run check` exit 0 on the first run: 419 tests in 42 files, mock plan, packaging, guarded build and 2 production browser tests.
- A separate tester then checked this correction on both simulated targets and passed it: `npm.cmd run check` exit 0 with the same counts, and 223 checks in their own script. They did not repeat the run against the previous rule. Failures inside `check-config` were simulated on the stubbed hosted client only, because the mock target cannot inject them.

Limit: the rule trusts `updatedBy`. A person writing the flag under the name `hosted-check` would be treated as the check.

Known problem, separate from this correction, cause not found: on the Windows development computer, `npm.cmd run test:e2e` crashed in 2 of 16 earlier runs with exit code `-1073740791` before any browser test reported a result. It did not occur in the run above. The site and browser tests import none of the files changed here. A crash can leave `next start` running on port 3187, and later runs then stop with "already used" until that process is stopped.
