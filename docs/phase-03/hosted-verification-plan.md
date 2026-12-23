# Phase 03 hosted verification plan

**Not authorised. Nothing here has been run.** Each step needs explicit owner approval. Synthetic data only, Free plan only, no keys created or changed without approval.

## Before approval

- Phase 03 code is on the local branch `phase-03-local`. It is not pushed or deployed.
- After `0006`, the hosted `seed`, `check` and `enqueue` commands refuse to run until the three new tables exist, because they require a plan with no pending creates.
- The deployed Functions from Phase 02 do not read configuration and need no redeployment for these steps.

## Gaps to close first (local work, needs its own approval)

- There is no hosted configuration seed or publish command. `seed-config` accepts the mock target only.
- The hosted anonymous-access probe covers Phase 02 tables only. Extend it to `feature_flags`, `languages` and `service_providers`.
- Publication lists rows with `cursorAfter` and ordering on `settings`. Only the memory store has exercised this.

- Unknown until tried: whether cleared optional columns read back as `null`, absent or `""`, and whether a 16,000-character part (up to 48,000 UTF-8 bytes) is accepted.

## Approvals and checks

| ID    | Approval needed                                | Check                                                                                              |
| ----- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| H3-01 | Use a key for hosted read                      | `plan` shows exactly three tables to create and no drift.                                          |
| H3-02 | Apply `0006` with that plan hash               | Three tables and one ledger row are created. A second apply writes nothing.                        |
| H3-03 | Read probes                                    | Anonymous and signed-in non-admin reads of the new tables are refused.                             |
| H3-04 | Hosted synthetic writes (after the gaps above) | Seed twice with no second write. Publish activation 1.                                             |
| H3-05 | Hosted synthetic writes                        | Publish, change, roll back. Two concurrent publishes give one winner and one `stale`.              |
| H3-06 | Hosted synthetic writes                        | Confirm a multi-part release within Appwrite transaction and payload limits, and query paging.     |
| H3-07 | Hosted synthetic writes                        | Disable `ordering.enabled` and confirm the next order is refused and earlier orders are unchanged. |

Record row counts, plan hashes and outcomes in a sanitised evidence file. Confirm no charge appears. Rows created by these checks stay in place unless deletion is separately approved.

## Rollback

`0006` is additive. Existing tables and orders are untouched, so reverting the code leaves unused empty tables. Dropping them is a destructive action that needs separate approval.
