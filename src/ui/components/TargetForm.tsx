import { useState } from "react";

import { CRAWL_MODES, DEFAULT_MODE, presetOf, type DiscoveryMode } from "../../core/discovery/modes.ts";
import {
  TOGGLE_LABEL,
  blockedTargetMessage,
  classifyInput,
  evaluateFormTarget,
} from "../scopeForm.ts";
import { sessionFromRecord, type SessionView } from "../session.ts";
import type { ScanAuth } from "../scanBrowser.ts";
import type { CrawlChoice } from "../crawlBrowser.ts";
import { ScopeDialog } from "./ScopeDialog.tsx";

interface TargetFormProps {
  onStart: (session: SessionView, auth?: ScanAuth, crawl?: CrawlChoice) => void;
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
  const [authHeader, setAuthHeader] = useState("");
  const [cookieName, setCookieName] = useState("");
  const [cookieValue, setCookieValue] = useState("");
  const [mode, setMode] = useState<DiscoveryMode>(DEFAULT_MODE);
  const [depth, setDepth] = useState<number>(presetOf(DEFAULT_MODE).depth);

  const classification = classifyInput(url);

  function handleMode(next: DiscoveryMode) {
    setMode(next);
    setDepth(presetOf(next).depth);
  }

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
    const auth: ScanAuth = {};
    if (authHeader.trim() !== "") {
      auth.headers = { authorization: authHeader.trim() };
    }
    if (cookieName.trim() !== "" && cookieValue.trim() !== "") {
      auth.cookies = [{ name: cookieName.trim(), value: cookieValue.trim() }];
    }
    onStart(
      sessionFromRecord(decision.record, new Date(), enabledAt),
      auth.headers === undefined && auth.cookies === undefined ? undefined : auth,
      { mode, maxDepth: depth },
    );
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

        <fieldset className="field auth-field">
          <legend>Discovery mode</legend>
          <label htmlFor="crawl-mode">Mode</label>
          <select
            id="crawl-mode"
            value={mode}
            onChange={(event) => handleMode(event.target.value as DiscoveryMode)}
          >
            {CRAWL_MODES.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
          <label htmlFor="crawl-depth">Link depth</label>
          <input
            id="crawl-depth"
            type="number"
            min={0}
            max={10}
            value={depth}
            onChange={(event) =>
              setDepth(Math.max(0, Math.min(10, Number(event.target.value) || 0)))
            }
          />
          <p className="field-hint">
            Direct follows the start route and its links. The JavaScript modes also queue eligible
            routes found in bundles. Deep adds a headless browser render on a small number of pages.
          </p>
        </fieldset>

        <fieldset className="field auth-field">
          <legend>Authorized session (optional)</legend>
          <label htmlFor="auth-header">Authorization header</label>
          <input
            id="auth-header"
            type="password"
            autoComplete="off"
            value={authHeader}
            onChange={(event) => setAuthHeader(event.target.value)}
            placeholder="Bearer token"
          />
          <div className="auth-cookie-row">
            <div>
              <label htmlFor="cookie-name">Cookie name</label>
              <input
                id="cookie-name"
                type="text"
                autoComplete="off"
                value={cookieName}
                onChange={(event) => setCookieName(event.target.value)}
                placeholder="session"
              />
            </div>
            <div>
              <label htmlFor="cookie-value">Cookie value</label>
              <input
                id="cookie-value"
                type="password"
                autoComplete="off"
                value={cookieValue}
                onChange={(event) => setCookieValue(event.target.value)}
              />
            </div>
          </div>
          <p className="field-hint">
            Mapper keeps this value in memory for this scan only. It does not save it in the database,
            the decisions or the report. Use only an account and session that you are authorized to use.
          </p>
        </fieldset>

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
