# Phase 03 design: configuration engine

Scope: offline implementation with synthetic data and mock providers. Hosted work is listed in [the hosted verification plan](hosted-verification-plan.md) and is not authorised.

## Layers

| Layer              | Path                                                                           | Responsibility                                                                                   |
| ------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Registry and rules | `packages/core/src/config`                                                     | Allowlisted keys, strict validators, mandatory limits, precedence, public projection. Pure code. |
| Repositories       | `packages/database/src/repositories/configuration*.ts`, `configured-orders.ts` | Draft, review, publish, rollback, retire, cached reads, synthetic order pinning.                 |
| Schema             | `0006-configuration`                                                           | Append-only: `feature_flags`, `languages`, `service_providers`. `settings` is reused.            |
| Seeds              | `content/configuration/seed.json`                                              | Non-secret, validated, never overwrite an existing row.                                          |

## Storage in `settings`

Source revisions are ordinary rows with scope `global`, `product` or `product_version`. The `system` scope stays with the migration ledger. Keys starting `config.` are reserved and use scope `global`, scopeId `*` unless stated:

| Key                 | Purpose                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------- |
| `config.release`    | Compiled release, split into parts of at most 16,000 characters. `version = activation * 32 + part`. |
| `config.activation` | Append-only log. `version` is the activation number. The highest one is current.                     |
| `config.request`    | Idempotency record for publish, rollback and retire. scopeId is a hash of the key.                   |
| `config.guard`      | Compare-and-swap marker for a mutable row. scopeId is the row ID, `version` is the next `rev`.       |

All reserved rows have `isPublic = false`. Every language write also claims a shared guard (`scopeId = language-graph`), so two writes cannot together create a fallback cycle.

## Lifecycle

- `draft` → `in_review` (content frozen) → `published` → `retired`. A change after submission is a new version.
- A release is the previous release's source revisions, plus included revisions, minus removed keys, plus a fresh capture of dependencies: registry defaults, flags, languages, providers, products and published product versions.
- Approval is the checksum of the compiled content. If a mutable input changes between preview and publish, the checksum differs and publish returns `stale`.
- Publish, rollback and retire each append activation `N+1`. A unique `(key, version)` index makes concurrent writers conflict.
- Rollback appends an activation that points at an earlier release. It is refused if that release uses a retired revision or product version.
- A revision in the active release cannot be retired. Publish a replacement or remove it first.
- At most 40 included revisions per publish (100-operation transaction) and 16 release parts.

## Resolution

Code defaults (frozen into each release) → global → product → published product version. Mandatory privacy and zero-spend values are then applied over the result. Unsafe values are also rejected at draft and publish time, so the override matters only for rows written around the workflow.

## Live restrictions

Flags, languages, providers, product status and version status are re-read for every new order. They can only tighten the frozen release. Loosening needs a new publish. Any read failure refuses the new order.

## Public projection

A setting is public only if the registry allows it **and** the winning revision has `isPublic = true`. Drafts are never in a release.

## Orders

`snapshotJson` holds IDs, versions and checksums plus a digest of the request. No order column changed. An existing order is resolved by its deterministic ID before any configuration is read, and again after a create conflict.

## Refinements to the agreed design

- Releases are chunked, because the `text` column holds 16,383 characters.
- `config.guard` and `config.request` were added. The row store has no conditional update, so unique creates provide compare-and-swap.
- Code defaults are frozen into releases, so a later code change does not alter historical settings.
- Hindi is seeded `in_review`. It cannot be offered until someone marks it enabled and publishes.
