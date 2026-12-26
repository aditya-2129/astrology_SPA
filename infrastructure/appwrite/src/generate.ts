import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { AppError, canonicalJson, digestCanonical } from "@arthaveda/core";
import {
  DATABASE_ID,
  DATABASE_NAME,
  getTableDefinition,
  type BucketDefinition,
  type TeamDefinition,
} from "@arthaveda/database";
import { PRIVATE_FILES_BUCKET } from "./resources/bucket.ts";
import { ADMIN_TEAM, toTeamDefinition } from "./resources/team.ts";
import type { MigrationSnapshot } from "./plan.ts";

export const DEFAULT_MIGRATIONS_DIR = resolve(import.meta.dirname, "../migrations");

export interface ExtraResourceSnapshots {
  readonly bucket?: BucketDefinition;
  readonly team?: TeamDefinition;
}

export function buildPhase02Snapshots(
  extra: ExtraResourceSnapshots = {
    bucket: PRIVATE_FILES_BUCKET,
    team: toTeamDefinition(ADMIN_TEAM),
  },
): MigrationSnapshot[] {
  const snapshots: MigrationSnapshot[] = [
    {
      id: "0001-bootstrap",
      order: 1,
      requires: [],
      database: { id: DATABASE_ID, name: DATABASE_NAME, enabled: true },
      tables: [getTableDefinition("settings")],
    },
    {
      id: "0002-catalogue",
      order: 2,
      requires: ["0001-bootstrap"],
      tables: [getTableDefinition("products"), getTableDefinition("product_versions")],
    },
    {
      id: "0003-operations",
      order: 3,
      requires: ["0002-catalogue"],
      tables: [getTableDefinition("orders"), getTableDefinition("jobs")],
    },
    {
      id: "0004-access-usage",
      order: 4,
      requires: ["0003-operations"],
      tables: [getTableDefinition("access_tokens"), getTableDefinition("usage_counters")],
    },
  ];
  if (extra.bucket || extra.team) {
    snapshots.push({
      id: "0005-storage-teams",
      order: 5,
      requires: ["0001-bootstrap"],
      ...(extra.bucket ? { bucket: extra.bucket } : {}),
      ...(extra.team ? { team: extra.team } : {}),
    });
  }
  return snapshots;
}

export function buildMigrationSnapshots(extra?: ExtraResourceSnapshots): MigrationSnapshot[] {
  const earlier = buildPhase02Snapshots(extra);
  return [
    ...earlier,
    {
      id: "0006-configuration",
      order: earlier.length + 1,
      requires: ["0001-bootstrap"],
      tables: [
        getTableDefinition("feature_flags"),
        getTableDefinition("languages"),
        getTableDefinition("service_providers"),
      ],
    },
    {
      id: "0007-audit",
      order: earlier.length + 2,
      requires: ["0001-bootstrap"],
      tables: [getTableDefinition("audit_logs")],
    },
    {
      id: "0008-customers",
      order: earlier.length + 3,
      requires: ["0003-operations", "0006-configuration"],
      tables: [
        getTableDefinition("customers"),
        getTableDefinition("birth_profiles"),
        getTableDefinition("consents"),
      ],
    },
    {
      id: "0009-customer-accounts",
      order: earlier.length + 4,
      requires: ["0008-customers"],
      tables: [
        getTableDefinition("signin_challenges"),
        getTableDefinition("customer_access"),
        getTableDefinition("account_orders"),
      ],
    },
    {
      id: "0010-astrology-provider",
      order: earlier.length + 5,
      requires: ["0003-operations", "0004-access-usage", "0006-configuration"],
      tables: [
        getTableDefinition("astrology_endpoints"),
        getTableDefinition("calculation_plans"),
        getTableDefinition("calculation_cache"),
        getTableDefinition("provider_usage"),
      ],
    },
    {
      id: "0011-content",
      order: earlier.length + 6,
      requires: ["0001-bootstrap", "0006-configuration"],
      tables: [getTableDefinition("interpretation_rules"), getTableDefinition("knowledge_library")],
    },
    {
      id: "0012-reports",
      order: earlier.length + 7,
      requires: ["0003-operations", "0010-astrology-provider", "0011-content"],
      tables: [
        getTableDefinition("form_definitions"),
        getTableDefinition("report_definitions"),
        getTableDefinition("reports"),
        getTableDefinition("report_reviews"),
      ],
    },
    {
      id: "0013-pdf-templates",
      order: earlier.length + 8,
      requires: ["0012-reports"],
      tables: [getTableDefinition("pdf_templates")],
    },
    {
      id: "0014-pages",
      order: earlier.length + 9,
      requires: ["0002-catalogue", "0006-configuration"],
      tables: [getTableDefinition("product_categories"), getTableDefinition("page_content")],
    },
  ];
}

export interface GenerateResult {
  readonly written: readonly string[];
  readonly unchanged: readonly string[];
  readonly checksums: Record<string, string>;
}

export function generateMigrationSnapshots(
  dir: string = DEFAULT_MIGRATIONS_DIR,
  extra: ExtraResourceSnapshots = {
    bucket: PRIVATE_FILES_BUCKET,
    team: toTeamDefinition(ADMIN_TEAM),
  },
): GenerateResult {
  mkdirSync(dir, { recursive: true });
  const snapshots = buildMigrationSnapshots(extra);
  const checksumPath = join(dir, "checksums.json");
  const existingChecksums: Record<string, string> = existsSync(checksumPath)
    ? (JSON.parse(readFileSync(checksumPath, "utf8")) as Record<string, string>)
    : {};

  const written: string[] = [];
  const unchanged: string[] = [];
  const nextChecksums: Record<string, string> = { ...existingChecksums };

  for (const snap of snapshots) {
    const filePath = join(dir, `${snap.id}.json`);
    const content = `${JSON.stringify(snap, null, 2)}\n`;
    const hash = digestCanonical(snap);

    if (existsSync(filePath)) {
      const existing = JSON.parse(readFileSync(filePath, "utf8")) as MigrationSnapshot;
      if (canonicalJson(existing) !== canonicalJson(snap)) {
        throw new AppError(
          "migration_invalid",
          `Refusing to overwrite existing migration snapshot "${snap.id}"`,
        );
      }
      if (existingChecksums[snap.id] && existingChecksums[snap.id] !== hash) {
        throw new AppError(
          "migration_invalid",
          `Existing checksum mismatch for snapshot "${snap.id}"`,
        );
      }
      unchanged.push(snap.id);
    } else {
      writeFileSync(filePath, content, "utf8");
      written.push(snap.id);
    }
    nextChecksums[snap.id] = hash;
  }

  const sortedChecksums: Record<string, string> = {};
  for (const key of Object.keys(nextChecksums).sort()) {
    sortedChecksums[key] = nextChecksums[key]!;
  }
  writeFileSync(checksumPath, `${JSON.stringify(sortedChecksums, null, 2)}\n`, "utf8");
  return { written, unchanged, checksums: sortedChecksums };
}

export function loadMigrationsFromDir(dir: string = DEFAULT_MIGRATIONS_DIR): {
  migrations: MigrationSnapshot[];
  checksums: Record<string, string>;
} {
  const checksumPath = join(dir, "checksums.json");
  if (!existsSync(checksumPath)) {
    throw new AppError("migration_invalid", "Missing migrations/checksums.json");
  }
  const checksums = JSON.parse(readFileSync(checksumPath, "utf8")) as Record<string, string>;
  const migrations: MigrationSnapshot[] = [];
  for (const id of Object.keys(checksums).sort()) {
    const filePath = join(dir, `${id}.json`);
    if (!existsSync(filePath)) {
      throw new AppError("migration_invalid", `Missing migration snapshot "${id}.json"`);
    }
    migrations.push(JSON.parse(readFileSync(filePath, "utf8")) as MigrationSnapshot);
  }
  return { migrations, checksums };
}
