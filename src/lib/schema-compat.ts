import { REQUIRED_MIGRATIONS } from "./schema-manifest";

// Only these columns are granted to synyp_runtime (ops/postgres/runtime-grants.sql).
// Never select logs or checksum from application code.
export const MIGRATION_STATUS_SQL =
  'SELECT "migration_name", "finished_at", "rolled_back_at" FROM "_prisma_migrations"';

export type MigrationRow = {
  migration_name: string;
  finished_at: Date | string | null;
  rolled_back_at: Date | string | null;
};

export type SchemaReport = {
  compatible: boolean;
  /** Required by this build but not successfully applied. */
  missing: string[];
  /** Started but neither finished nor rolled back; Prisma refuses further deploys. */
  failed: string[];
  /** Successfully applied but unknown to this build: the database is newer or foreign. */
  unexpected: string[];
};

const present = (value: unknown) => value !== null && value !== undefined;

/**
 * Compares migration identifiers and states, not their count: every required migration
 * must be finished and not rolled back, nothing may be half-applied, and the database
 * must not contain applied migrations this build does not know.
 */
export function evaluateSchema(
  rows: readonly MigrationRow[],
  required: readonly string[] = REQUIRED_MIGRATIONS,
): SchemaReport {
  const applied = new Set<string>();
  const failed = new Set<string>();
  for (const row of rows) {
    if (present(row.rolled_back_at)) continue;
    if (present(row.finished_at)) applied.add(row.migration_name);
    else failed.add(row.migration_name);
  }
  const known = new Set(required);
  const missing = required.filter((name) => !applied.has(name));
  const unexpected = [...applied].filter((name) => !known.has(name)).sort();
  const failedNames = [...failed].sort();
  return {
    compatible: !missing.length && !failedNames.length && !unexpected.length,
    missing,
    failed: failedNames,
    unexpected,
  };
}

/** Operator-facing summary. Contains migration names only, never SQL or credentials. */
export function describeSchemaReport(report: SchemaReport) {
  if (report.compatible) return "схема совместима";
  return [
    report.missing.length && `не применены: ${report.missing.join(", ")}`,
    report.failed.length &&
      `незавершённые (без отката): ${report.failed.join(", ")}`,
    report.unexpected.length &&
      `неизвестные этой версии: ${report.unexpected.join(", ")}`,
  ]
    .filter(Boolean)
    .join("; ");
}
