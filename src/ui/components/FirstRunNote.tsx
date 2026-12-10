import { FIRST_RUN_NOTE } from "../helpContent.ts";

interface FirstRunNoteProps {
  onDismiss: () => void;
  onOpenHelp: () => void;
}

export function FirstRunNote({ onDismiss, onOpenHelp }: FirstRunNoteProps) {
  return (
    <div className="first-run" role="note" aria-labelledby="first-run-title">
      <div>
        <strong id="first-run-title">Before you start</strong>
        <p>{FIRST_RUN_NOTE}</p>
      </div>
      <div className="first-run-actions">
        <button type="button" className="button button-secondary" onClick={onOpenHelp}>
          Open help
        </button>
        <button type="button" className="link-button" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    </div>
  );
}
