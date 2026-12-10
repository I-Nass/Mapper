import { useState } from "react";

import {
  TOGGLE_LABEL,
  blockedTargetMessage,
  classifyInput,
  evaluateFormTarget,
} from "../scopeForm.ts";
import { sessionFromRecord, type SessionView } from "../session.ts";
import { ScopeDialog } from "./ScopeDialog.tsx";

interface TargetFormProps {
  onStart: (session: SessionView) => void;
}

/** New Reconnaissance form (Section 25.5). */
export function TargetForm({ onStart }: TargetFormProps) {
  const [url, setUrl] = useState("");
  const [localScope, setLocalScope] = useState(false);
  const [reason, setReason] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [enabledAt, setEnabledAt] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);

  const classification = classifyInput(url);

  function handleToggle(next: boolean) {
    setBlocked(null);
    if (next) {
      setDialogOpen(true);
      return;
    }
    setLocalScope(false);
    setEnabledAt(null);
  }

  function handleConfirm(values: { reason: string; authorized: boolean }) {
    setReason(values.reason);
    setAuthorized(values.authorized);
    setLocalScope(true);
    setEnabledAt(new Date().toISOString());
    setDialogOpen(false);
  }

  function handleCancel() {
    setDialogOpen(false);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const decision = evaluateFormTarget(url, {
      localScope,
      localScopeReason: reason,
    });

    if (!decision.allowed) {
      setBlocked(blockedTargetMessage(decision));
      return;
    }

    setBlocked(null);
    onStart(sessionFromRecord(decision.record, new Date(), enabledAt));
  }

  return (
    <section className="panel" aria-labelledby="new-scan-title">
      <h1 id="new-scan-title">New Reconnaissance</h1>
      <p className="panel-note">
        Mapper reads the target and stops when the address class is not allowed.
      </p>

      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="target-url">Target URL</label>
          <input
            id="target-url"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            aria-describedby="target-note"
            placeholder="https://example.com"
          />
          <p
            id="target-note"
            className={`target-note target-note-${classification.tone}`}
            aria-live="polite"
          >
            {classification.note ?? "Detected: nothing yet. Type a URL or an address."}
          </p>
        </div>

        <div className="field field-check">
          <input
            id="local-scope-toggle"
            type="checkbox"
            role="switch"
            checked={localScope}
            onChange={(event) => handleToggle(event.target.checked)}
            aria-describedby="local-scope-help"
          />
          <label htmlFor="local-scope-toggle">{TOGGLE_LABEL}</label>
          <p className="field-hint" id="local-scope-help">
            The default is off. The switch applies to this target only. There is no global override.
          </p>
        </div>

        {localScope ? (
          <div className="scope-summary" role="status">
            <strong>Local scope is on for this target.</strong>
            <p>Reason: {reason}</p>
            <p>Authorization confirmed: {authorized ? "yes" : "no"}</p>
            <button type="button" className="link-button" onClick={() => setDialogOpen(true)}>
              Edit the reason
            </button>
          </div>
        ) : null}

        {blocked !== null ? (
          <div className="blocked-message" role="alert">
            <strong>Mapper blocked this target.</strong>
            <p>{blocked}</p>
            <p>
              Check the address. Turn on local scope only if you are authorized to assess this host.
            </p>
          </div>
        ) : null}

        <div className="form-actions">
          <button type="submit" className="button button-primary">
            Start session
          </button>
        </div>
      </form>

      {dialogOpen ? (
        <ScopeDialog
          targetUrl={url}
          initialReason={reason}
          initialAuthorized={authorized}
          onCancel={handleCancel}
          onConfirm={handleConfirm}
        />
      ) : null}
    </section>
  );
}
