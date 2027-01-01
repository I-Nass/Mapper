/**
 * Migration runner (Section 11.4).
 *
 * Migrations run in order, one transaction each. A migration that is already
 * applied is skipped, so a restart is safe.
 */

import { readFileSync } from "node:fs";

/** The small part of PGlite that Mapper uses. Keeps the code testable. */
export interface Database {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<void>;
  transaction<T>(callback: (tx: Database) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

const FILES: readonly string[] = [
  "0001_initial.sql",
  "0002_local_scope.sql",
  "0003_recon_artifacts.sql",
  "0004_finding_reveal.sql",
  "0005_finding_triage.sql",
  "0006_finding_location.sql",
  "0007_workflow_state.sql",
  "0008_deep_evidence.sql",
  "0009_evidence_annotations.sql",
  "0010_form_behavior.sql",
  "0011_scan_inventories.sql",
  "0012_scan_kind.sql",
  "0013_ai_vault_and_modes.sql",
];

export const MIGRATIONS: readonly Migration[] = FILES.map((file, index) => ({
  version: index + 1,
  name: file.replace(/\.sql$/, ""),
  sql: readFileSync(new URL(`./migrations/${file}`, import.meta.url), "utf8"),
}));

export async function ensureMigrationTable(db: Database): Promise<void> {
  await db.exec(`
    create table if not exists schema_migration (
      version integer primary key,
      name text not null,
      applied_at timestamptz not null default now()
    )
  `);
}

/** Apply every migration that the database does not have yet. */
export async function runMigrations(db: Database): Promise<number[]> {
  await ensureMigrationTable(db);

  const rows = await db.query<{ version: number }>("select version from schema_migration");
  const applied = new Set(rows.rows.map((row) => row.version));
  const ran: number[] = [];

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue;
    }

    await db.transaction(async (tx) => {
      await tx.exec(migration.sql);
      await tx.query("insert into schema_migration (version, name) values ($1, $2)", [
        migration.version,
        migration.name,
      ]);
    });

    ran.push(migration.version);
  }

  return ran;
}

export async function schemaVersion(db: Database): Promise<number> {
  const result = await db.query<{ version: number | null }>("select max(version) as version from schema_migration");
  return result.rows[0]?.version ?? 0;
}
