/** Unit tests for the customer-safe order progress projection (Phase 15 section 6). */
import { describe, expect, it } from "vitest";
import { personalEndDate } from "@arthaveda/core";
import { reportRowId, type JobRecord, type OrderRecord } from "@arthaveda/database";
import { projectOrderProgress } from "../../packages/checkout/src/services/order-progress.ts";

const NOW = "2026-12-26T12:00:00.000Z";
const EXPIRES = "2027-01-25T12:00:00.000Z";
const ORDER_ID = `ord_${"a".repeat(32)}`;
const OTHER_ORDER_ID = `ord_${"b".repeat(32)}`;

function makeOrder(over: Partial<OrderRecord> = {}): OrderRecord {
  return {
    $id: ORDER_ID,
    orderNumber: "AV-S-000000000001",
    idempotencyHash: "0".repeat(64),
    requestHash: "0".repeat(64),
    status: "queued",
    productId: "prd_1",
    productVersionId: "pvr_1",
    languageCode: "en",
    priceMinor: 0,
    currency: "INR",
    snapshotJson: "{}",
    snapshotChecksum: "0".repeat(64),
    isSynthetic: true,
    placedAt: "2026-12-26T11:55:00.000Z",
    rev: 0,
    ...over,
  };
}

function makeJob(over: Partial<JobRecord> = {}): JobRecord {
  return {
    $id: `job_${"c".repeat(32)}`,
    jobKey: `${ORDER_ID}:synthetic_report:1`,
    orderId: ORDER_ID,
    queue: "report",
    kind: "synthetic_report",
    status: "queued",
    stage: "start",
    attempt: 0,
    maxAttempts: 5,
    nextActionAt: NOW,
    leaseOwner: "rep_secret_worker",
    pendingOperation: "astro_secret_op",
    lastErrorCode: "provider_secret_timeout",
    lastErrorClass: "transient",
    checkpointJson: '{"profile":"secret"}',
    isSynthetic: true,
    rev: 1,
    ...over,
  };
}

describe("projectOrderProgress", () => {
  it("allows owner cancel only while both order and report job are queued", () => {
    const queued = projectOrderProgress({
      order: makeOrder({ status: "queued" }),
      jobs: [makeJob({ status: "queued" })],
      access: "owner",
      expiresAt: EXPIRES,
      nowIso: NOW,
      pdfAvailable: false,
    });
    expect(queued).toEqual({
      stage: "queued",
      retryAfterSeconds: null,
      pdfAvailable: false,
      canRefreshAutomatically: true,
      access: "owner",
      allowedActions: ["forget", "cancel", "transfer"],
      expiresAt: EXPIRES,
    });

    // Worker won the claim while order row still looked queued.
    const claimed = projectOrderProgress({
      order: makeOrder({ status: "queued" }),
      jobs: [makeJob({ status: "leased" })],
      access: "owner",
      expiresAt: EXPIRES,
      nowIso: NOW,
      pdfAvailable: false,
    });
    expect(claimed.stage).toBe("processing");
    expect(claimed.allowedActions).not.toContain("cancel");
  });

  it("distinguishes PDF rendering from calculation even though both use synthetic_report", () => {
    const reportId = reportRowId(ORDER_ID, 1);
    const pdfRetry = projectOrderProgress({
      order: makeOrder({ status: "report_ready", currentReportId: reportId }),
      jobs: [
        makeJob({
          jobKey: `${ORDER_ID}:synthetic_report:1`,
          status: "succeeded",
          rev: 5,
        }),
        makeJob({
          $id: `job_${"d".repeat(32)}`,
          jobKey: `${ORDER_ID}:pdf:1`,
          status: "retry_wait",
          nextActionAt: "2026-12-26T12:02:30.000Z",
          rev: 2,
        }),
      ],
      access: "owner",
      expiresAt: EXPIRES,
      nowIso: NOW,
      pdfAvailable: false,
    });
    expect(pdfRetry.stage).toBe("retry_scheduled");
    expect(pdfRetry.retryAfterSeconds).toBe(150);
    expect(pdfRetry.canRefreshAutomatically).toBe(true);

    // A newer remade PDF job (:pdf.2:1) supersedes the earlier :pdf:1 job.
    const remadePdf = projectOrderProgress({
      order: makeOrder({ status: "report_ready", currentReportId: reportId }),
      jobs: [
        makeJob({
          jobKey: `${ORDER_ID}:pdf:1`,
          status: "review_hold",
          rev: 3,
        }),
        makeJob({
          $id: `job_${"e".repeat(32)}`,
          jobKey: `${ORDER_ID}:pdf.2:1`,
          status: "leased",
          rev: 1,
        }),
      ],
      access: "owner",
      expiresAt: EXPIRES,
      nowIso: NOW,
      pdfAvailable: false,
    });
    expect(remadePdf.stage).toBe("rendering");
    expect(remadePdf.canRefreshAutomatically).toBe(true);
  });

  it("verifies the current revision and ignores jobs belonging to other orders or old revisions", () => {
    const currentReportId = reportRowId(ORDER_ID, 2);
    const result = projectOrderProgress({
      order: makeOrder({ status: "report_ready", currentReportId }),
      jobs: [
        makeJob({
          jobKey: `${ORDER_ID}:pdf:1`,
          status: "review_hold",
          rev: 9,
        }),
        makeJob({
          $id: `job_${"d".repeat(32)}`,
          jobKey: `${ORDER_ID}:pdf:2`,
          status: "queued",
          rev: 1,
        }),
        makeJob({
          $id: `job_${"f".repeat(32)}`,
          orderId: OTHER_ORDER_ID,
          jobKey: `${OTHER_ORDER_ID}:pdf:2`,
          status: "retry_wait",
          nextActionAt: "2026-12-26T12:10:00.000Z",
          rev: 99,
        }),
      ],
      access: "owner",
      expiresAt: EXPIRES,
      nowIso: NOW,
      pdfAvailable: false,
    });
    expect(result.stage).toBe("rendering");
    expect(result.retryAfterSeconds).toBeNull();
  });

  it("clamps server retry backoff and stops auto-refresh on review_hold, completed, failed, cancelled and expired", () => {
    const capped = projectOrderProgress({
      order: makeOrder({ status: "processing" }),
      jobs: [
        makeJob({
          status: "retry_wait",
          nextActionAt: "2026-12-26T18:00:00.000Z",
        }),
      ],
      access: "owner",
      expiresAt: EXPIRES,
      nowIso: NOW,
      pdfAvailable: false,
    });
    expect(capped.stage).toBe("retry_scheduled");
    expect(capped.retryAfterSeconds).toBe(3_600);

    const overdue = projectOrderProgress({
      order: makeOrder({ status: "processing" }),
      jobs: [makeJob({ status: "retry_wait", nextActionAt: "2026-12-26T11:59:00.000Z" })],
      access: "owner",
      expiresAt: EXPIRES,
      nowIso: NOW,
      pdfAvailable: false,
    });
    expect(overdue.stage).toBe("retry_scheduled");
    expect(overdue.retryAfterSeconds).toBeNull();

    for (const status of ["review_hold", "failed", "cancelled"] as const) {
      const projection = projectOrderProgress({
        order: makeOrder({ status }),
        jobs: [makeJob()],
        access: "owner",
        expiresAt: EXPIRES,
        nowIso: NOW,
        pdfAvailable: false,
      });
      expect(projection.stage).toBe(status);
      expect(projection.canRefreshAutomatically).toBe(false);
      expect(projection.allowedActions).not.toContain("read_report");
      expect(projection.allowedActions).not.toContain("download_pdf");
      if (status === "cancelled") {
        expect(projection.allowedActions).not.toContain("transfer");
      }
    }

    const reportId = reportRowId(ORDER_ID, 1);
    const closedAt = "2026-12-26T12:00:00.000Z";
    const expiredAt = personalEndDate(closedAt, "2026-12-26T11:55:00.000Z");
    const expired = projectOrderProgress({
      order: makeOrder({ status: "completed", currentReportId: reportId, closedAt }),
      jobs: [makeJob({ status: "succeeded" })],
      access: "owner",
      expiresAt: EXPIRES,
      nowIso: expiredAt,
      pdfAvailable: true,
    });
    expect(expired.stage).toBe("expired");
    expect(expired.pdfAvailable).toBe(false);
    expect(expired.canRefreshAutomatically).toBe(false);
    expect(expired.allowedActions).toEqual(["forget"]);
  });

  it("restricts read-only second-device viewers and never leaks internal job fields", () => {
    const reportId = reportRowId(ORDER_ID, 1);
    const completed = projectOrderProgress({
      order: makeOrder({
        status: "completed",
        currentReportId: reportId,
        closedAt: NOW,
        failureCode: "internal_review_secret",
      }),
      jobs: [makeJob({ status: "succeeded" })],
      access: "read_only",
      expiresAt: "2026-12-27T12:00:00.000Z",
      nowIso: NOW,
      pdfAvailable: false,
    });
    expect(completed.stage).toBe("completed");
    expect(completed.pdfAvailable).toBe(false);
    expect(completed.allowedActions).toEqual(["clear_device", "read_report"]);
    expect(completed.allowedActions).not.toContain("cancel");
    expect(completed.allowedActions).not.toContain("forget");
    expect(completed.allowedActions).not.toContain("transfer");

    const serialized = JSON.stringify(completed);
    expect(serialized).not.toMatch(
      /job_|synthetic_report|rep_secret_worker|astro_secret_op|provider_secret_timeout|internal_review_secret|checkpoint|profile/,
    );
  });
});
