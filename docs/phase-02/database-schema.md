# Phase 02 | Logical database schema

Design for the 30 approved tables and the three that Phase 06 added. Database ID `arthaveda`. This file owns columns, indexes, ownership, retention and provisioning order. [permissions.md](permissions.md) owns access. [architecture.md](architecture.md) owns platform limits and decisions (D-numbers).

Seven tables were provisioned on `arthaveda-dev` in Phase 02 (stage 02I). Phase 03 added `feature_flags`, `languages` and `service_providers`, Phase 04 added `audit_logs`, Phase 05 added `customers`, `birth_profiles` and `consents`, and Phase 06 added `signin_challenges`, `customer_access` and `account_orders`. Phase 07 added its four provider tables, Phase 09 `interpretation_rules` and `knowledge_library`, and Phase 11 `form_definitions`, `report_definitions`, `reports` and `report_reviews`. Phase 14 has migration `0014` for `product_categories` and `page_content`. It is tested locally and **not applied on `arthaveda-dev`**. The other 4 are designs that their own phase may refine before first creation.

## 1. Notation

Each table has one fenced block. Gemini transcribes blocks literally into typed definitions.

```text
column type flag        flag: ! required, ? optional, =x optional with default x
str(n)                  varchar of n characters        str(n)[]   varchar array
text / mtext            text (16,383 chars) / mediumtext (4,194,303 chars)
int(a..b) bigint(a..b)  bounded integers, open end means the safe maximum below
bool  dt  enum(a|b)     boolean, ISO 8601 UTC datetime, native enum
unique name: cols       unique index                   index name: cols   plain index
+versioned              expands to the block in section 2.3
```

A column with a default is never required, because Appwrite allows defaults only on optional columns.

## 2. Rules for every table

### 2.1 System fields and identifiers

- Appwrite supplies `$id`, `$sequence`, `$createdAt`, `$updatedAt`, `$permissions`, `$tableId` and `$databaseId`. Never redefine or override them.
- Table IDs equal the names below. Row IDs are at most 36 characters. References are `str(36)` columns holding a row ID. No Appwrite relationship columns are used (D-06).
- Deterministic row IDs are a 4-character prefix plus the first 32 hex characters of a SHA-256 digest. They give native uniqueness and a cheap read after an uncertain write. Prefixes are `ord_`, `job_`, `ctr_`, `mig_`, `set_`. All other rows use a random ID.

### 2.2 Columns

- Money is an integer in minor units with an ISO 4217 code. Provider cost is `bigint` in millionths of the currency unit.
- An open upper end is written explicitly: 2147483647 for `int` and 9007199254740991 for `bigint`. The server would otherwise fill in a 64-bit limit and report drift.
- `rev` is the optimistic concurrency version used in [architecture.md section 6](architecture.md). Create it at 0. Every mutation of a row that has `rev` goes through compare-and-set.
- Text columns ending `Json` hold JSON validated by a code-owned schema before write and after read. Limit `text` JSON to 12,000 characters and `mtext` JSON to 200,000. Larger payloads go to private Storage and the row keeps a file ID.
- Columns ending `Sealed` hold application-encrypted text (D-08). Columns ending `Lookup` or `Hash` hold a keyed digest, never the raw value.
- Error columns hold a code from a fixed list. Never store a provider message, stack trace or request body.

### 2.3 Versioned definitions

`+versioned` expands to:

```text
defKey str(100) !
version int(1..) !
status enum(draft|in_review|published|retired) !
definitionJson mtext !
checksum str(64) !
authorId str(36) ?
publishedAt dt ?
publishedBy str(36) ?
rev int(0..) !
```

- The checksum is SHA-256 of canonical JSON. Once `published`, `definitionJson`, `checksum`, `defKey` and `version` never change. A correction is a new version.
- A row referenced by any order is retired, never deleted. The Phase 03 service checks references before a draft is deleted.

### 2.4 Shared defaults

Unless a table says otherwise:

- **Permissions:** table permissions empty, row security off, server access only.
- **Integrity:** the owning repository checks that referenced rows exist before write. Appwrite does not enforce these references.
- **Deletion:** no automatic deletion. Phase 02 tooling never deletes rows, columns, indexes or tables.
- **Sensitivity:** P1. Scale is P0 public content, P1 internal, P2 personal data, P3 secret-derived or highly sensitive personal data.
- **Lists:** cursor pagination with an explicit limit of at most 100. Never use offset for queues or growing tables. Every query filters or sorts on an index below.

The owner decided the periods for guest details on 24 December 2026 ([rules](../phase-05/implementation-plan.md#11-retention-and-deletion)). They are constants in `packages/core/src/customers/retention.ts`. Other periods marked _proposed_ are still open.

## 3. Provisioning order

| Phase | Tables created                                                                    | Running total |
| ----- | --------------------------------------------------------------------------------- | ------------- |
| 02    | settings, products, product_versions, orders, jobs, access_tokens, usage_counters | 7             |
| 03    | feature_flags, languages, service_providers                                       | 10            |
| 04    | audit_logs                                                                        | 11            |
| 05    | customers, birth_profiles, consents                                               | 14            |
| 06    | signin_challenges, customer_access, account_orders                                | 17            |
| 07    | astrology_endpoints, calculation_plans, calculation_cache, provider_usage         | 21            |
| 09    | interpretation_rules, knowledge_library                                           | 23            |
| 10    | prompt_templates                                                                  | 24            |
| 11    | form_definitions, report_definitions, reports, report_reviews                     | 28            |
| 12    | pdf_templates                                                                     | 29            |
| 14    | product_categories, page_content                                                  | 31            |
| 17    | deliveries                                                                        | 32            |
| 19    | attributions                                                                      | 33            |

Why seven in Phase 02: `settings` carries the migration ledger, `orders`, `jobs` and `usage_counters` are needed for synthetic jobs and reservations, and `products`, `product_versions` and `access_tokens` are needed to prove the unique constraints named in the roadmap checklist. References to tables from later phases stay optional or unset until that phase.

## 4. Configuration

### 4.1 settings (Phase 02)

Scoped, versioned business settings. Also holds the migration ledger (D-05). Owner: configuration service; `system` scope belongs to the migrator only.

```text
scope enum(system|global|product|product_version) !
scopeId str(36) !
settingKey str(100) !
version int(1..) !
status enum(draft|in_review|published|retired) !
valueType enum(string|integer|boolean|json) !
valueJson text !
checksum str(64) !
isPublic bool =false
updatedBy str(36) ?
rev int(0..) !
unique uq_setting_version: scope, scopeId, settingKey, version
index ix_scope_status: scope, scopeId, status
```

- **Validation:** `scopeId` is `*` for system and global. `system` rows can never be public. The key must be on the code allowlist with a matching type. Secret-looking keys are rejected.
- **Queries:** published values for a scope; one key's versions, newest first; ledger rows.
- **Versioning and retention:** new value, new version. Ledger rows are permanent and append-only.
- **Depends on:** database only. This is the first table.

### 4.2 feature_flags (Phase 03)

Runtime switches. A flag can restrict a capability and can never override a code-owned privacy, spend or payment lock. Owner: configuration service.

```text
flagKey str(100) !
scope enum(global|product|language) !
scopeId str(36) !
isEnabled bool !
reasonCode str(64) ?
updatedBy str(36) ?
rev int(0..) !
unique uq_flag_scope: flagKey, scope, scopeId
```

- **Validation:** key on the code allowlist; `scopeId` is `*` for global.
- **Queries:** all flags for one key. **Versioning:** current state only; history is in `audit_logs`.
- **Depends on:** settings.

### 4.3 languages (Phase 03)

Supported languages and rendering choices. Owner: configuration service. P0 when enabled.

```text
code str(12) !
englishName str(64) !
nativeName str(64) !
script str(4) !
direction enum(ltr|rtl) !
fontKey str(64) !
fallbackCode str(12) ?
status enum(disabled|in_review|enabled) !
sortOrder int(0..9999) !
rev int(0..) !
unique uq_code: code
index ix_status_sort: status, sortOrder
```

- **Validation:** BCP 47 code, ISO 15924 script, `fontKey` on the renderer allowlist, fallback exists and forms no cycle.
- **Queries:** enabled languages in order. **Deletion:** disable, never delete.
- **Depends on:** settings.

### 4.4 service_providers (Phase 03)

Non-secret provider configuration. Owner: configuration service.

```text
providerKey str(64) !
kind enum(astrology|ai|messaging|email|analytics) !
adapterKey str(64) !
mode enum(disabled|mock|live) !
secretRef str(64) ?
configJson text !
spendCeilingMicros bigint(0..) !
currency str(3) !
termsCheckedAt dt ?
rev int(0..) !
unique uq_provider: providerKey
index ix_kind_mode: kind, mode
```

- **Validation:** `adapterKey` is on the code allowlist. `secretRef` is the _name_ of an environment variable on an allowlist, never a value. The code-owned ceiling always wins over `spendCeilingMicros`.
- **Queries:** provider by key; providers of a kind and mode. **Deletion:** disable, never delete.
- **Depends on:** settings.

## 5. Catalogue

### 5.1 product_categories (Phase 14)

Catalogue grouping. Owner: catalogue service. P0 when active.

```text
slug str(100) !
labelsJson text !
status enum(draft|active|retired) !
sortOrder int(0..9999) !
rev int(0..) !
unique uq_slug: slug
index ix_status_sort: status, sortOrder
```

- **Validation:** slug matches `^[a-z0-9]+(-[a-z0-9]+)*$`; labels exist for every enabled language.
- **Queries:** active categories in order. **Deletion:** retire while any product refers to it.
- **Depends on:** languages.

### 5.2 products (Phase 02)

Stable product identity. Owner: catalogue service. P0 when active.

```text
slug str(100) !
sku str(64) !
kind enum(birth_report|name_report|remedy_guide) !
status enum(draft|active|paused|retired) !
categoryId str(36) ?
publishedVersionId str(36) ?
sortOrder int(0..9999) =0
rev int(0..) !
unique uq_slug: slug
unique uq_sku: sku
index ix_status_sort: status, sortOrder
index ix_category_status: categoryId, status
```

- **Validation:** slug as above; SKU matches `^[A-Z0-9]+(-[A-Z0-9]+)*$`. `active` requires a `publishedVersionId` whose version belongs to this product.
- **Queries:** by slug; by SKU; active products in order; by category.
- **Versioning:** publish and rollback move `publishedVersionId` by compare-and-set. That pointer, not a status search, defines the live version.
- **Depends on:** database only.

### 5.3 product_versions (Phase 02)

Immutable commercial snapshot. Owner: catalogue service. Published content is P0.

```text
productId str(36) !
version int(1..) !
status enum(draft|in_review|published|retired) !
definitionJson mtext !
priceMinor int(0..) !
compareAtMinor int(0..) ?
currency str(3) !
languageCodes str(12)[] ?
formDefinitionId str(36) ?
calculationPlanId str(36) ?
reportDefinitionId str(36) ?
pdfTemplateId str(36) ?
checksum str(64) !
authorId str(36) ?
publishedAt dt ?
publishedBy str(36) ?
rev int(0..) !
unique uq_product_version: productId, version
index ix_product_status: productId, status
```

- **Validation:** currency on the allowlist; `compareAtMinor` greater than `priceMinor`; at least one language before publication. From the phase that creates each referenced table, publication also requires that reference.
- **Queries:** one product's versions; one exact version by ID.
- **Versioning:** immutable once published, as in 2.3. Checksum covers price, languages and references as well as the JSON.
- **Depends on:** products.

### 5.4 form_definitions (Phase 11)

Order form fields and conditions. Owner: catalogue service.

```text
+versioned
unique uq_key_version: defKey, version
index ix_status_key: status, defKey
```

- **Validation:** only inputs, time precisions and margins that the code knows; no executable expressions. The languages belong to the report definition.
- **Queries:** exact version by ID; published versions of a key.
- **Depends on:** products, languages.

### 5.5 page_content (Phase 14)

Localised landing, policy and support content. Owner: content service. P0 when published.

```text
+versioned
languageCode str(12) !
productId str(36) ?
pageType enum(landing|policy|support|home) !
unique uq_key_lang_version: defKey, languageCode, version
index ix_type_lang_status: pageType, languageCode, status
index ix_product_lang: productId, languageCode
```

- **Validation:** allowlisted section types; sanitised text; no raw HTML or script. Policy pages keep every version that a consent refers to.
- **Queries:** published page by key and language; pages of a product.
- **Depends on:** languages, products.

## 6. Customers

### 6.1 customers (Phase 05)

Provisional or verified customer. Owner: customer service. P3.

```text
status enum(provisional|verified|deletion_pending|anonymised) !
authUserId str(36) ?
displayNameSealed text ?
phoneSealed text ?
phoneLookup str(64) ?
emailSealed text ?
phoneVerifiedAt dt ?
preferredLanguage str(12) ?
defaultProfileId str(36) ?
deletionRequestedAt dt ?
retainUntil dt ?
rev int(0..) !
index ix_auth_user: authUserId
index ix_phone_lookup: phoneLookup
index ix_status_retain: status, retainUntil
```

- **Validation:** phone is E.164 before sealing. `verified` requires `authUserId` and `phoneVerifiedAt`.
- **Identity rules:** `phoneLookup` is deliberately **not unique**. It may drive abuse limits and authorised support lookup only. It never merges, claims, reveals or prefills anything. A verified customer's row ID is derived from the Auth user ID, so one login maps to one customer.
- **Queries:** by ID; by Auth user; retention sweep.
- **Retention:** provisional record emptied 180 days after its order closes (decided). `retainUntil` is the latest possible date, set on creation. Deletion request: anonymise sealed fields and lookup, keep a minimal order record where the law requires it.
- **Depends on:** languages.

### 6.2 birth_profiles (Phase 05)

Immutable revision of a report subject, who may not be the buyer. Owner: customer service. P3.

```text
customerId str(36) !
profileGroupId str(36) !
revision int(1..) !
relation enum(self|spouse|child|parent|sibling|other) !
subjectSealed text ?
placeSealed text ?
timePrecision enum(exact|approximate|unknown) !
timezoneId str(64) ?
utcOffsetMinutes int(-840..840) ?
inputHash str(64) ?
isSaved bool =false
isActive bool =true
retainUntil dt ?
erasedAt dt ?
unique uq_group_revision: profileGroupId, revision
index ix_customer_active: customerId, isActive
index ix_retain: retainUntil
```

- **Validation:** `subjectSealed` holds name, date and time of birth. `unknown` precision must carry no time. Never infer a time or offset. `subjectSealed` and `inputHash` are required on creation and empty only after deletion (`erasedAt`).
- **Queries:** a customer's active profiles; one revision by ID.
- **Versioning:** edits create a revision. Orders keep pointing at the revision they used.
- **Retention:** emptied together with a provisional customer. The saved profile of a verified customer lives until they delete it (decided).
- **Depends on:** customers.

### 6.3 consents (Phase 05)

Append-only consent decisions. Owner: customer service. P2.

```text
subjectType enum(order|customer) !
subjectId str(36) !
purpose enum(data_processing|delivery_whatsapp|delivery_email|profile_saving|analytics|marketing) !
decision enum(granted|denied|withdrawn) !
noticeVersion str(64) !
languageCode str(12) !
source enum(web|whatsapp|admin) !
decidedAt dt !
index ix_subject_purpose: subjectType, subjectId, purpose
index ix_decided: decidedAt
```

- **Validation:** `noticeVersion` names a notice in `packages/checkout/src/notice.ts` until `page_content` exists. Never update a row. The latest `decidedAt`, then `$sequence`, wins.
- **Queries:** a subject's decisions for one purpose.
- **Retention:** 3 years after the order closes, a working value until there is legal advice. Nothing deletes these rows yet.
- **Depends on:** customers, orders.

### 6.4 signin_challenges (Phase 06)

One waiting sign-in. The row ID comes from a keyed digest of the code. Owner: customer accounts. P2.

```text
purpose enum(sign_in|change_number) !
status enum(waiting|verified|used|failed) !
browserHash str(64)
phoneLookup str(64)
senderLookup str(64)
accountId str(36)
failureCode str(32)
tries int(min 0) !
startedAt dt !
expiresAt dt !
rev int(min 0) !
index ix_expires: expiresAt
```

- **Validation:** `browserHash` and `phoneLookup` are always set on creation. The code, the number and the message text are never saved.
- **Queries:** by ID only.
- **Retention:** the digests are emptied when it fails, and at the latest one day after its end.
- **Depends on:** customers.

### 6.5 customer_access (Phase 06)

What opens an account: sessions, remembered browsers, recovery codes and waiting number changes. Owner: customer accounts. P2.

```text
accountId str(36)
kind enum(session|browser|recovery|pending_change) !
secretHash str(64)
senderLookup str(64)
newPhoneLookup str(64)
label str(64)
startedAt dt !
expiresAt dt
revokedAt dt
index ix_account_kind: accountId, kind
index ix_expires: expiresAt
index ix_revoked: revokedAt
```

- **Validation:** every change also raises `rev` of the account in `customers`, so two changes at the same moment cannot both win. `label` is a fixed text such as "Chrome on Android".
- **Queries:** by ID, or the open rows of one account. Never by number.
- **Retention:** digests are emptied when it ends, the account ID 30 days later.
- **Depends on:** customers.

### 6.6 account_orders (Phase 06)

A guest order that a customer added. The row ID comes from the order, so an order is in one account at most. Owner: customer accounts. P1.

```text
orderId str(36) !
accountId str(36)
status enum(linked|removed) !
linkedAt dt !
rev int(min 0) !
index ix_account_status: accountId, status
```

- **Retention:** the account ID is emptied when the order is removed from the account, the account is deleted, or the old order is separated from its guest record.
- **Depends on:** customers, orders.

## 7. Provider operations

### 7.1 astrology_endpoints (Phase 07)

Allowlisted provider operations. Owner: astrology service.

```text
+versioned
providerKey str(64) !
pathTemplate str(255) !
verification enum(documented|mocked|live_verified) !
isEnabled bool =false
costMicros bigint(0..) !
currency str(3) !
needsBirthTime bool !
timeSensitivity enum(static|daily|monthly|yearly) !
unique uq_key_version: defKey, version
index ix_provider_enabled: providerKey, isEnabled
```

- **Validation:** `definitionJson` holds input and output schemas. The path must match a code allowlist. Enabling for live use requires `live_verified`.
- **Queries:** enabled operations of a provider; exact version by ID.
- **Depends on:** service_providers.

### 7.2 calculation_plans (Phase 07)

Operations, dependencies and cost ceiling for a product. Owner: astrology service.

```text
+versioned
maxCostMicros bigint(0..) !
currency str(3) !
unique uq_key_version: defKey, version
index ix_status_key: status, defKey
```

- **Validation:** acyclic dependencies, only published endpoint versions, total cost within the ceiling.
- **Queries:** exact version by ID. **Depends on:** astrology_endpoints.

### 7.3 calculation_cache (Phase 07)

Reusable provider results. Owner: report engine. P3.

```text
cacheHash str(64) !
mode enum(simulated|live) !
scopeType enum(order|customer|public) !
scopeId str(36) !
birthProfileId str(36) ?
endpointId str(36) !
status enum(fresh|stale|invalid) !
resultSealed mtext ?
resultFileId str(36) ?
resultChecksum str(64) !
sourceVersion str(64) !
calculatedAt dt !
expiresAt dt !
unique uq_cache_hash: cacheHash
index ix_scope: scopeType, scopeId
index ix_expires: expiresAt
```

- **Validation:** the hash is keyed and covers the order, birth profile, operation, version of our check, normalised input, language and `mode`. Phase 07 uses the scope `order` and `resultSealed` only. `resultChecksum` is a digest of the encrypted text.
- **Queries:** by order; expiry sweep.
- **Retention:** emptied together with the birth details of the order, at the latest at `expiresAt`. The row stays with the status `invalid`, without the answer, the profile and both digests. If AstrologyAPI sets a shorter time, it wins.
- **Changed in Phase 07:** added `mode` and `birthProfileId`.
- **Depends on:** astrology_endpoints.

### 7.4 provider_usage (Phase 07)

One row per external operation attempt. Owner: whichever engine makes the call.

```text
operationKey str(128) !
mode enum(simulated|live) !
providerKey str(64) !
endpointId str(36) ?
orderId str(36) ?
jobId str(36) !
status enum(reserved|confirmed|released|uncertain) !
units int(0..) !
estimatedMicros bigint(0..) !
actualMicros bigint(0..) ?
currency str(3) !
errorCode str(64) ?
reservedAt dt !
settledAt dt ?
rev int(0..) !
unique uq_operation: operationKey
index ix_provider_time: providerKey, reservedAt
index ix_status_time: status, reservedAt
index ix_order: orderId
```

- **Validation:** `operationKey` is `jobId:slot:n`, where a slot is a position in the call plan. `uncertain` stays counted as spent. Only a person can let the job continue, with a new key.
- **Changed in Phase 07:** added `mode`. Simulated and real money also have separate `usage_counters` (`astrology_simulated` and `astrology_live`, for each day and month in Indian time).
- **Queries:** by operation; unsettled reservations; spend by provider and period; cost of an order.
- **Retention:** 24 months (_proposed_), no personal data. **Depends on:** jobs, usage_counters, service_providers.

## 8. Report intelligence

### 8.1 report_definitions (Phase 11)

Chapters, order, evidence needs and eligibility. Owner: report service.

```text
+versioned
unique uq_key_version: defKey, version
index ix_status_key: status, defKey
```

- **Validation:** unique chapter keys from a closed list; every chapter names the answers it needs; the parts and limits of the summary, languages, fewest statements and review mode. No conditions and no formulas.
- **Queries:** exact version by ID. **Depends on:** calculation_plans, knowledge_library.

### 8.2 interpretation_rules (Phase 09)

Rules that turn findings into statements. Owner: content service. Both content tables were changed in Phase 09, before they existed anywhere: see [the plan](../phase-09/implementation-plan.md), section 16. "+content" stands for:

```text
ruleSetKey str(64) !
defKey str(100) !
version int(1..) !
status enum(draft|ai_checked|approved|withdrawn) !
definitionJson mtext !
checksum str(64) !
authorId str(36) ?
checkJson text ?
checkedAt dt ?
approvedBy str(36) ?
approvedAt dt ?
ownerNote str(500) ?
withdrawnBy str(36) ?
withdrawnAt dt ?
withdrawReason str(32) ?
rev int(0..) !
```

```text
+content
priority int(0..9999) !
unique uq_set_key_version: ruleSetKey, defKey, version
index ix_set_status_priority: ruleSetKey, status, priority
```

- **Validation:** a closed rule language with fixed limits. The words and the checksum of a version never change. "Published" is no status: it means being in the active release, a complete copy in `settings` (keys `content.*`, row IDs `cnt_`).
- **Access:** `content_import` adds versions as `draft` or `ai_checked` only. `content_admin` changes the decision fields only. `content_reader` writes nothing. `content_impact` only counts the unfinished orders that keep a release, and writes nothing.
- **Queries:** all versions of a set; withdrawn versions of a set. **Depends on:** settings.

### 8.3 knowledge_library (Phase 09)

Texts in English and Hindi: interpretations, practices, glossary and fixed sentences. Owner: content service.

```text
+content
languageCode str(12) !
kind enum(interpretation|remedy|glossary|disclaimer|frame) !
unique uq_set_key_lang_version: ruleSetKey, defKey, languageCode, version
index ix_set_status_kind: ruleSetKey, status, kind
```

- **Validation:** wording is checked against a list of blocked claims. `checkJson` says what AI checked and refuses words that suggest a human expert. A release needs both languages of every text.
- **Queries:** as in 8.2. **Depends on:** languages.

### 8.4 prompt_templates (Phase 10)

**Not created.** Since Phase 10 the prompts are versioned files in `content/writing/prompts`, where every change is visible and tested. The design below stays as a record.

Writing instructions for permitted free models. Owner: writing service.

```text
+versioned
languageCode str(12) !
purpose enum(chapter|summary|translation) !
unique uq_key_lang_version: defKey, languageCode, version
index ix_purpose_lang_status: purpose, languageCode, status
```

- **Validation:** placeholders from an allowlist that contains no name, contact, birth or raw chart field. Model names must be on the free allowlist.
- **Queries:** exact version by ID. **Depends on:** languages, service_providers.

### 8.5 pdf_templates (Phase 12)

Layout controls for the Typst renderer. Owner: PDF service.

```text
+versioned
rendererKey str(64) !
unique uq_key_version: defKey, version
index ix_status_key: status, defKey
```

- **Validation:** `definitionJson` holds tokens and an asset manifest with checksums. It never holds Typst source. `rendererKey` is on the code allowlist.
- **Queries:** exact version by ID. **Depends on:** languages.

## 9. Operations

### 9.1 orders (Phase 02)

Order state and frozen configuration. Owner: order service; engines change status through the job contract. P2.

```text
orderNumber str(20) !
idempotencyHash str(64) !
requestHash str(64) !
status enum(submitted|validated|queued|processing|review_hold|report_ready|delivery_pending|completed|failed|cancelled) !
productId str(36) !
productVersionId str(36) !
customerId str(36) ?
birthProfileId str(36) ?
languageCode str(12) !
priceMinor int(0..) !
currency str(3) !
snapshotJson mtext !
snapshotChecksum str(64) !
currentReportId str(36) ?
isSynthetic bool !
failureCode str(64) ?
placedAt dt !
closedAt dt ?
retainUntil dt ?
rev int(0..) !
unique uq_order_number: orderNumber
unique uq_idempotency: idempotencyHash
index ix_status_placed: status, placedAt
index ix_customer_placed: customerId, placedAt
index ix_retain: retainUntil
```

- **Row ID:** `ord_` plus the digest of the idempotency key.
- **Validation:** `snapshotJson` contains configuration IDs, versions and checksums only, never names, contacts or birth data. In Phase 02 `isSynthetic` must be true. From Phase 05 a non-synthetic order requires `customerId`.
- **Queries:** by ID; by order number; by status and age; by customer; retention sweep.
- **Versioning:** snapshot, price, currency and version references never change after creation.
- **Retention:** 12 months after closing, then anonymise (_proposed_).
- **Depends on:** products, product_versions.

### 9.2 jobs (Phase 02)

Durable work with lease and checkpoint. Owner: job repository, used by both engines.

```text
jobKey str(128) !
orderId str(36) !
queue enum(report|delivery) !
kind enum(synthetic_report|synthetic_delivery|report_generate|delivery_dispatch|retention_cleanup) !
status enum(queued|leased|retry_wait|review_hold|succeeded|failed|cancelled) !
stage str(64) !
checkpointJson text ?
attempt int(0..100) !
maxAttempts int(1..100) !
nextActionAt dt !
leaseOwner str(64) ?
pendingOperation str(128) ?
lastErrorCode str(64) ?
lastErrorClass enum(transient|permanent|validation|uncertain) ?
isSynthetic bool !
startedAt dt ?
finishedAt dt ?
rev int(0..) !
unique uq_job_key: jobKey
index ix_queue_status_next: queue, status, nextActionAt
index ix_order_kind: orderId, kind
```

- **Row ID:** `job_` plus the digest of `jobKey`. `jobKey` is `orderId:kind:revision`.
- **Validation:** `nextActionAt` is the lease expiry while `leased` and the earliest claim time while `queued` or `retry_wait`. `checkpointJson` holds stage outputs as IDs and checksums only. `retention_cleanup` uses a reserved system order ID from Phase 05.
- **Queries:** due jobs of a queue; jobs of an order.
- **Retention:** 90 days after finishing (_proposed_). **Depends on:** orders.

### 9.3 reports (Phase 11)

One immutable content revision per row. Owner: report engine. P3. Changed in Phase 11, before the table existed anywhere: the report is one encrypted field (`contentSealed`), not a file, so it is saved in one transaction with its order. `contentFileId` stays empty. The PDF of Phase 12 will be a file.

```text
orderId str(36) !
revision int(1..) !
status enum(draft|validating|review_hold|approved|rendered|superseded|expired|failed) !
languageCode str(12) !
contentSealed mtext ?
definitionId str(36) ?
birthProfileId str(36) ?
contentFileId str(36) ?
pdfFileId str(36) ?
contentChecksum str(64) ?
pdfChecksum str(64) ?
pageCount int(0..1000) ?
sizeBytes int(0..) ?
qualityJson text ?
costMicros bigint(0..) =0
retainUntil dt ?
rev int(0..) !
unique uq_order_revision: orderId, revision
index ix_status: status
index ix_retain: retainUntil
```

- **Validation:** `rendered` requires a file ID, checksum, size and page count. Delivery requires `rendered` and no unresolved critical review.
- **Queries:** an order's revisions; expiry sweep; reports awaiting review.
- **Versioning:** a correction creates a revision and marks the old one `superseded`.
- **Retention:** 180 days after the order closes, at the latest 210 days after ordering. `retainUntil` holds the latest day. The clean-up empties the encrypted field and marks the row `expired`; the row stays. Later, delete files first. **Depends on:** orders.

### 9.4 report_reviews (Phase 11)

Append-only review decisions. Owner: review service.

```text
reportId str(36) !
sequenceNo int(1..) !
reviewReason enum(validation|policy|uncertain_operation|customer_correction|sample) !
decision enum(approved|rejected|changes_requested) !
reviewerId str(36) !
reasonCode str(64) !
notes text ?
decidedAt dt !
unique uq_report_sequence: reportId, sequenceNo
index ix_reviewer_time: reviewerId, decidedAt
```

- **Validation:** reviewer capability is checked by the server; notes contain no customer data.
- **Queries:** decisions for a report. **Retention:** same as the report row. **Depends on:** reports.

## 10. Delivery

### 10.1 deliveries (Phase 17)

One authorised delivery on one channel. Owner: delivery engine. P2.

```text
deliveryKey str(128) !
orderId str(36) !
reportId str(36) !
channel enum(whatsapp|email|website) !
status enum(requested|reserved|sending|accepted|delivered|failed|uncertain|cancelled) !
recipientLookup str(64) ?
providerMessageId str(128) ?
windowExpiresAt dt ?
attempt int(0..100) !
errorCode str(64) ?
requestedAt dt !
sentAt dt ?
deliveredAt dt ?
rev int(0..) !
unique uq_delivery_key: deliveryKey
index ix_order_channel: orderId, channel
index ix_provider_message: providerMessageId
index ix_status_requested: status, requestedAt
```

- **Validation:** `deliveryKey` is `orderId:revision:channel:requestNo`. Status moves forward only, so late or repeated receipts are ignored.
- **Queries:** by key; by provider message; by order; stuck deliveries.
- **Retention:** 12 months (_proposed_). **Depends on:** reports, usage_counters, access_tokens.

### 10.2 access_tokens (Phase 02)

Hashed, purpose-bound capabilities. Owner: access service. P3.

```text
tokenHash str(64) !
pepperVersion int(1..) !
purpose enum(guest_order|report_download|delivery_request|login_challenge) !
orderId str(36) ?
reportId str(36) ?
customerId str(36) ?
maxUses int(1..1000) !
useCount int(0..) !
expiresAt dt !
revokedAt dt ?
revokedCode str(64) ?
lastUsedAt dt ?
unique uq_token_hash: tokenHash
index ix_order_purpose: orderId, purpose
index ix_expires: expiresAt
```

- **Validation:** the raw token is at least 256 random bits, returned once and never logged. `tokenHash` is HMAC-SHA-256 with a server pepper. Every purpose except `login_challenge` requires `orderId`.
- **Use:** compare purpose, expiry and revocation, then increment `useCount` with a maximum of `maxUses`.
- **Queries:** by hash; an order's tokens for revocation; expiry sweep.
- **Retention:** 30 days after expiry (_proposed_). **Depends on:** orders.

## 11. Administration and measurement

### 11.1 attributions (Phase 19)

Consent-aware campaign source for an order. Owner: analytics service.

```text
orderId str(36) !
source str(100) ?
medium str(100) ?
campaign str(100) ?
content str(100) ?
landingSlug str(100) ?
consentId str(36) !
capturedAt dt !
unique uq_order: orderId
index ix_captured: capturedAt
```

- **Validation:** allowlisted parameters only. Drop click IDs, full URLs, IP addresses and anything resembling contact data. No row without analytics consent.
- **Queries:** by order; by period. **Retention:** 13 months (_proposed_). **Depends on:** orders, consents.

### 11.2 usage_counters (Phase 02)

Quota and spend counters with a hard limit. Owner: usage repository.

```text
counterKey str(128) !
metric str(64) !
unit enum(count|micros|bytes) !
periodStart dt !
periodEnd dt !
hardLimit bigint(0..) !
consumed bigint(0..) !
unique uq_counter: counterKey
index ix_metric_period: metric, periodStart
```

- **Row ID:** `ctr_` plus the digest of `counterKey`, which is `metric:period`.
- **Validation:** `consumed` includes open reservations. Change it only by bounded increment and decrement. The limit passed is the lower of `hardLimit` and the code-owned ceiling.
- **Queries:** by ID; a metric over time.
- **Retention:** 24 months (_proposed_). **Depends on:** database only.

### 11.3 audit_logs (Phase 04)

Append-only record of sensitive actions. Owner: audit service.

```text
actorType enum(admin|service|customer|system) !
actorId str(36) !
actionCode str(100) !
resourceType str(64) !
resourceId str(36) !
outcome enum(success|denied|failed) !
detailJson text ?
requestId str(64) !
occurredAt dt !
index ix_resource_time: resourceType, resourceId, occurredAt
index ix_actor_time: actorId, occurredAt
index ix_action_time: actionCode, occurredAt
```

- **Validation:** `detailJson` lists changed field names and safe codes, never before and after values of P2 or P3 fields. No repository method updates or deletes a row.
- **Limit:** append-only is an application rule. A key with `rows.write` could still alter rows.
- **Queries:** by resource, actor or action over time. **Retention:** 24 months (decided): delete every older row ([details](../phase-04/recovery.md#activity-log-retention)). **Depends on:** settings.
