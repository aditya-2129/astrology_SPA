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

## Release integrity

Every load of a release checks its checksum and then validates its content, for reads, publication and rollback alike. Frozen defaults must hold exactly the registered keys, each passing the registry parser, including the mandatory privacy, spend and delivery values. Flags (by key, scope and scope ID), languages, providers, products and product versions (by ID and by product and version number) must be unique. Adding or removing a registry key therefore makes earlier releases unloadable: such a change needs a release schema version and a compatibility path.

The reader deep-freezes cached releases and keeps the eight most recently used, so historical reads are served from memory. Resolved settings are copies.

`report.rules` operands depend on the operator: `equals` and `notEquals` take a scalar, `greaterThan` and `lessThan` a bounded integer, `in` a list of 1 to 50 strings, and `exists` a boolean.

## Seeding

A seed row is `unchanged` only if it matches in both directions, ignoring `rev` and write metadata. An optional field added or removed by an operator is reported as `preserved` and left alone.

## Metadata and record integrity

A release is refused, even when its checksum matches, unless:

- It has only the known sections, and every record has exactly its expected fields.
- Each source has a registered key, allowed scope, valid value and permitted visibility, and its ID and checksum match the draft workflow's derivation.
- Each product is `draft`, `active` or `paused`. An active product's published version is in the release, and no product points at another product's version.
- Each product version belongs to a product in the release, with a SHA-256 checksum (format only: the definition is not frozen), supported currency, non-negative integer price and known language codes. Definition IDs are checked for form only.

Catalogue columns are not coerced on read, so a wrong type is refused. Activation rows are verified against their row checksum, ID and version. A publish owns its release number; a rollback or retirement points at an earlier one.

One consequence: an active product whose published version is retired blocks publication until it is repointed or paused.

## Historical pins

`forPins` checks the pin shape, release checksum, activation, product and version, then requires the pinned sources to equal the sources the immutable release resolves for that product version: same IDs, versions and checksums, in any order. It never reads current settings. Only a rollback or retirement activation needs one extra read.

## Seed preflight

The whole seed is validated, then checked against existing rows (language graph, flags, providers, product references, latest setting revisions) before the first write. A rejected seed writes nothing. Writes are separate transactions, so an infrastructure failure can leave a partial seed; running it again completes it.

## Live restrictions

Flags, languages, providers, product status and version status are re-read for every new order. They can only tighten the frozen release. Loosening needs a new publish. Any read failure refuses the new order.

## Public projection

A setting is public only if the registry allows it **and** the winning revision has `isPublic = true`. Drafts are never in a release.

## Orders

`snapshotJson` holds only IDs, versions and checksums plus a digest of the request: no labels, names or personal data. No order column changed. An existing order is resolved by its deterministic ID before any configuration is read, and again after a create conflict. The snapshot is checked against `snapshotChecksum` before a replay or historical lookup, and the pinned product version against the pinned release.

The legacy Phase 02 queue fixture keeps its earlier snapshot shape, including a constant synthetic label, so that stored rows with fixed idempotency keys still replay. It has no configuration pins, and a configured request reusing its key is refused.

## Refinements to the agreed design

- Releases are chunked, because the `text` column holds 16,383 characters.
- `config.guard` and `config.request` were added. The row store has no conditional update, so unique creates provide compare-and-swap.
- Code defaults are frozen into releases, so a later code change does not alter historical settings.
- Hindi is seeded `in_review`. It cannot be offered until someone marks it enabled and publishes.
