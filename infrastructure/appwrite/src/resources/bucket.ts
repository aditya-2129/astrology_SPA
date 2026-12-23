import type { BucketDefinition } from "@arthaveda/database";

export const PRIVATE_FILES_BUCKET: BucketDefinition = {
  id: "private-files",
  name: "Private files",
  permissions: [],
  fileSecurity: false,
  enabled: true,
  maximumFileSize: 10_485_760,
  allowedFileExtensions: ["pdf", "json", "svg"],
  compression: "none",
  encryption: true,
  antivirus: true,
  transformations: false,
};

export function validateBucketDefinition(bucket: BucketDefinition): string[] {
  const issues: string[] = [];
  if (bucket.permissions.length !== 0) {
    issues.push(`Bucket "${bucket.id}" permissions must be empty`);
  }
  if (bucket.fileSecurity !== false) {
    issues.push(`Bucket "${bucket.id}" fileSecurity must be false`);
  }
  if (!bucket.enabled) {
    issues.push(`Bucket "${bucket.id}" must be enabled`);
  }
  if (!bucket.encryption) {
    issues.push(`Bucket "${bucket.id}" encryption must be enabled`);
  }
  if (!bucket.antivirus) {
    issues.push(`Bucket "${bucket.id}" antivirus must be enabled`);
  }
  if (bucket.transformations) {
    issues.push(`Bucket "${bucket.id}" transformations must be disabled`);
  }
  return issues;
}
