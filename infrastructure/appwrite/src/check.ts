/**
 * Hosted checks H-05 to H-10. Writes synthetic rows only and never deletes.
 * Results carry fixed reason codes and our own error codes, never provider messages.
 */
import {
  addSecondsIso,
  defaultIdSource,
  digest,
  isAppError,
  isStoreError,
  rowIdFrom,
  type Clock,
  type IdSource,
} from "@arthaveda/core";
import {
  buildSyntheticOrderInput,
  createJobsRepository,
  createOrdersRepository,
  createUsageRepository,
  type RowData,
  type RowStore,
  type TableId,
} from "@arthaveda/database";
import { FUNCTION_DEFINITIONS } from "./resources/functions.ts";
import { ADMIN_TEAM } from "./resources/team.ts";

/** A client with no API key and no session. Every call is expected to be refused. */
export interface AnonymousProbe {
  getRow(tableId: string, rowId: string): Promise<unknown>;
  listRows(tableId: string): Promise<unknown>;
  createRow(tableId: string, rowId: string, data: RowData): Promise<unknown>;
  listFiles(): Promise<unknown>;
  getFile(fileId: string): Promise<unknown>;
  createFile(fileId: string): Promise<unknown>;
  startFunction(functionId: string): Promise<unknown>;
}

/** A client holding only a signed-in user's session. */
export interface UserProbe extends AnonymousProbe {
  /** The signed-in user's ID and the IDs of the teams they belong to. */
  identity(): Promise<{ readonly userId: string; readonly teamIds: readonly string[] }>;
}

export type CheckStatus = "pass" | "fail" | "skipped";

export interface CheckResult {
  readonly id: string;
  readonly status: CheckStatus;
  readonly reason?: string;
  readonly errorCode?: string;
}

export interface RunChecksInput {
  readonly rows: RowStore;
  readonly anonymous?: AnonymousProbe;
  readonly idSource?: IdSource;
}

export interface UniqueProbe {
  readonly table: TableId;
  readonly index: string;
  /** The row that is kept. */
  readonly base: RowData;
  /** Repeats only the columns of this index. Every other unique value differs. */
  readonly duplicate: RowData;
}

export const CONCURRENCY_ROUNDS = 20;

/** Far ahead, so no Function ever picks up a job that a check created. */
const CHECK_NOW = "2099-01-01T00:00:00.000Z";
export const CHECK_CLOCK: Clock = { nowIso: () => CHECK_NOW, nowMs: () => Date.parse(CHECK_NOW) };
const PAST = "2000-01-01T00:00:00.000Z";

export class CheckFailure extends Error {}

function checkRowId(value: string): string {
  return `chk_${digest(value).slice(0, 32)}`;
}

export function expect(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new CheckFailure(reason);
}

function baseRowId(table: TableId): string {
  return checkRowId(`base:${table}`);
}

function buildProbes(): UniqueProbe[] {
  const setting: RowData = {
    scope: "global",
    scopeId: "*",
    settingKey: "synthetic:check",
    version: 1,
    status: "draft",
    valueType: "string",
    valueJson: '"synthetic"',
    checksum: digest("synthetic"),
    isPublic: false,
    rev: 0,
  };
  const product: RowData = {
    slug: "syn-check",
    sku: "SYN-CHECK",
    kind: "birth_report",
    status: "draft",
    sortOrder: 0,
    rev: 0,
  };
  const version: RowData = {
    productId: baseRowId("products"),
    version: 1,
    status: "draft",
    definitionJson: "{}",
    priceMinor: 0,
    currency: "INR",
    languageCodes: ["en"],
    checksum: digest("{}"),
    rev: 0,
  };
  const order: RowData = {
    orderNumber: "AV-S-CHECK-BASE",
    idempotencyHash: digest("synthetic-check-order"),
    requestHash: digest("synthetic-check-request"),
    status: "cancelled",
    productId: baseRowId("products"),
    productVersionId: baseRowId("product_versions"),
    languageCode: "en",
    priceMinor: 0,
    currency: "INR",
    snapshotJson: "{}",
    snapshotChecksum: digest("{}"),
    isSynthetic: true,
    placedAt: PAST,
    closedAt: PAST,
    rev: 0,
  };
  const job: RowData = {
    jobKey: "synthetic-check:job",
    orderId: baseRowId("orders"),
    queue: "report",
    kind: "synthetic_report",
    status: "cancelled",
    stage: "check",
    attempt: 0,
    maxAttempts: 1,
    nextActionAt: PAST,
    isSynthetic: true,
    finishedAt: PAST,
    rev: 0,
  };
  const token: RowData = {
    tokenHash: digest("synthetic-check-token"),
    pepperVersion: 1,
    purpose: "guest_order",
    orderId: baseRowId("orders"),
    maxUses: 1,
    useCount: 0,
    expiresAt: PAST,
    revokedAt: PAST,
  };
  const counter: RowData = {
    counterKey: "synthetic_check:unique",
    metric: "synthetic_check",
    unit: "count",
    periodStart: PAST,
    periodEnd: PAST,
    hardLimit: 1,
    consumed: 0,
  };

  // Valid and inert: a release captures these rows, so they must pass validation.
  const flag: RowData = {
    flagKey: "ai.writing",
    scope: "language",
    scopeId: "zz",
    isEnabled: false,
    rev: 0,
  };
  const language: RowData = {
    code: "zz",
    englishName: "Synthetic Check",
    nativeName: "Synthetic Check",
    script: "Latn",
    direction: "ltr",
    fontKey: "noto-sans",
    status: "disabled",
    sortOrder: 9999,
    rev: 0,
  };
  const provider: RowData = {
    providerKey: "synthetic-check",
    kind: "analytics",
    adapterKey: "mock-analytics",
    mode: "disabled",
    configJson: "{}",
    spendCeilingMicros: 0,
    currency: "INR",
    rev: 0,
  };

  return [
    { table: "settings", index: "uq_setting_version", base: setting, duplicate: setting },
    {
      table: "products",
      index: "uq_slug",
      base: product,
      duplicate: { ...product, sku: "SYN-CHECK-2" },
    },
    {
      table: "products",
      index: "uq_sku",
      base: product,
      duplicate: { ...product, slug: "syn-check-2" },
    },
    { table: "product_versions", index: "uq_product_version", base: version, duplicate: version },
    {
      table: "orders",
      index: "uq_order_number",
      base: order,
      duplicate: { ...order, idempotencyHash: digest("synthetic-check-order-2") },
    },
    {
      table: "orders",
      index: "uq_idempotency",
      base: order,
      duplicate: { ...order, orderNumber: "AV-S-CHECK-DUPE" },
    },
    { table: "jobs", index: "uq_job_key", base: job, duplicate: job },
    { table: "access_tokens", index: "uq_token_hash", base: token, duplicate: token },
    { table: "usage_counters", index: "uq_counter", base: counter, duplicate: counter },
    { table: "feature_flags", index: "uq_flag_scope", base: flag, duplicate: flag },
    { table: "languages", index: "uq_code", base: language, duplicate: language },
    { table: "service_providers", index: "uq_provider", base: provider, duplicate: provider },
  ];
}

export const UNIQUE_PROBES: readonly UniqueProbe[] = buildProbes();

function errorCodeOf(error: unknown): string {
  return isStoreError(error) || isAppError(error) ? error.code : "unexpected";
}

async function expectStoreError(
  action: () => Promise<unknown>,
  code: "conflict" | "limit",
  notRefusedReason: string,
): Promise<void> {
  try {
    await action();
  } catch (error) {
    if (isStoreError(error) && error.code === code) return;
    throw error;
  }
  throw new CheckFailure(notRefusedReason);
}

async function checkUniqueness(rows: RowStore): Promise<void> {
  for (const probe of UNIQUE_PROBES) {
    const rowId = baseRowId(probe.table);
    if (!(await rows.get(probe.table, rowId))) {
      await rows.commit([{ kind: "create", table: probe.table, rowId, data: probe.base }]);
    }
  }
  for (const probe of UNIQUE_PROBES) {
    const rowId = checkRowId(`duplicate:${probe.table}:${probe.index}`);
    const reason = `duplicate_accepted:${probe.table}.${probe.index}`;
    // A row left by an earlier run means the duplicate was accepted then.
    expect(!(await rows.get(probe.table, rowId)), reason);
    await expectStoreError(
      () => rows.commit([{ kind: "create", table: probe.table, rowId, data: probe.duplicate }]),
      "conflict",
      reason,
    );
    expect(!(await rows.get(probe.table, rowId)), reason);
  }
}

type ProbeOutcome = "refused" | "allowed" | "hidden_row" | "missing" | "other";

async function probeOutcome(action: () => Promise<unknown>): Promise<ProbeOutcome> {
  try {
    await action();
    return "allowed";
  } catch (error) {
    const { code: status, type } = (error ?? {}) as { code?: unknown; type?: unknown };
    if (status === 401 || status === 403) return "refused";
    if (status !== 404) return "other";
    return type === "row_not_found" ? "hidden_row" : "missing";
  }
}

async function checkOutsiderData(rows: RowStore, outsider: AnonymousProbe): Promise<void> {
  const probes: [string, () => Promise<unknown>][] = [];
  const seen = new Set<TableId>();
  for (const { table, base } of UNIQUE_PROBES) {
    if (seen.has(table)) continue;
    seen.add(table);
    const rowId = baseRowId(table);
    expect(await rows.get(table, rowId), `fixture_missing:${table}`);
    const newRowId = checkRowId(`anonymous:${table}`);
    probes.push(
      [`read:${table}`, () => outsider.getRow(table, rowId)],
      [`list:${table}`, () => outsider.listRows(table)],
      // Repeats unique values, so nothing is added even if permissions were open.
      [`create:${table}`, () => outsider.createRow(table, newRowId, base)],
    );
  }
  const fileId = checkRowId("anonymous:file");
  probes.push(
    ["file_list", () => outsider.listFiles()],
    ["file_read", () => outsider.getFile(fileId)],
    // The extension is not allowed by the bucket, so nothing is stored either way.
    ["file_create", () => outsider.createFile(fileId)],
  );

  for (const [name, action] of probes) {
    const outcome = await probeOutcome(action);
    // Appwrite hides an unreadable row as "not found". The key confirmed above that it exists.
    const hidden = outcome === "hidden_row" && name.startsWith("read:");
    expect(outcome === "refused" || hidden, `not_refused:${name}`);
  }
}

async function checkFunctionStarts(id: string, outsider: AnonymousProbe): Promise<CheckResult> {
  const outcomes: ProbeOutcome[] = [];
  for (const fn of FUNCTION_DEFINITIONS) {
    outcomes.push(await probeOutcome(() => outsider.startFunction(fn.id)));
  }
  if (outcomes.some((o) => o === "allowed" || o === "other")) {
    return { id, status: "fail", reason: "start_not_refused" };
  }
  if (outcomes.some((o) => o !== "refused")) {
    return { id, status: "skipped", reason: "functions_not_deployed" };
  }
  return { id, status: "pass" };
}

async function checkAtomicCreate(rows: RowStore): Promise<void> {
  const orders = createOrdersRepository({ store: rows, clock: CHECK_CLOCK });
  const created = await orders.createWithJob(
    buildSyntheticOrderInput("syn-check-h08-committed-0001"),
  );
  const job = await rows.get("jobs", created.jobId);
  expect(await rows.get("orders", created.order.$id), "order_missing_after_commit");
  expect(job && job.orderId === created.order.$id, "job_missing_after_commit");

  // Forced failure: a new order together with a job that repeats an existing job key.
  const orderId = checkRowId("h08:rolled-back-order");
  const jobId = checkRowId("h08:rolled-back-job");
  const probe = UNIQUE_PROBES.find((p) => p.index === "uq_order_number")!;
  const jobProbe = UNIQUE_PROBES.find((p) => p.index === "uq_job_key")!;
  expect(!(await rows.get("orders", orderId)), "partial_commit");
  await expectStoreError(
    () =>
      rows.commit([
        {
          kind: "create",
          table: "orders",
          rowId: orderId,
          data: {
            ...probe.base,
            orderNumber: "AV-S-CHECK-ROLL",
            idempotencyHash: digest("synthetic-check-rollback"),
          },
        },
        {
          kind: "create",
          table: "jobs",
          rowId: jobId,
          data: { ...jobProbe.base, jobKey: String(job!.jobKey), orderId },
        },
      ]),
    "conflict",
    "forced_failure_committed",
  );
  expect(!(await rows.get("orders", orderId)), "partial_commit");
  expect(!(await rows.get("jobs", jobId)), "partial_commit");
}

async function checkConcurrentClaims(rows: RowStore, runTag: string): Promise<void> {
  const orders = createOrdersRepository({ store: rows, clock: CHECK_CLOCK });
  const jobs = createJobsRepository({ store: rows, clock: CHECK_CLOCK });

  for (let round = 1; round <= CONCURRENCY_ROUNDS; round += 1) {
    const { jobId } = await orders.createWithJob(
      buildSyntheticOrderInput(`syn-check-h09-${runTag}-${round}`),
    );
    const observed = await jobs.getById(jobId);
    expect(observed, `job_missing:round_${round}`);

    const claim = (leaseOwner: string) =>
      jobs.tryClaimJob(observed, { leaseOwner, leaseSeconds: 480, moveOrderToProcessing: true });
    const settled = await Promise.allSettled([claim("syn-check-a"), claim("syn-check-b")]);

    const winners = [];
    for (const result of settled) {
      // A losing claim must return null. Throwing would break a real Function run.
      if (result.status === "rejected") throw result.reason;
      if (result.value) winners.push(result.value.job);
    }
    expect(winners.length === 1, `winners_${winners.length}:round_${round}`);
    const winner = winners[0]!;

    expect((await claim("syn-check-stale")) === null, `stale_claim_accepted:round_${round}`);

    const checkpointInput = {
      job: winner,
      leaseOwner: winner.leaseOwner!,
      leaseSeconds: 480,
      checkpointJson: "{}",
    };
    const current = await jobs.checkpoint({ ...checkpointInput, stage: "checked" });
    try {
      await jobs.checkpoint({ ...checkpointInput, stage: "stale" });
      throw new CheckFailure(`stale_write_accepted:round_${round}`);
    } catch (error) {
      if (!isAppError(error) || error.code !== "lease_lost") throw error;
    }
    expect((await jobs.getById(jobId))?.stage === "checked", `stale_write_applied:round_${round}`);

    // A report job succeeds only with a report. This one has shown what it was made for.
    await rows.commit([
      { kind: "update", table: "jobs", rowId: current.$id, data: { status: "cancelled" } },
    ]);
  }
}

async function checkBoundedIncrement(rows: RowStore): Promise<void> {
  const usage = createUsageRepository(rows);
  const period = { periodStart: PAST, periodEnd: addSecondsIso(PAST, 60), unit: "count" as const };
  const counter = await usage.ensureCounter({
    ...period,
    metric: "synthetic_check",
    period: "limit",
    hardLimit: 5,
  });
  expect(counter.consumed === 0, "counter_already_changed");

  const markerKey = "synthetic_check:limit-marker";
  const markerId = rowIdFrom("ctr_", markerKey);
  expect(!(await rows.get("usage_counters", markerId)), "partial_commit");
  await expectStoreError(
    () =>
      rows.commit([
        {
          kind: "create",
          table: "usage_counters",
          rowId: markerId,
          data: {
            ...period,
            counterKey: markerKey,
            metric: "synthetic_check",
            hardLimit: 1,
            consumed: 0,
          },
        },
        {
          kind: "increment",
          table: "usage_counters",
          rowId: counter.$id,
          column: "consumed",
          by: counter.hardLimit + 1,
          max: counter.hardLimit,
        },
      ]),
    "limit",
    "over_limit_committed",
  );
  expect(!(await rows.get("usage_counters", markerId)), "partial_commit");
  expect((await usage.getById(counter.$id))?.consumed === 0, "counter_changed");
}

export async function runCheck(id: string, action: () => Promise<void>): Promise<CheckResult> {
  try {
    await action();
    return { id, status: "pass" };
  } catch (error) {
    if (error instanceof CheckFailure) return { id, status: "fail", reason: error.message };
    return { id, status: "fail", reason: "request_failed", errorCode: errorCodeOf(error) };
  }
}

export async function runHostedChecks(input: RunChecksInput): Promise<CheckResult[]> {
  const { rows, anonymous } = input;
  const runTag = (input.idSource ?? defaultIdSource).randomHex(8);

  const results: CheckResult[] = [await runCheck("H-05", () => checkUniqueness(rows))];
  if (anonymous) {
    results.push(await runCheck("H-06", () => checkOutsiderData(rows, anonymous)));
    results.push(await checkFunctionStarts("H-06-function-start", anonymous));
  } else {
    results.push({ id: "H-06", status: "fail", reason: "anonymous_client_unavailable" });
  }
  results.push(await runCheck("H-08", () => checkAtomicCreate(rows)));
  results.push(await runCheck("H-09", () => checkConcurrentClaims(rows, runTag)));
  results.push(await runCheck("H-10", () => checkBoundedIncrement(rows)));
  return results;
}

/** H-07. Writes nothing: every create attempt is one that could not be stored. */
export async function runSignedInUserCheck(
  rows: RowStore,
  user: UserProbe,
): Promise<CheckResult[]> {
  const result = await runCheck("H-07", async () => {
    // Refusals prove nothing unless the session works and the user is not an administrator.
    let identity;
    try {
      identity = await user.identity();
    } catch {
      throw new CheckFailure("session_not_valid");
    }
    expect(identity.userId, "session_not_valid");
    expect(!identity.teamIds.includes(ADMIN_TEAM.id), "user_is_admin");
    await checkOutsiderData(rows, user);
  });
  return result.status === "pass"
    ? [result, await checkFunctionStarts("H-07-function-start", user)]
    : [result];
}
