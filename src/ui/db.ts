import { PGlite } from "@electric-sql/pglite";
import type { Database } from "../core/db/migrate.ts";
import sql0001 from "../core/db/migrations/0001_initial.sql?raw";
import sql0002 from "../core/db/migrations/0002_local_scope.sql?raw";
import sql0003 from "../core/db/migrations/0003_recon_artifacts.sql?raw";
import sql0004 from "../core/db/migrations/0004_finding_reveal.sql?raw";
import sql0005 from "../core/db/migrations/0005_finding_triage.sql?raw";
import sql0006 from "../core/db/migrations/0006_finding_location.sql?raw";
import sql0007 from "../core/db/migrations/0007_workflow_state.sql?raw";
import sql0008 from "../core/db/migrations/0008_deep_evidence.sql?raw";
import sql0009 from "../core/db/migrations/0009_evidence_annotations.sql?raw";
import sql0010 from "../core/db/migrations/0010_form_behavior.sql?raw";
import sql0011 from "../core/db/migrations/0011_scan_inventories.sql?raw";
import sql0012 from "../core/db/migrations/0012_scan_kind.sql?raw";
import sql0013 from "../core/db/migrations/0013_ai_vault_and_modes.sql?raw";

const MIGRATIONS: readonly { version: number; name: string; sql: string }[] = [
  { version: 1, name: "0001_initial", sql: sql0001 },
  { version: 2, name: "0002_local_scope", sql: sql0002 },
  { version: 3, name: "0003_recon_artifacts", sql: sql0003 },
  { version: 4, name: "0004_finding_reveal", sql: sql0004 },
  { version: 5, name: "0005_finding_triage", sql: sql0005 },
  { version: 6, name: "0006_finding_location", sql: sql0006 },
  { version: 7, name: "0007_workflow_state", sql: sql0007 },
  { version: 8, name: "0008_deep_evidence", sql: sql0008 },
  { version: 9, name: "0009_evidence_annotations", sql: sql0009 },
  { version: 10, name: "0010_form_behavior", sql: sql0010 },
  { version: 11, name: "0011_scan_inventories", sql: sql0011 },
  { version: 12, name: "0012_scan_kind", sql: sql0012 },
  { version: 13, name: "0013_ai_vault_and_modes", sql: sql0013 },
];

let databasePromise: Promise<Database> | null = null;
let recoveryWarning: string | null = null;

export function getDatabaseRecoveryWarning(): string | null {
  return recoveryWarning;
}

async function openDatabase(): Promise<Database> {
  const db = new PGlite("idb://mapper");
  const database: Database = {
    query: (sql, params) => db.query(sql, params as unknown[]),
    exec: (sql) => db.exec(sql) as unknown as Promise<void>,
    transaction: <T>(callback: (tx: Database) => Promise<T>) =>
      db.transaction(async (tx) => {
        const adapted: Database = {
          query: (sql, params) => tx.query(sql, params as unknown[]),
          exec: (sql) => tx.exec(sql) as unknown as Promise<void>,
          transaction: (cb) => cb(adapted),
          close: () => Promise.resolve(),
        };
        return callback(adapted);
      }) as Promise<T>,
    close: () => db.close(),
  };

  await database.exec(`
    create table if not exists schema_migration (
      version integer primary key,
      name text not null,
      applied_at timestamptz not null default now()
    )
  `);

  const rows = await database.query<{ version: number }>("select version from schema_migration");
  const applied = new Set(rows.rows.map((row) => row.version));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue;
    }
    await database.transaction(async (tx) => {
      await tx.exec(migration.sql);
      await tx.query("insert into schema_migration (version, name) values ($1, $2)", [
        migration.version,
        migration.name,
      ]);
    });
  }

  return database;
}

export function getDatabase(): Promise<Database> {
  if (databasePromise === null) {
    databasePromise = openDatabase().catch((error) => {
      const detail = error instanceof Error ? error.message : String(error);
      recoveryWarning = `Mapper could not open the embedded database. Keep existing data for salvage before resetting. Detail: ${detail}`;
      throw error;
    });
  }
  return databasePromise;
}
