import { useEffect, useId, useRef, useState } from "react";

import {
  AUTHORIZATION_LABEL,
  MIN_REASON_LENGTH,
  SCOPE_RISK_SENTENCE,
  normalizeReason,
  validateScopeDialog,
  type ScopeDialogValues,
} from "../scopeForm.ts";

interface ScopeDialogProps {
  targetUrl: string;
  initialReason: string;
  initialAuthorized: boolean;
  onCancel: () => void;
  onConfirm: (values: { reason: string; authorized: boolean }) => void;
}

/**
 * The reason dialog (Section 25.5).
 * It shows the risk sentence, a required reason and a confirmation checkbox.
 */
export function ScopeDialog({
  targetUrl,
  initialReason,
  initialAuthorized,
  onCancel,
  onConfirm,
}: ScopeDialogProps) {
  const [reason, setReason] = useState(initialReason);
  const [authorized, setAuthorized] = useState(initialAuthorized);
  const [submitted, setSubmitted] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const reasonErrorId = useId();
  const authorizeErrorId = useId();

  useEffect(() => {
    reasonRef.current?.focus();
  }, []);

  const values: ScopeDialogValues = { reason, authorized };
  const errors = validateScopeDialog(values);
  const showErrors = submitted;
  const remaining = MIN_REASON_LENGTH - normalizeReason(reason).length;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length > 0) {
      reasonRef.current?.focus();
      return;
    }
    onConfirm({ reason: normalizeReason(reason), authorized: true });
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      onCancel();
    }
  }

  return (
    <div className="dialog-backdrop">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onKeyDown={handleKeyDown}
      >
        <h2 id={titleId}>Turn on local and private scope</h2>
        <p id={descriptionId} className="dialog-risk">
          {SCOPE_RISK_SENTENCE}
        </p>
        <p className="dialog-target">
          Target: <strong>{targetUrl.trim() === "" ? "(empty)" : targetUrl.trim()}</strong>
        </p>

        <form onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="scope-reason">Reason for this target</label>
            <p className="field-hint">
              Mapper keeps this text in the session and in the report. At least {MIN_REASON_LENGTH}{" "}
              characters.
            </p>
            <textarea
              id="scope-reason"
              ref={reasonRef}
              value={reason}
              rows={3}
              onChange={(event) => setReason(event.target.value)}
              aria-invalid={showErrors && errors.reason !== undefined}
              aria-describedby={
                showErrors && errors.reason !== undefined ? `${reasonErrorId} field-hint-scope` : "field-hint-scope"
              }
              placeholder="For example: Home lab server, owner authorized."
            />
            <p className="field-hint" id="field-hint-scope">
              {remaining > 0 ? `${remaining} more character${remaining === 1 ? "" : "s"} needed.` : "Reason length is acceptable."}
            </p>
            {showErrors && errors.reason !== undefined ? (
              <p className="field-error" id={reasonErrorId} role="alert">
                {errors.reason}
              </p>
            ) : null}
          </div>

          <div className="field field-check">
            <input
              id="scope-authorization"
              type="checkbox"
              checked={authorized}
              onChange={(event) => setAuthorized(event.target.checked)}
              aria-invalid={showErrors && errors.authorized !== undefined}
              aria-describedby={showErrors && errors.authorized !== undefined ? authorizeErrorId : undefined}
            />
            <label htmlFor="scope-authorization">{AUTHORIZATION_LABEL}</label>
            {showErrors && errors.authorized !== undefined ? (
              <p className="field-error" id={authorizeErrorId} role="alert">
                {errors.authorized}
              </p>
            ) : null}
          </div>

          <div className="dialog-actions">
            <button type="button" className="button button-secondary" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="button button-primary">
              Turn on local scope
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
