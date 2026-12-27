import type { Database } from "./migrate.ts";

export interface StoredEvidenceAnnotation { evidence_id: string; note: string; updated_at: string | Date }

export async function listEvidenceAnnotations(db: Database, sessionId: string): Promise<StoredEvidenceAnnotation[]> {
  const result = await db.query<StoredEvidenceAnnotation>(
    "select evidence_id, note, updated_at from evidence_annotation where session_id = $1 order by evidence_id",
    [sessionId],
  );
  return result.rows;
}

export async function getEvidenceAnnotation(db: Database, sessionId: string, evidenceId: string): Promise<string | null> {
  const result = await db.query<{ note: string }>(
    "select note from evidence_annotation where session_id = $1 and evidence_id = $2",
    [sessionId, evidenceId],
  );
  return result.rows[0]?.note ?? null;
}

export async function saveEvidenceAnnotation(db: Database, sessionId: string, evidenceId: string, note: string): Promise<void> {
  const trimmed = note.trim();
  if (trimmed.length > 4000) throw new Error("Evidence annotations are limited to 4,000 characters.");
  if (trimmed === "") {
    await db.query("delete from evidence_annotation where session_id = $1 and evidence_id = $2", [sessionId, evidenceId]);
    return;
  }
  await db.query(
    `insert into evidence_annotation (session_id, evidence_id, note)
     values ($1, $2, $3)
     on conflict (session_id, evidence_id) do update set note = excluded.note, updated_at = now()`,
    [sessionId, evidenceId, trimmed],
  );
}
