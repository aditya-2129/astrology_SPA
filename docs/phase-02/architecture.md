# Phase 02 | Appwrite infrastructure architecture

**Status:** planned on 23 December 2026, then implemented and verified on `arthaveda-dev` the same day. The text below is the plan; [verification.md](verification.md) records what was observed. [ROADMAP.md](../../ROADMAP.md) stays the acceptance checklist.

| Document                                         | Owns                                             |
| ------------------------------------------------ | ------------------------------------------------ |
| This file                                        | Platform facts, decisions, reliability contracts |
| [database-schema.md](database-schema.md)         | 30 tables, indexes, retention, provisioning      |
| [permissions.md](permissions.md)                 | Access matrix, key scopes, private bucket        |
| [implementation-plan.md](implementation-plan.md) | Stages, file ownership, acceptance criteria      |
| [gemini-instructions.md](gemini-instructions.md) | Assignment for the implementation agent          |
| [verification.md](verification.md)               | Test catalogue and hosted checks                 |
| [progress.md](progress.md)                       | Current state                                    |
| [review-handoff.md](review-handoff.md)           | Evidence template for the review session         |

## 1. Baseline verified in the repository

- HEAD and tag `phase-01-local` are `6fb6a4e`. HEAD is one commit ahead of the local `origin/main` ref.
- HANDOFF.md is modified. CLAUDE.md and GEMINI.md are untracked. These predate this session and are preserved.
- The only workspace is `apps/web`. Validation accepts synthetic mode only. Tests block `fetch` and TCP. There is no Appwrite code or dependency.
- Phase 01 commands were not rerun in this session. Their results are the ones recorded in the roadmap.

## 2. Platform facts

Evidence labels:

- **DOC**: Appwrite documentation or pricing data, read on 23 December 2026 in the official repository at commit `ab06df3`.
- **SRC**: behaviour read in the open source server at the same commit or in `utopia-php/database` 10.6.0. Appwrite Cloud may be configured differently, so confirm on the hosted project.
- **SDK**: type definitions of `node-appwrite` 33.1.0.
- **OPEN**: not established. See section 8.

### 2.1 Free plan limits

| Area                  | Current value                                                                                       | Label |
| --------------------- | --------------------------------------------------------------------------------------------------- | ----- |
| Projects              | 2 per Free organisation, quotas shared between them                                                 | DOC   |
| Database, bucket      | 1 database and 1 bucket per project                                                                 | DOC   |
| Functions             | 2 per project                                                                                       | DOC   |
| Function schedule     | Interval of 60 minutes or longer. Cron needs a paid plan since 19 October 2026                      | DOC   |
| Compute               | Runtime 0.5 CPU and 512 MB. Builds 2 CPU and 2 GB, 15 minutes maximum                               | DOC   |
| GB-hours              | 100 per month, shared by builds, executions and Sites traffic                                       | DOC   |
| Executions            | 750,000 per month                                                                                   | DOC   |
| Database operations   | 500,000 reads and 250,000 writes per month, counted per row. An empty result counts as one read     | DOC   |
| Transaction size      | 100 staged operations                                                                               | DOC   |
| Bulk request          | 100 rows                                                                                            | DOC   |
| Storage               | 2 GB total, 50 MB per file. Function and Site deployments count towards it                          | DOC   |
| Bandwidth             | 5 GB per month. API access is denied after that                                                     | DOC   |
| Auth                  | 75,000 monthly active users, 100 teams per project                                                  | DOC   |
| Backups               | None                                                                                                | DOC   |
| Column encryption     | Not available, needs Pro                                                                            | DOC   |
| Logs                  | Pricing page says 1 hour and 100 execution logs. Functions docs say 24 hours                        | DOC   |
| Console collaborators | 1 organisation member                                                                               | DOC   |
| Analytics, monitors   | 50,000 events per month, 1 property. 3 usage monitors checked every 15 minutes. No synthetic checks | DOC   |
| Project environments  | Need Pro                                                                                            | DOC   |

### 2.2 Inactivity

- A Free project with no **development activity in the Console** for 7 consecutive days is paused. It is then unreachable and scheduled functions stop. It resumes only from the Console (DOC, changelog 20 February 2026).
- Appwrite staff have said in a support thread that API and SDK traffic does not count as activity.
- A project that stays paused for 90 days is deleted with all resources (DOC, changelog 29 June 2026).
- Appwrite says projects that need continuous availability should be on a paid plan.

### 2.3 Database behaviour

| Topic              | Finding                                                                                                                                   | Label    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Table count        | No published limit found. Not proof that 30 tables are accepted                                                                           | OPEN     |
| Columns, indexes   | 1,017 columns and 64 indexes per table including internal ones                                                                            | SRC      |
| Row width          | 65,535 bytes. varchar costs 4 bytes a character, enum 1,021 bytes, text types 20 bytes                                                    | SRC      |
| Index width        | 767 or 768 characters in total. An enum counts as 255, integers and datetimes 1, bigint 2                                                 | SRC      |
| Create table       | One call can include up to 100 columns and 100 indexes                                                                                    | SRC, SDK |
| Column types       | varchar, text, mediumtext, longtext, integer, bigint, float, boolean, datetime, enum, ip, email, url and geometry. `string` is deprecated | DOC      |
| Defaults           | Only on optional columns                                                                                                                  | DOC      |
| Unique index       | Native. NULL handling is not documented, so no unique index here uses an optional column                                                  | DOC      |
| Pagination         | Default page is 25. Cursor pagination supported                                                                                           | DOC      |
| Relationships      | Supported, but tables that use them cannot use bulk operations                                                                            | DOC      |
| Transactions       | Staged, then replayed in one real database transaction. No schema changes inside                                                          | DOC      |
| Transaction expiry | Default 5 minutes, allowed 1 to 60                                                                                                        | SRC      |
| Bounded increment  | Reads the row under a lock and rejects a result above `max`                                                                               | SRC      |
| Readiness          | Columns and indexes report available, processing, deleting, stuck or failed                                                               | SDK      |

Two transaction details shape the design (SRC):

1. **Conflict detection starts when an operation is staged, not when the caller read the row.** A change made between our read and our staging is not a conflict. Reading a job, staging an update and committing can therefore let two workers claim the same job.
2. **A duplicate and a conflict return the same error,** `transaction_conflict`. A commit whose result is unknown can leave the transaction in `committing`. Callers must read the row back to learn what happened.

### 2.4 Functions, Sites and Storage

- Node 24 is supported for Functions and Sites and matches this repository. Its Appwrite end-of-life date is April 2028 (DOC).
- Function timeout defaults to 15 seconds and allows up to 900. Synchronous executions stop at 30 seconds through the API and 60 through a domain. Asynchronous executions run to the function timeout (DOC).
- Sites requests stop at 30 seconds on Cloud (DOC). Long work must stay in Functions, as already decided.
- Delayed one-off executions accept `scheduledAt` with minute precision (SRC, SDK). The docs state no plan restriction. Free availability is OPEN.
- Functions and server-rendered Sites receive a short-lived API key in the `x-appwrite-key` header, limited to configured scopes (DOC). Scopes cover a whole service, never one table.
- Variable changes need a redeploy. Secret variables cannot be read back (DOC).
- The Cloud deployment size limit is OPEN. The self-hosted default is 30 MB (SRC).
- Inactive deployments are kept for 30 days by default and up to 90 on Free (DOC).
- Files and rows have no user permissions by default. API keys bypass permissions (DOC).
- File tokens create shareable URLs that work without permissions (DOC). This project does not use them.

## 3. Conflicts with earlier planning

No approved decision was changed. Each row gives the least disruptive option.

| ID  | Assumption                                       | Current fact                                    | Impact                                                                              | Handling                                                                                                                           |
| --- | ------------------------------------------------ | ----------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| C-1 | Delivery engine can sweep on a frequent schedule | Free interval is 60 minutes or longer           | A lost wake-up or crashed worker could wait up to an hour, plus its remaining lease | Start work with asynchronous executions, use delayed executions for retries, keep the hourly sweep as a safety net. See 6.7        |
| C-2 | The website can run on the Free plan             | Free projects pause without Console activity    | A live shop could go offline even with customers using it                           | No effect on local work. **Owner decision before Phase 21:** accept the risk with a weekly Console routine, or approve a paid plan |
| C-3 | Backups would be rechecked                       | Free has none                                   | Data loss is unrecoverable without our own export                                   | Encrypted export before hosted changes that touch data. Full restore test stays in Phase 21                                        |
| C-4 | Private data could rely on platform protection   | No column encryption on Free                    | A leaked key or export would expose readable customer data                          | Application-level sealed columns from Phase 05 (D-08)                                                                              |
| C-5 | Separate live and mock environments              | Environments need Pro. Free allows two projects | Development and production would share one quota                                    | Second Free project later. No action in Phase 02                                                                                   |

## 4. Decisions

| ID   | Decision                                                                                                                                                      | Reason                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| D-01 | Create only `packages/core`, `packages/database`, `infrastructure/appwrite` and the two function workspaces. `packages/shared` stays reserved                 | Folder guide says create a path only when it has a consumer                                                  |
| D-02 | Run TypeScript directly with Node 24 type stripping. Erasable syntax only, `.ts` import extensions                                                            | No build tool or runner for scripts                                                                          |
| D-03 | Add exactly one runtime dependency, `node-appwrite` 33.1.0, to `packages/database`. Declare `rolldown` 1.5.1 at the root as the function bundler              | rolldown is already in the lockfile through Vite                                                             |
| D-04 | Schema definitions are typed data for all 30 tables. Migrations are committed JSON snapshots for tables that are due                                          | Reviewable, immutable, comparable                                                                            |
| D-05 | The migration ledger lives in `settings` under scope `system`                                                                                                 | Keeps the approved 30 tables                                                                                 |
| D-06 | References are ID columns. No Appwrite relationship columns                                                                                                   | Bulk operations stay available and cascades cannot delete history                                            |
| D-07 | All tables have empty permissions and row security off. Teams identify administrators but receive no table access                                             | Direct admin access would bypass MFA checks and audit                                                        |
| D-08 | From Phase 05, sealed columns use AES-256-GCM from `node:crypto` with a versioned environment key. Lookups use HMAC-SHA-256 with a separate key               | C-4. Phase 02 reserves the column names only. Losing the key loses the data, so Phase 05 must define custody |
| D-09 | Concurrency control uses `rev` and a bounded increment inside a transaction                                                                                   | Closes the gap in 2.3 without depending on server clocks                                                     |
| D-10 | Mutating retries use deterministic row IDs and read back after any uncertain result                                                                           | Duplicate, conflict and unknown commit are not distinguishable                                               |
| D-11 | Functions ship as a self-contained bundle with no install step. Native modules, such as Typst in Phase 12, will be added explicitly to the report engine only | Makes the dependency boundary testable                                                                       |
| D-12 | Runtime code uses the short-lived Appwrite key. The migration key is separate, limited and used only by an operator                                           | No long-lived key in the website or Functions                                                                |
| D-13 | Downloads will be streamed by the web server after a token check. No file tokens                                                                              | Use limits and revocation stay under our control                                                             |

## 5. Structure

```text
packages/core            @arthaveda/core       states, transitions, error codes, IDs, redaction, retry policy
packages/database        @arthaveda/database   schema definitions, validator, store port, memory store, Appwrite store, repositories
infrastructure/appwrite  @arthaveda/infrastructure   migrations, bucket, teams, function settings, planner, CLI
functions/report-engine  @arthaveda/report-engine
functions/delivery-engine @arthaveda/delivery-engine
scripts/package-functions.ts
```

Allowed imports, checked by a test:

```text
core            -> node built-ins
database        -> core, node-appwrite (only in src/appwrite/)
infrastructure  -> core, database, node-appwrite (only in src/hosted/)
functions/*     -> core, database
apps/web        -> nothing new in Phase 02
```

No function imports another function, `apps/web` or `infrastructure`.

### 5.1 Store port

Repositories depend on a small interface so the memory store and the Appwrite store share one contract test suite.

```ts
interface RowStore {
  get(table: TableId, rowId: string): Promise<Row | null>;
  list(table: TableId, query: RowQuery): Promise<Row[]>;
  commit(operations: readonly RowOperation[]): Promise<void>;
}
type RowOperation =
  | { kind: "create"; table: TableId; rowId: string; data: RowData }
  | { kind: "update"; table: TableId; rowId: string; data: RowData }
  | { kind: "increment"; table: TableId; rowId: string; column: string; by: number; max: number }
  | { kind: "decrement"; table: TableId; rowId: string; column: string; by: number; min: number };
```

- `commit` is all or nothing, runs in order and rejects more than 100 operations.
- Errors are `StoreError` with a code: `conflict` (duplicate or concurrent change), `limit` (bound exceeded), `not_found`, `invalid`, `unavailable` (rejected before any write) or `unknown_outcome` (may have been applied).
- The memory store must reproduce unique indexes, required fields, bounds, atomic rollback and the combined `conflict` code. It must not offer stronger guarantees than this port.
- The Appwrite store uses `createTransaction`, `createOperations`, then `updateTransaction` with `commit: true`. A timeout, a 5xx or a connection loss **during commit** is `unknown_outcome`. On failure before commit it attempts a rollback and ignores a rollback failure.
- There is no delete operation in Phase 02.

## 6. Reliability contracts

"Native" means the platform provides it. "Application" means our code provides it using native pieces. All native rows still need hosted confirmation in stage 02I.

| Guarantee                               | Provided by                                                                |
| --------------------------------------- | -------------------------------------------------------------------------- |
| Order and first job exist together      | Native transaction                                                         |
| One order per idempotency key           | Native unique row ID and unique index                                      |
| One worker per lease                    | Application, using a bounded increment in a transaction                    |
| A stale worker cannot write             | Application, same mechanism                                                |
| Quota is never exceeded by reservations | Native bounded increment, application chooses the limit                    |
| Exactly-once external effects           | **Not available.** Application prevents repeats and holds doubt for review |

### 6.1 Compare-and-set

To change a row that has `rev`, read it, then commit `increment rev by 1, max = observed + 1` followed by the update. If anyone else changed the row, the increment exceeds the maximum and the whole transaction fails with `limit`. The repository returns `stale`.

`rev` must be the first operation for that row, and `rev` must never appear in update data. Status-changing writes also pass the transition table in `packages/core`.

### 6.2 Atomic order and first job

1. The server receives a random idempotency key of at least 128 bits, issued by the server with the form.
2. Compute the order ID, `idempotencyHash` and `requestHash` from the canonical request.
3. Commit two creates, `orders` with status `queued` and `jobs` with status `queued`. `submitted` and `validated` are earlier states of the later checkout flow.
4. On `conflict` or `unknown_outcome`, read the order by ID.
   - Found with the same `requestHash`: return it as a replay.
   - Found with a different `requestHash`: return `idempotency_mismatch`.
   - Not found after `conflict`: the order number collided. Generate another, at most 3 times.
   - Not found after `unknown_outcome`: retry the same commit, at most 3 times.
5. A replay returns the order status only. It never issues a new access token.

### 6.3 Job states

```text
queued -> leased | cancelled
leased -> leased (checkpoint or takeover) | succeeded | retry_wait | review_hold | failed
retry_wait -> leased | cancelled
review_hold -> queued | failed | cancelled      (explicit reviewer action only)
succeeded, failed, cancelled                    final
```

### 6.4 Claim, lease and checkpoint

- **Eligible:** right queue, status `queued`, `retry_wait` or `leased`, and `nextActionAt` in the past. Order by `nextActionAt`, take at most 10 candidates, claim one by compare-and-set.
- **On claim:** status `leased`, `leaseOwner` = execution ID plus a random suffix, `attempt` plus 1, `nextActionAt` = now plus lease length.
- **Lease length:** function timeout plus 180 seconds. A living worker therefore cannot outlast its lease. Reject configuration that breaks this rule.
- **Checkpoint:** after each stage, compare-and-set the new `stage` and `checkpointJson` and extend the lease. Skip finished stages on resume.
- **Lost lease:** a `stale` result means stop at once, write nothing else and report `lease_lost`.
- **Budget:** stop starting stages when less than 60 seconds of execution time remain. Save and return the job to `retry_wait` without counting it as an error or an attempt.
- **Order of checks:** an unsettled `pendingOperation` first (6.6), then a closed or missing order (job `failed` with `order_closed` or `order_missing`, order unchanged), then the attempt limit. One bad job never blocks the queue.
- **Exhausted attempts:** when `attempt` has reached `maxAttempts` before a claim, move the job to `failed` with `attempts_exhausted`.

### 6.5 Retries and failure classes

| Class        | Examples                             | Result                                   |
| ------------ | ------------------------------------ | ---------------------------------------- |
| `transient`  | Timeout before sending, 429, 503     | `retry_wait` while attempts remain       |
| `validation` | Bad input, schema failure            | `review_hold`                            |
| `permanent`  | Unsupported kind, missing definition | `failed`                                 |
| `uncertain`  | Result of an external effect unknown | `review_hold`, never an automatic repeat |

Delay is `min(3600, 60 × 2^(attempt - 1))` seconds plus up to 20% jitter. Default `maxAttempts` is 5. Both are parameters with code-owned upper bounds, so Phase 03 can configure them.

### 6.6 External operations and reservations

1. **Reserve.** In one commit: compare-and-set the job with `pendingOperation` set, and increment the usage counter with `max` = effective limit. A counter `limit` error means `quota_exhausted` and nothing is sent.
2. **Act** once with the provider's idempotency key where supported.
3. **Settle.** In one commit: store the result reference, clear `pendingOperation`, and decrement the counter by any unused amount.
4. **Recover.** A worker that claims a job whose `pendingOperation` is set must not repeat the operation. It moves the job to `review_hold` with class `uncertain`, unless the operation is registered as safe to repeat. The reservation stays consumed.

Both limit errors look alike. After a `limit` error, re-read the job: changed `rev` means `stale`, otherwise `quota_exhausted`.

Phase 02 implements this against the synthetic operation only. `provider_usage` and `deliveries` later add one durable row per attempt inside the same commits. A unique `deliveryKey` then prevents a second delivery for the same request.

### 6.7 Wake-ups

| Trigger           | Use                                                                               | If it fails                |
| ----------------- | --------------------------------------------------------------------------------- | -------------------------- |
| Async execution   | After an order commit, and when the report engine queues delivery                 | Hourly sweep finds the job |
| Delayed execution | Retry due within the hour. Round up to the next whole minute                      | Hourly sweep finds the job |
| Hourly interval   | Delivery engine: finds due jobs in both queues, wakes the report engine if needed | Next hour                  |

The database, not the trigger, is the source of truth. A wake-up carries no customer data and running it twice is harmless. No database event triggers are configured.

Worst case with everything else lost is about 78 minutes: an 18-minute lease plus one sweep interval. If a delayed execution proves unavailable on Free, retries fall back to the hourly sweep.

## 7. Functions

| Setting        | report-engine                                 | delivery-engine                                     |
| -------------- | --------------------------------------------- | --------------------------------------------------- |
| Runtime        | `node-24`                                     | `node-24`                                           |
| Entry point    | `index.mjs`                                   | `index.mjs`                                         |
| Build command  | None                                          | None                                                |
| Timeout        | 900 seconds                                   | 300 seconds                                         |
| Interval       | 0                                             | 60 minutes                                          |
| Lease          | 1,080 seconds                                 | 480 seconds                                         |
| Execute access | Empty                                         | Empty                                               |
| Scopes         | `rows.read`, `rows.write`, `executions.write` | `rows.read`, `rows.write`, `executions.write`       |
| Added later    | `files.read`, `files.write` in Phase 12       | `files.read` in Phase 17, `files.write` for cleanup |

The SDK lists both `executions.write` and an older `execution.write`, while the docs page shows only the older name. Use the SDK value and confirm it in 02I.

**Request contract.** `POST` with JSON `{ "version": 1, "action": "drain", "limit": 1 }`. A scheduled run has an empty body and means `drain` for the report engine and `sweep` for the delivery engine. Unknown fields, actions or versions return 400.

**Response contract.** `{ ok, requestId, counts: { claimed, succeeded, retried, held, failed }, code? }`. No order IDs, inputs or messages. Return 200 when the run finished, even if a job failed; 400 for a bad request; 500 for an infrastructure error.

**Phase 02 behaviour.** Workers accept only `synthetic_report` and `synthetic_delivery` jobs with `isSynthetic` true. Other kinds are never claimed. The report engine runs three pure stages (`prepare`, `compose`, `finalise`) and creates a synthetic delivery job in the commit that completes its own job. The delivery engine runs `authorise` and `record`. Neither contacts a provider or creates a file.

**Order status.** The report engine moves the synthetic order `queued` → `processing` on first claim and → `delivery_pending` on completion. The delivery engine moves it to `completed`. A held job moves it to `review_hold`, a failed job to `failed`. Each change shares the commit with the job change.

**Logging.** One JSON line per event: `time, level, event, requestId, functionId, jobId, stage, attempt, durationMs, code`. The logger accepts only these keys and drops everything else. `redact` is a second line of defence for unexpected errors. Because Free logs disappear within a day at most, job rows and later `audit_logs` hold durable facts.

**Memory.** Load at most 10 job rows per run and process one job at a time. Phase 12 must measure Typst against 512 MB on the hosted runtime.

**Packaging.** Output goes to `dist/functions/<name>/` with `index.mjs`, a minimal `package.json` without dependencies, and `manifest.json` listing file hashes, sizes, source inputs and external imports. The build fails if either bundle includes `apps/web`, `infrastructure`, the other function, a Typst package, a font or a `.node` file. Limit each bundle to 5 MB in Phase 02.

## 8. Open questions

None blocks local work.

| ID  | Question                                                                 | Resolved by                |
| --- | ------------------------------------------------------------------------ | -------------------------- |
| Q-1 | Is `arthaveda-dev` active, paused or deleted? Which resources remain?    | 02I read-only inspection   |
| Q-2 | Does the project accept the planned tables, indexes and row widths?      | 02I, then each later phase |
| Q-3 | Do bounded increments roll back a transaction on Cloud as in the source? | 02I concurrency check      |
| Q-4 | Are delayed executions available on Free?                                | 02I                        |
| Q-5 | What is the deployment size limit?                                       | 02I, critical for Phase 12 |
| Q-6 | Is bucket encryption available on Free?                                  | 02I                        |
| Q-7 | Which log retention applies?                                             | 02I                        |
| Q-8 | Does the existing API key have suitable scopes?                          | Prefer a new limited key   |

## 9. Sites build settings

Recorded for the roadmap. Do not configure in Phase 02.

- Framework Next.js selected by hand, root directory `./`, install `npm ci`, build `npm run build`, output `./apps/web/.next`, build and runtime Node 24, timeout 30 seconds.
- Node on Appwrite does not strip types inside `node_modules`. When `apps/web` first imports a workspace package, add it to `transpilePackages`.
- Development and production use different projects and separate variables. `ARTHAVEDA_MODE=synthetic` until a later phase adds a reviewed live mode.

## 10. Recovery

Free has no platform backup, so prevention comes first.

- **Before any hosted apply:** save a read-only inventory of resources and confirm target project ID and plan hash. If any table to be changed has rows, export them encrypted outside the repository.
- **Partial migration:** fix the cause and run the plan again. The planner compares actual state and continues with what is missing. Nothing is rolled back automatically.
- **Failed or stuck column or index:** stop. A person removes that one empty resource in the Console after checking that it holds no data, then reruns the plan.
- **Wrong definition already applied:** write a new forward migration. Never edit an applied one.
- **Rollback:** unused additive resources can stay. Restore the previous code. Removing resources is a separate, manual and approved action.
- **Function rollback:** reactivate the previous deployment while it is retained.
- **Paused project:** resume it in the Console within 90 days, run `verify`, then trigger one sweep.
- **Leaked key:** delete the key, create a new one and review activity. Rotate peppers by adding a version, never by replacing in place.

## 11. Sources

Official Appwrite pages and files used:

- [Pricing](https://appwrite.io/pricing), [Free plan](https://appwrite.io/docs/advanced/billing/free), [Compute](https://appwrite.io/docs/advanced/billing/compute), [Reads and writes](https://appwrite.io/docs/advanced/billing/database-reads-and-writes)
- [Cron moves to paid plans](https://appwrite.io/changelog/entry/2026-10-15-1), [Function intervals](https://appwrite.io/changelog/entry/2026-10-12), [Automatic pausing](https://appwrite.io/changelog/entry/2026-02-20), [Deletion after 90 days](https://appwrite.io/changelog/entry/2026-06-29), [staff reply on activity](https://appwrite.io/threads/1481574986136158322)
- [Tables](https://appwrite.io/docs/products/databases/tables), [Transactions](https://appwrite.io/docs/products/databases/transactions), [Execute functions](https://appwrite.io/docs/products/functions/execute), [Permissions](https://appwrite.io/docs/advanced/security/permissions), [Encryption](https://appwrite.io/docs/advanced/security/encryption)
- [Server source](https://github.com/appwrite/appwrite) at `ab06df3`: transaction `Update.php`, `app/init/constants.php`, pricing comparison data
- [Database library](https://github.com/utopia-php/database) 10.6.0: `Adapter/SQL.php`, `Trait/Documents.php`, `Validator/IndexDefinition.php`
