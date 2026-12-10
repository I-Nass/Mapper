/**
 * Database recovery (Section 11.4, Phase 10).
 *
 * Mapper tries the normal open first. If the data directory cannot be opened,
 * the caller gets a warning and a choice: keep the folder for salvage, or start
 * with a new folder. Mapper never deletes the old folder.
 */

import type { OpenDatabase, OpenDatabaseOptions } from "./index.ts";

export type RecoveryAction = "opened" | "salvage" | "fresh";

export interface RecoveryResult {
  action: RecoveryAction;
  database: OpenDatabase | null;
  message: string;
}

export async function openDatabaseWithRecovery(
  options: OpenDatabaseOptions = {},
): Promise<RecoveryResult> {
  try {
    const { openDatabase } = await import("./index.ts");
    return {
      action: "opened",
      database: await openDatabase(options),
      message: "The database opened normally.",
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      action: "salvage",
      database: null,
      message: `Mapper could not open the database. Keep the data folder for salvage before you start a new one. Detail: ${detail}`,
    };
  }
}
