# Phase 03 hosted verification plan

**H3-01 to H3-07 passed. Phase 03 is closed.** See [verification](verification.md). Further hosted work needs explicit owner approval. Synthetic data only, Free plan only, no keys created or changed without approval.

## Before approval

- Phase 03 code is merged into `main` and pushed. No Function was redeployed for Phase 03.
- After `0006`, the hosted `seed`, `check` and `enqueue` commands refuse to run until the three new tables exist, because they require a plan with no pending creates.
- The deployed Functions from Phase 02 do not read configuration and need no redeployment for these steps.

## Commands

Run `node infrastructure/appwrite/src/cli.ts <command> --target hosted --project <id>`. Writes also need `ARTHAVEDA_INFRA_ALLOW=apply` and `--plan-hash` from `plan`. The hosted checks H3-01 to H3-07 ran on `arthaveda-dev` ([results](verification.md)). The later ordering recovery correction has only run against simulated services.

| Command          | Writes | Purpose                                                                                                                       |
| ---------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `seed-config`    | Yes    | Seeds languages, flags, providers and settings. Existing rows are kept.                                                       |
| `preview-config` | No     | Lists the seeded revisions awaiting publication, with the checksum and activation to approve.                                 |
| `publish-config` | Yes    | `--checksum` and `--expected-activation` from the preview. Publishes only that. Refuses an unfinished seed.                   |
| `check-config`   | Yes    | H3-05 to H3-07.                                                                                                               |
| `check`          | Yes    | The Phase 02 checks, now also probing the three new tables (H3-03).                                                           |
| `restore-config` | Yes    | `--to-activation N`. Returns to that release. Turns ordering on only if the release was restored and the check turned it off. |

## Approvals and checks

Order: H3-01, H3-02, the existing `seed` if the synthetic product is missing, H3-03, H3-04, then H3-05 to H3-07.

| ID    | Approval needed                                 | Check                                                                                                    |
| ----- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| H3-01 | Use a key for hosted read                       | `plan` shows exactly three tables to create and no drift.                                                |
| H3-02 | Apply `0006` with that plan hash                | Three tables and one ledger row are created. A second apply writes nothing.                              |
| H3-03 | Hosted synthetic writes and a test user session | `check` and `check-user`: anonymous and signed-in non-admin access to the new tables is refused.         |
| H3-04 | Hosted synthetic writes                         | `seed-config` twice with no second write, `preview-config`, then `publish-config` for activation 1.      |
| H3-05 | Hosted synthetic writes                         | `check-config`: change and rollback; of two concurrent publishes one wins and one is `stale`.            |
| H3-06 | Hosted synthetic writes                         | `check-config`: a multi-part release with multi-byte text is read back, and cursor paging agrees.        |
| H3-07 | Hosted synthetic writes                         | `check-config`: disabling `ordering.enabled` refuses the next order and leaves earlier orders unchanged. |

Record row counts, plan hashes and outcomes in a sanitised evidence file. Confirm no charge appears. Rows created by these checks stay in place unless deletion is separately approved.

## Know before running

- `check` leaves permanent probe rows that every later release captures: flag `ai.writing` for language `zz`, disabled language `zz`, and disabled provider `synthetic-check`. Treat these keys as reserved.
- `check` also adds synthetic orders and jobs dated 2099, as in Phase 02.
- `check-config` appends activations and revisions, so a later `seed-config` reports three settings as `preserved`.
- If `check-config` reports `restore_failed`, or is interrupted, run `restore-config` with the activation that was active before it (1 after a first publish). Until then ordering may stay disabled or the active release may be a synthetic one. `restore-config` turns ordering on only if the release was restored and `hosted-check` wrote the flag last. If the release was not restored it writes nothing to the flag (`left_off_release_not_restored`), and H3-07 is not run (`not_run:release_not_restored`). Read `release` and `ordering` in its result. If the release failed, restore it first and run the command again. If ordering was left off with the release restored, or changed during recovery, an administrator decides whether to turn it on. See [verification](verification.md#ordering-recovery-24-december-2026).
- H3-05 runs one round. A pass does not prove the two publishes collided inside a transaction.
- H3-06 does not cross the 100-row page boundary used to list controls and products.
- Unknown until tried: how cleared optional columns are read back, and whether a part of up to 48,000 UTF-8 bytes is accepted.

## Rollback

`0006` is additive. Existing tables and orders are untouched, so reverting the code leaves unused empty tables. Dropping them is a destructive action that needs separate approval.
