# Phase 02 | Implementation plan

Stages run in order. Read [architecture.md](architecture.md), [database-schema.md](database-schema.md) and [permissions.md](permissions.md) first. Rules for the implementer are in [gemini-instructions.md](gemini-instructions.md). Test IDs (T-, H-) are in [verification.md](verification.md).

Stages 02A to 02H are local and authorised. Stage 02I needed the owner's approval for each step.

| Stage | Objective                                        | Depends on                         |
| ----- | ------------------------------------------------ | ---------------------------------- |
| 02A   | Workspaces and import boundaries                 | Baseline                           |
| 02B   | Schema definitions and validator                 | 02A                                |
| 02C   | Store port, memory store, migrations, CLI        | 02B                                |
| 02D   | Bucket, team and Function settings, permissions  | 02C                                |
| 02E   | Reliability contracts and synthetic fixtures     | 02C                                |
| 02F   | Function scaffolds and packaging                 | 02D, 02E                           |
| 02G   | Appwrite adapter and hosted gates, untested live | 02C, 02D                           |
| 02H   | Full regression, documentation and evidence      | All above                          |
| 02I   | Hosted verification                              | 02H, Claude review, owner approval |

The order differs slightly from the suggested one. Reliability contracts come before the Function scaffolds, because the handlers use them. The Appwrite adapter has its own stage so nothing else depends on it.

**Stop conditions for every stage:** a check fails and the cause is outside the stage; a requirement contradicts an approved decision; a credential, hosted call, deletion or unlisted dependency seems necessary; `.env.local` would be opened. Record it in [progress.md](progress.md), continue with independent stages and do not work around it.

## 02A Workspace and boundaries

**Files**

```text
package.json, package-lock.json, tsconfig.json, eslint.config.mjs
packages/core/{package.json,src/index.ts}
packages/database/{package.json,src/index.ts}
infrastructure/appwrite/{package.json,src/index.ts}
functions/report-engine/{package.json,src/index.ts}
functions/delivery-engine/{package.json,src/index.ts}
tests/unit/boundaries.test.ts
```

**Technical decisions**

- Root workspaces: `apps/web`, `packages/core`, `packages/database`, `infrastructure/appwrite`, `functions/report-engine`, `functions/delivery-engine`. List them explicitly.
- Every new package is private, has `"type": "module"`, version `0.0.0` and `exports` pointing at `./src/index.ts`. Internal dependencies use `"0.0.0"`.
- Install `node-appwrite@33.1.0` in `@arthaveda/database` and `rolldown@1.5.1` as a root dev dependency, both exact. Expect lockfile additions only for `node-appwrite`, its dependencies and workspace links. Phase 01 versions must not move.
- Extend the root `tsconfig.json` include to the new folders and `scripts`. Add `allowImportingTsExtensions` and `erasableSyntaxOnly` there, not in the base file, so `apps/web` is unaffected.
- Ignore `**/dist/**` in ESLint. Git already ignores `dist/`.
- The boundary test reads import statements and enforces the table in architecture section 5, including the rule that `node-appwrite` appears only in the two named folders.

**Accept when** a clean install works, `npm.cmd run check` passes unchanged Phase 01 tests, and T-A1 to T-A3 pass.

**Evidence:** lockfile diff summary, `npm ls` for the two dependencies.

## 02B Schema definitions and validation

**Files**

```text
packages/core/src/{errors,ids,canonical}.ts
packages/database/src/schema/{types,columns,validate}.ts
packages/database/src/schema/tables/{configuration,catalogue,customers,providers,intelligence,operations,delivery,measurement}.ts
packages/database/src/schema/index.ts
tests/unit/{schema,ids}.test.ts
```

**Technical decisions**

- Definitions are plain data typed with discriminated unions, one entry per table: `id`, `name`, `phase`, `group`, `sensitivity`, `permissions: []`, `rowSecurity: false`, `columns`, `indexes`, `dependsOn`.
- Transcribe the blocks in database-schema.md exactly. `+versioned` becomes one shared helper.
- `validateSchema(tables)` returns all problems, each with a code and path. It checks: unique table, column and index IDs; ID and key format, at most 36 characters; reserved SQL words; column types and bounds; required together with default; enum values unique and non-empty; index columns exist and are not text or arrays; no optional column in a unique index; total index width at most 767; row width at most 65,535 using the costs in architecture 2.3 plus 1,067 base bytes; at most 57 application indexes; `dependsOn` exists, is acyclic and is not from a later phase; permissions empty; exactly the 30 approved table IDs.
- Take the reserved words from the MySQL 8 and MariaDB lists and store them as data in `validate.ts`.
- `canonicalJson` sorts keys and rejects `undefined`, non-finite numbers and cycles. `digest` is SHA-256 hex. `rowIdFrom(prefix, value)` follows database-schema 2.1.

**Accept when** all 30 definitions validate, the seven Phase 02 tables are the only ones with `phase: 2`, and T-B1 to T-B9 pass.

**Evidence:** generated table of columns, row width and widest index per table. Compare it with the reference in database-schema.md by count, not by eye.

## 02C Store port, memory store, migrations and CLI

**Files**

```text
packages/database/src/store/{port,errors}.ts
packages/database/src/memory/{rows,admin}.ts
infrastructure/appwrite/src/{plan,apply,verify,ledger,generate,cli}.ts
infrastructure/appwrite/migrations/0001-bootstrap.json
infrastructure/appwrite/migrations/0002-catalogue.json
infrastructure/appwrite/migrations/0003-operations.json
infrastructure/appwrite/migrations/0004-access-usage.json
infrastructure/appwrite/migrations/checksums.json
tests/unit/{memory-store,migration-plan}.test.ts
tests/integration/migrations.test.ts
```

**Contents of the migrations**

| ID   | Resources                         | Requires |
| ---- | --------------------------------- | -------- |
| 0001 | Database `arthaveda`, `settings`  | None     |
| 0002 | `products`, `product_versions`    | 0001     |
| 0003 | `orders`, `jobs`                  | 0002     |
| 0004 | `access_tokens`, `usage_counters` | 0003     |
| 0005 | Bucket and team                   | 0001     |

**Technical decisions**

- **Admin port:** `inspect`, `createDatabase`, `createTable` with inline columns and indexes, `createColumn`, `createIndex`, `createBucket`, `createTeam`, `columnStatus`, `indexStatus`. It has **no update or delete method**.
- **Snapshots:** migration JSON contains the full resolved definition. `infra:generate` creates a missing snapshot and its checksum. It refuses to change an existing one. A test checks that all snapshots together equal the current Phase 02 definitions.
- **Plan:** a pure function of snapshots, ledger and inspected state. Results are `create`, `match`, `drift`, `unmanaged` and `pending`. Any `drift` blocks apply. `unmanaged` resources are reported and never touched. The plan has a SHA-256 hash of target, snapshots and actions.
- **Drift** covers type, size, bounds, enum values, required, default, array, index type, column order in an index, permissions, row security, and bucket and team settings. Normalise the server's representation first, for example default ordering and extra fields.
- **Apply:** inspect, plan, create in order, wait for `available`, inspect again, write the ledger row, continue. Poll every second with a two-minute limit per resource. `failed` or `stuck` stops the run with the resource name.
- **Create conflict** (HTTP 409): inspect again. Matching resource means success, anything else is drift.
- **Ledger:** row `mig_` plus digest of the ID, in `settings` scope `system`, holding migration ID, checksum, tool version and time. The ledger is a record. Inspected state decides what is missing. A ledger checksum that differs from the snapshot is an error.
- **Repeat:** a second run performs zero creates and zero ledger writes.
- **Retries:** only reads and creates that are safe to check again, at most 3, with backoff.
- **CLI:** `node infrastructure/appwrite/src/cli.ts <plan|apply|verify|generate> [--target mock|hosted] [--state <file>]`. Defaults are `plan` and `mock`. Mock state can be saved to a file under `dist/`, so that two processes can prove the repeat run. Output is a summary or `--json`. Exit codes: 0 matching or planned, 2 drift, 3 gate refused, 1 other error.
- Until 02G, `--target hosted` always exits with code 3.
- Root scripts: `infra:plan`, `infra:apply:mock`, `infra:verify:mock`, `infra:generate`. There is no root script for hosted apply.

**Accept when** T-C1 to T-C14 pass, including interruption after every single create followed by a successful rerun.

**Evidence:** output of plan, first apply and second apply against the mock.

## 02D Permissions, storage and Function settings

**Files**

```text
infrastructure/appwrite/src/resources/{bucket,team,functions}.ts
infrastructure/appwrite/migrations/0005-storage-teams.json
packages/database/src/access.ts
tests/unit/permissions.test.ts
```

**Technical decisions**

- Generate migration 0005 here, once the bucket and team definitions exist.
- Bucket and team values come from permissions.md sections 5 and 6. Function settings come from architecture section 7.
- Function settings are validated data only. The planner lists them as `pending` with the note "deployment needs separate approval". No apply path creates them.
- `access.ts` maps each service identity to its tables and operations. `scopedStore(store, identity)` rejects anything else with `forbidden_table`.

**Accept when** T-D1 to T-D6 pass.

## 02E Reliability contracts and fixtures

**Files**

```text
packages/core/src/{states,retry,time,log,redact}.ts
packages/database/src/repositories/{orders,jobs,usage,tokens}.ts
packages/database/src/fixtures/synthetic.ts
infrastructure/appwrite/src/seed.ts
tests/unit/{states,retry,redact}.test.ts
tests/integration/{orders,jobs,usage,tokens,seed}.test.ts
```

**Technical decisions**

- Implement architecture section 6 exactly. Repositories receive the store, a clock and an ID source. No module reads the system clock or random source directly, except the default providers.
- `orders.createWithJob`, `jobs.claimNext`, `jobs.checkpoint`, `jobs.finish`, `jobs.retry`, `jobs.hold`, `jobs.beginOperation`, `jobs.settleOperation`, `usage.ensureCounter`, `tokens.issue`, `tokens.consume`, `tokens.revoke`.
- `finish`, `retry` and `hold` include the matching order change in the same commit.
- `tokens` covers the storage contract only: issue, check, bounded use, revoke. No route, cookie or checkout logic.
- The memory store accepts a fault plan that fails before, during or after a chosen commit, to produce `unavailable` and `unknown_outcome` with and without the write applied.
- Fixtures: one product, one published version, one counter and helper builders for synthetic orders. Use IDs starting `syn-`, the name "Synthetic Subject", and no phone, email, address or birth data. `isSynthetic` is always true.
- Seeding creates missing fixture rows, leaves identical ones and reports different ones. It never overwrites. `infra:seed:mock` runs it locally.

**Accept when** T-E1 to T-E20 pass.

## 02F Function scaffolds and packaging

**Files**

```text
functions/report-engine/src/{index,handler,environment}.ts
functions/delivery-engine/src/{index,handler,environment}.ts
scripts/package-functions.ts
tests/unit/function-environment.test.ts
tests/integration/{handlers,packages}.test.ts
```

**Technical decisions**

- `index.ts` exports the Appwrite entry function and only builds dependencies. `handler.ts` takes them as arguments and holds the logic.
- Environment per Function: `ARTHAVEDA_MODE` must be `synthetic`; `ARTHAVEDA_DATA_TARGET` is `none` by default or `appwrite`. With `none` the Function returns 200 and zero counts. With `appwrite` it needs Appwrite's own endpoint and project variables and the `x-appwrite-key` header. Errors name the variable and never its value. Do not read any `.env` file.
- Contracts, stages, statuses and log fields follow architecture section 7. Shared handler code belongs in `packages/core` or `packages/database`, not in a new package.
- Package with rolldown for Node 24, ESM, no minification, no source maps. Fail on an unexpected external import. Node built-ins are allowed with or without the `node:` prefix, because the SDK imports `string_decoder` without it. A trial bundle with the SDK was about 0.8 MB and ran outside the workspace. Write the manifest and compute hashes after sorting file names, so repeated builds match.
- `functions:package` builds both. The package test copies one output folder to a temporary directory outside the repository and starts it in a child process with the existing `tests/loopback.mjs` preload.

**Accept when** T-F1 to T-F10 pass.

**Evidence:** both manifests, with sizes.

## 02G Appwrite adapter and hosted gates

**Files**

```text
packages/database/src/appwrite/{rows,errors}.ts
infrastructure/appwrite/src/hosted/{client,admin}.ts
infrastructure/appwrite/src/gate.ts
tests/unit/{hosted-gate,appwrite-errors}.test.ts
tests/integration/appwrite-adapter.test.ts
```

**Technical decisions**

- Implement the ports with the SDK's object-parameter methods. Tests give the adapter a stub SDK. The network guard stays active.
- Map `transaction_conflict`, `row_already_exists` and `row_unique_constraint_violation` to `conflict`; `column_limit_exceeded` to `limit`; `row_not_found` to `not_found`; client errors to `invalid`; 429 and connection refusal before commit to `unavailable`; timeout, 5xx or connection loss during commit to `unknown_outcome`. Keep the Appwrite error type for logs and drop its message.
- **Read gate:** hosted plan, verify or inspect needs `--target hosted`, `--project <id>` equal to `ARTHAVEDA_INFRA_PROJECT_ID`, and `ARTHAVEDA_INFRA_ALLOW=read` or `apply`.
- **Write gate:** also `apply`, `ARTHAVEDA_INFRA_ALLOW=apply` and `--plan-hash` equal to the hash of a plan calculated in this run. A changed plan is refused.
- Credentials come only from `ARTHAVEDA_INFRA_ENDPOINT`, `ARTHAVEDA_INFRA_PROJECT_ID` and `ARTHAVEDA_INFRA_API_KEY` in the process. Ignore the older `APPWRITE_*` names. If only those exist, refuse and say which names are needed.
- The endpoint must be HTTPS under `cloud.appwrite.io`. Refuse when `CI` or `VITEST` is set.
- Check the gate before importing the SDK or creating a client.
- Hosted seeding uses the write gate too.

**Accept when** T-G1 to T-G9 pass with zero network calls.

## 02H Regression, documentation and evidence

**Files:** `package.json`, `.github/workflows/check.yml` only if needed, README.md, docs/architecture.md, docs/development.md, docs/environment.md, docs/folder-structure.md, docs/testing.md, `.env.example`, and in this folder progress.md, review-handoff.md and the result column of verification.md. HANDOFF.md receives the new checkpoint.

**Technical decisions**

- The aggregate check becomes: lint, typecheck, test, `infra:plan`, `functions:package`, guarded web build, browser tests. Keep it sequential.
- `.env.example` gains commented names only. Document that infrastructure and Function variables do not belong to the web runtime.
- In ROADMAP.md add an evidence row saying "Phase 02 local implementation, awaiting review". **Tick no Phase 02 box.** The reviewer decides that.

**Accept when** T-H1 to T-H8 pass from a clean install and review-handoff.md is complete.

## 02I Hosted verification

Steps 1 to 6 were approved one at a time and run on 23 December 2026. Current state: [progress.md](progress.md).

Each hosted step requires separate owner approval. Checks H-01 to H-14 are in verification.md.

| Step | Action                                                                          | Kind             |
| ---- | ------------------------------------------------------------------------------- | ---------------- |
| 1    | Owner checks in the Console that `arthaveda-dev` is active, its plan and region | Owner, read only |
| 2    | Owner creates the limited migration key with an expiry                          | Owner            |
| 3    | Hosted plan and resource inventory                                              | Hosted read      |
| 4    | Hosted apply of 0001 to 0005, then a second run                                 | Hosted write     |
| 5    | Synthetic seed, permission and concurrency checks                               | Hosted write     |
| 6    | Create and deploy both Functions, run synthetic jobs                            | Deployment       |
| 7    | Owner retained `dev`. No separate temporary migration key was identified.       | Owner            |

**Stop** on any existing resource that conflicts, any drift, a plan other than Free, a refused limit, or any cost prompt.
