/**
 * Embedded database (Section 11).
 *
 * Mapper uses PGlite: PostgreSQL as a library, with no separate server.
 * First run creates the data directory, applies migrations and returns a
 * handle. A later run skips the migrations that are already applied.
 */

import { PGlite } from "@electric-sql/pglite";

import { runMigrations, schemaVersion, type Database } from "./migrate.ts";

export interface OpenDatabaseOptions {
  /** Folder for the database. Leave out for an in-memory database (tests). */
  dataDir?: string;
}

export interface OpenDatabase {
  db: Database;
  dataDir: string | null;
  migrationsApplied: number[];
  schemaVersion: number;
}

export async function openDatabase(options: OpenDatabaseOptions = {}): Promise<OpenDatabase> {
  const client = new PGlite(options.dataDir);
  await client.waitReady;

  const db = client as unknown as Database;
  const migrationsApplied = await runMigrations(db);
  const version = await schemaVersion(db);

  return {
    db,
    dataDir: options.dataDir ?? null,
    migrationsApplied,
    schemaVersion: version,
  };
}

export { runMigrations, schemaVersion, MIGRATIONS, type Database, type Migration } from "./migrate.ts";

export {
  openDatabaseWithRecovery,
  type RecoveryAction,
  type RecoveryResult,
} from "./recover.ts";

export {
  loadSessionArtifacts,
  saveArtifacts,
  type SavedArtifacts,
  type SessionArtifacts,
  type StoredComponent,
  type StoredFinding,
  type StoredResource,
  type StoredRoute,
} from "./artifactRepository.ts";

export {
  compareSessionSnapshots,
  diffSnapshots,
  saveArtifactSnapshot,
  type SnapshotArtifactSet,
  type SnapshotDiff,
  type SnapshotRow as ArtifactSnapshotRow,
} from "./history.ts";

export {
  createProject,
  createSnapshot,
  createTarget,
  exportSessionScope,
  finishSession,
  getSession,
  getTarget,
  importSessionScope,
  listScopeDecisions,
  recordScopeDecision,
  setSessionRendering,
  setTargetScope,
  startSession,
  type CreateTargetInput,
  type ProjectRow,
  type ScopeDecisionRow,
  type SessionRow,
  type SessionScopeExport,
  type SnapshotRow,
  type StartSessionOptions,
  type TargetRow,
} from "./scopeRepository.ts";
