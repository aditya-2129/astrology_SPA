# Phase 02 | Review handoff

Gemini completes this after stage 02H. Claude starts the review here and opens only what it needs. Facts only. Link to files instead of pasting them. No secrets, personal data or long logs.

**Status:** template, not completed

## 1. Checkpoint

- Branch and final commit:
- Baseline commit: `6fb6a4e65e59f98b5c139cb1b2baff82e91748ac`
- `git status --short` is clean, or exceptions:
- `git diff --stat 6fb6a4e..HEAD`, excluding `package-lock.json`:

| Stage | Commit | Result |
| ----- | ------ | ------ |
| 02A   |        |        |
| 02B   |        |        |
| 02C   |        |        |
| 02D   |        |        |
| 02E   |        |        |
| 02F   |        |        |
| 02G   |        |        |
| 02H   |        |        |

## 2. Commands run

Exact command, exit code and test count from the final clean run. Include any earlier failure that explains a change.

| Command | Exit code | Summary |
| ------- | --------- | ------- |
|         |           |         |

## 3. Where to look

File and main function for each item.

| Contract                                 | Location | Tests |
| ---------------------------------------- | -------- | ----- |
| Schema validator                         |          |       |
| Migration planner, apply and ledger      |          |       |
| Hosted gate                              |          |       |
| Compare-and-set and job claim            |          |       |
| Order and job creation, uncertain result |          |       |
| Reservation and review hold              |          |       |
| Appwrite store and error mapping         |          |       |
| Service table access                     |          |       |
| Redaction and log fields                 |          |       |
| Function handlers                        |          |       |
| Packaging                                |          |       |

## 4. Required evidence

- Dependencies added, with version, reason and number of new lockfile packages:
- Any Phase 01 package version that changed:
- Tables per phase, widest row and widest index:
- First and second mock apply, number of writes in each:
- Plan hash of the final mock plan:
- Package sizes, hashes and external imports:
- `.env.local` comparison, identical or different:
- Secret and personal data scan, method and result:
- Phase 01 tests changed or removed, with reason:

## 5. Differences from the specification

| Specification | What was built | Reason | Effect |
| ------------- | -------------- | ------ | ------ |
|               |                |        |        |

## 6. Not verified

List every check in verification.md that is `fail` or `blocked`, and anything tested only against a stub.

## 7. Questions for Claude

Number them. Give evidence and a recommendation.

## 8. Declaration

State yes or no for each: no hosted access; no deployment or push; no real data or provider call; no deletion of earlier work; no Phase 03 or payment code; roadmap boxes left unticked.

## 9. Review result (Claude completes)

- Verdict:
- Independent checks run:
- Corrections required:
- Ready for 02I approval:
