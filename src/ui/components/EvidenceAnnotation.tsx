import { useEffect, useState } from "react";

import { getEvidenceAnnotation, saveEvidenceAnnotation } from "../../core/db/evidenceAnnotations.ts";
import { getDatabase } from "../db.ts";

export function EvidenceAnnotation({ sessionId, evidenceId }: { sessionId?: string | null; evidenceId: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !sessionId) return;
    let active = true;
    setLoading(true);
    void getDatabase().then((db) => getEvidenceAnnotation(db, sessionId, evidenceId)).then((stored) => {
      if (active) setNote(stored ?? "");
    }).catch(() => {
      if (active) setStatus("Could not load this annotation.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [open, sessionId, evidenceId]);

  async function save(): Promise<void> {
    if (!sessionId) return;
    setStatus("Saving…");
    try {
      const db = await getDatabase();
      await saveEvidenceAnnotation(db, sessionId, evidenceId, note);
      setStatus(note.trim() ? "Annotation saved" : "Annotation removed");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not save this annotation.");
    }
  }

  return <div className="evidence-annotation"><button type="button" className="button button-secondary button-compact" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{open ? "Close annotation" : "Annotate evidence"}</button>{open ? <div className="evidence-annotation-editor"><label>Analyst annotation<textarea aria-label={`Annotation for ${evidenceId}`} maxLength={4000} rows={3} value={note} disabled={loading || !sessionId} onChange={(event) => setNote(event.target.value)} placeholder="Record context, validation notes, or follow-up…" /></label><div className="form-actions"><button type="button" className="button button-primary button-compact" disabled={loading || !sessionId} onClick={() => void save()}>Save annotation</button><span className="panel-note" role="status">{!sessionId ? "Available after this scan is saved locally." : status}</span></div></div> : null}</div>;
}
