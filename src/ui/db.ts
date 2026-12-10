import { PGlite } from "@electric-sql/pglite";
import type { Database } from "../core/db/migrate.ts";
import sql0001 from "../core/db/migrations/0001_initial.sql?raw";
import sql0002 from "../core/db/migrations/0002_local_scope.sql?raw";
import sql0003 from "../core/db/migrations/0003_recon_artifacts.sql?raw";

const MIGRATIONS: readonly { version: number; name: string; sql: string }[] = [
  { version: 1, name: "0001_initial", sql: sql0001 },
  { version: 2, name: "0002_local_scope", sql: sql0002 },
  { version: 3, name: "0003_recon_artifacts", sql: sql0003 },
];

let databasePromise: Promise<Database> | null = null;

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
    databasePromise = openDatabase();
  }
  return databasePromise;
}
