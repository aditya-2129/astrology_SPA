# Phase 02 | Progress

Update after every stage. Keep entries short. Replace the current state instead of adding a diary.

## State

- **Current stage:** 02I in progress. H-01 through H-14 pass. Owner cleanup pending.
- **Last updated:** 23 December 2026, by Codex
- **Branch and HEAD:** `phase-02-local`; last hosted checkpoint `a9cc608`
- **Next action:** 02I step 7. Confirm the temporary migration key with the owner before revocation and local cleanup.

## Stages

| Stage | Status | Commit               | Evidence                                                                                   |
| ----- | ------ | -------------------- | ------------------------------------------------------------------------------------------ |
| 02A   | Done   | cdcbcb8              | Clean check passed (12 Vitest, build marker scan, 2 Playwright); 9 lockfile packages added |
| 02B   | Done   | e648e1e              | 30 tables validated, 7 Phase 02; 16/16 focused tests, ESLint, Prettier, TS passed          |
| 02C   | Done   | 7223890              | 0001-0004 generated; 16/16 focused tests, CLI repeat zero-write & verify 122 matches       |
| 02D   | Done   | 33cce2e              | 0005 generated; bucket/team/function settings & access matrix; 19/19 tests, TS/lint pass   |
| 02E   | Done   | 4354ab9              | 25/25 focused tests (T-E1 to T-E20), ESLint, Prettier, and both TS projects passed         |
| 02F   | Done   | 557c28e              | Initial scaffolds and packaging                                                            |
| 02G   | Done   | d2c84ba              | Appwrite adapter (`./appwrite`), error mapping, hosted gate, contract suite                |
| 02H   | Done   | ded7894              | Docs, verification checklist, review handoff                                               |
| R1    | Done   | a4bc675–b706cb9      | C1–C7 fixed; `review-01.test.ts` 14/14 untouched; `paginateAll` TS fix in `b706cb9`        |
| R2    | Done   | 05ae45c–ad7c2ac+HEAD | E1–E6 fixed; `review-02.test.ts` 7/7 untouched; 28/28 files (111/111 tests) passed         |
| 02I   | Active | a9cc608              | Steps 1–6 run. Step 7 pending                                                              |

## Verification evidence

- Final clean run: `npm.cmd ci --no-audit --no-fund` (exit 0, 410 packages), dev Playwright `test:e2e` (2/2), full `npm.cmd run check` (exit 0: ESLint, Prettier, Next typegen, both TS projects, 28 Vitest files / 111 tests including 14/14 `review-01.test.ts` and 7/7 `review-02.test.ts`, `infra:plan`, `functions:package` at ~1.09 MB each with bundled `node-appwrite@33.1.0`, guarded web build checking 18 static + 12 server/app files, prod Playwright 2/2).
- `check` command: full `npm.cmd run check` on Windows exit 0 (29 Vitest files / 122 tests, 11 of them in `hosted-check.test.ts`, prod Playwright 2/2). Stubs only; never run against Appwrite.
- H-01 (23 December 2026, read-only CLI with the owner's approval): `arthaveda-dev` active, region `sgp`, organisation plan `tier-0` (Free). No databases, buckets, Functions, sites, teams, messaging providers or topics, webhooks or users. API keys not listed (session lacks the scope).
- H-02 to H-04 (23 December 2026, owner approved hash `e018566390f7...`): first apply created 10 resources and wrote 5 ledger rows; second apply 0 and 0; `verify` 124 matches, no drift. Key read from `APPWRITE_API_KEY` in `.env.local` without being printed; its scopes and expiry are not verified.
- Step 5 (23 December 2026, owner approved): seed created 3 rows. `check` passed H-05, H-08, H-09 and H-10. H-06 data and file refusals passed; Function starts skipped (not deployed). The first run failed H-06 because Appwrite hides unreadable rows as `404 row_not_found`; the criterion was fixed and the command rerun. Both runs left synthetic rows.
- H-07 (23 December 2026, owner approved): temporary user `syn-h07-user` passed the data and file refusals, then was deleted; 0 users remain. Function starts skipped. H-06 and H-07 stay `blocked` until those run.
- Step 6 (23 December 2026, owner approved, deployed with the owner's CLI session): `report-engine` and `delivery-engine` on `node-24`, `s-0.5vcpu-512mb`, one variable `ARTHAVEDA_DATA_TARGET=appwrite`. Builds 6 s and 4 s, deployment about 491 KB each (source 220 KB). 3 synthetic orders reached `completed`; report run 17.3 s for 3 jobs, delivery runs 2.2 to 5.6 s, about 0.004 GB-hours in total at the 512 MB allocation (actual memory use is not reported). H-06 and H-07 function starts refused; second temporary user deleted, 0 remain. A delayed execution ran at its set minute. The subsequent hourly run is recorded in [verification.md](verification.md#5-hosted-verification-separate-approval-required).
- H-14 (23 December 2026): the owner checked the Console usage and billing page and saw no charge.
- Repeat mock apply (verified at round 1): first 10 creates + 5 ledger writes; second 0 creates + 0 ledger writes; verify 124 matches, zero drift.
- `.env.local` byte-for-byte comparison against temporary external copy: `identical` (copy deleted).

- H-12 and H-13 (23 December 2026) passed. Scheduled delivery completed at 14:59 UTC. All four 14:35 execution logs remained visible at 15:36 UTC. See [evidence and limits](verification.md).
- Offline rerun passed 54 unit and 73 integration tests, development Playwright and the aggregate check including production Playwright (2/2). Node reported module type and colour environment warnings.

## Deviations

- `columnRowBytes` uses `n * 4 + (n * 4 > 255 ? 2 : 1)` for varchar columns, giving 7,152 bytes for `jobs` vs 7,147 in the planning note (conservative by 5 bytes).
- `settleOperation` takes required `reservedAmount` per C4.
- Node emits `MODULE_TYPELESS_PACKAGE_JSON` when running `scripts/package-functions.ts` because root `package.json` omits `"type": "module"`.

## Blockers

- Step 7 requires owner approval and confirmation of migration key removal. Both deployed entry points use the Appwrite-supplied `x-appwrite-key` header. The local `APPWRITE_API_KEY` must be matched to the migration key before cleanup.

## Decisions for Claude

None.

## Owner decisions and approvals

| Item                                                                                 | Needed by  | Status |
| ------------------------------------------------------------------------------------ | ---------- | ------ |
| Hosted inspection, migration, seed and Function deployment, each approved separately | Before 02I | Done   |
| Availability on a Free plan that pauses without Console activity (conflict C-2)      | Phase 21   | Open   |
| Retention periods marked _proposed_ in database-schema.md                            | Phase 05   | Open   |
| Custody of the encryption key for sealed customer data (D-08)                        | Phase 05   | Open   |
