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
