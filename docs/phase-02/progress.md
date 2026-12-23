# Phase 02 | Progress

Update after every stage. Keep entries short. Replace the current state instead of adding a diary.

## State

- **Current stage:** 02G, starting
- **Last updated:** 23 December 2026, by Gemini Helium in Antigravity
- **Branch and HEAD:** `phase-02-local`, committing 02F on top of `4354ab9`
- **Next action:** Implement stage 02G (Appwrite row store, admin adapter, error mapping, hosted gate, contract suite)

## Stages

| Stage | Status      | Commit  | Evidence                                                                                   |
| ----- | ----------- | ------- | ------------------------------------------------------------------------------------------ |
| 02A   | Done        | cdcbcb8 | Clean check passed (12 Vitest, build marker scan, 2 Playwright); 9 lockfile packages added |
| 02B   | Done        | e648e1e | 30 tables validated, 7 Phase 02; 16/16 focused tests, ESLint, Prettier, TS passed          |
| 02C   | Done        | 7223890 | 0001-0004 generated; 16/16 focused tests, CLI repeat zero-write & verify 122 matches       |
| 02D   | Done        | 33cce2e | 0005 generated; bucket/team/function settings & access matrix; 19/19 tests, TS/lint pass   |
| 02E   | Done        | 4354ab9 | 25/25 focused tests (T-E1 to T-E20), ESLint, Prettier, and both TS projects passed         |
| 02F   | Done        | pending | Both bundles ~60 KB, reproducible, isolated under loopback.mjs; 11/11 tests, TS/lint pass  |
| 02G   | In progress |         |                                                                                            |
| 02H   | Not started |         |                                                                                            |
| 02I   | Closed      |         | Needs review and owner approval                                                            |

## Changed files

- 02A (`cdcbcb8`): workspaces, `node-appwrite@33.1.0`, `rolldown@1.5.1`, boundary tests.
- 02B (`e648e1e`): `packages/core/src/{errors,canonical,ids,index}.ts`, 30 table definitions, schema validator.
- 02C (`7223890`): store port, memory stores, planner/apply/ledger/verify/generate/CLI, migrations `0001`-`0004`.
- 02D (`33cce2e`): bucket/team/function settings, migration `0005`, `access.ts`.
- 02E (`4354ab9`): reliability contracts, repositories, logging, redaction, synthetic fixtures, seeding.
- 02F: `functions/{report-engine,delivery-engine}/src/{environment,handler,index}.ts`, `scripts/package-functions.ts`, `package.json`, `tests/unit/function-environment.test.ts`, `tests/integration/{handlers,packages}.test.ts`.

## Verification evidence

- 02F: `functions:package` produced `report-engine` (59,949 bytes, `index.mjs` sha256 `de26246928a3b4f3820f2bf70734a39ca2e0afea5ab42c94d5e51934cf01551b`) and `delivery-engine` (60,391 bytes, `index.mjs` sha256 `b0dfc96548f40036cd1546a7cccf0ca17fd66f3ecb275207d9c030ce6bdea3b4`), external imports `["node:crypto", "node:module"]`. Focused tests (11/11), ESLint, Prettier, and both TS projects passed. Isolated child process execution under `tests/loopback.mjs` returned HTTP 200 with zero counts.
- Warning noted: Node emits `MODULE_TYPELESS_PACKAGE_JSON` when running `scripts/package-functions.ts` because root `package.json` intentionally omits `"type": "module"`.

## Deviations

- `columnRowBytes` uses `n * 4 + (n * 4 > 255 ? 2 : 1)` for varchar columns, giving 7,152 bytes for `jobs` vs 7,147 in the planning note (conservative by 5 bytes).

## Blockers

None for local work.

## Decisions for Claude

None.

## Owner decisions and approvals

| Item                                                                                 | Needed by  | Status |
| ------------------------------------------------------------------------------------ | ---------- | ------ |
| Hosted inspection, migration, seed and Function deployment, each approved separately | Before 02I | Open   |
| Availability on a Free plan that pauses without Console activity (conflict C-2)      | Phase 21   | Open   |
| Retention periods marked _proposed_ in database-schema.md                            | Phase 05   | Open   |
| Custody of the encryption key for sealed customer data (D-08)                        | Phase 05   | Open   |
