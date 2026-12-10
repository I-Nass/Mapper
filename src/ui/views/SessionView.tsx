import { ScopeChip, chipLabel } from "../components/ScopeChip.tsx";
import type { ScanResult } from "../scanBrowser.ts";
import { formatTime, type SessionView } from "../session.ts";

const TITLES = {
  structure: "Structure",
  resources: "Resources",
  findings: "Findings",
} as const;

interface SessionPanelProps {
  session: SessionView | null;
  view: keyof typeof TITLES;
  result?: ScanResult | null;
  scanning?: boolean;
}

/** A session view. The chip stays visible on every view (Section 25.5). */
export function SessionView({ session, view, result = null, scanning = false }: SessionPanelProps) {
  const title = TITLES[view];

  if (session === null) {
    return (
      <section className="panel" aria-labelledby="empty-view-title">
        <h1 id="empty-view-title">{title}</h1>
        <p className="panel-note">Start a session on the New scan tab to fill this view.</p>
      </section>
    );
  }

  return (
    <section className="panel" aria-labelledby="session-view-title">
      <div className="view-header">
        <h1 id="session-view-title">{title}</h1>
        <span className="view-scope" aria-label={chipLabel(session)}>
          <ScopeChip session={session} />
        </span>
      </div>
      <p className="panel-note">
        Target {session.targetUrl}. Started {formatTime(session.startedAt)}. Address class:{" "}
        {session.addressClass}.
      </p>
      {session.localScopeEnabled ? (
        <div className="scope-banner" role="note">
          <strong>Local scope is on for this session.</strong>
          <p>Reason: {session.localScopeReason ?? "No reason recorded."}</p>
        </div>
      ) : null}
      {scanning ? <p className="panel-note">Scanning the target…</p> : null}
      {!scanning && result !== null && result.error !== null ? (
        <p className="panel-note">Scan failed: {result.error}</p>
      ) : null}
      {!scanning && result !== null && result.error === null ? renderView(view, result) : null}
      {!scanning && result === null ? (
        <p className="empty-state">No data yet. Start a scan on the New scan tab.</p>
      ) : null}
    </section>
  );
}

function renderView(view: keyof typeof TITLES, result: ScanResult) {
  if (view === "structure") {
    return (
      <>
        <p className="panel-note">
          {result.links.length} links on {result.finalUrl}.
        </p>
        <ul className="result-list">
          {result.links.slice(0, 100).map((link, index) => (
            <li key={`${link.href}-${index}`}>
              <a href={link.href} target="_blank" rel="noreferrer">
                {link.text || link.href}
              </a>
            </li>
          ))}
        </ul>
      </>
    );
  }

  if (view === "resources") {
    const groups = {
      image: result.resources.filter((item) => item.kind === "image"),
      script: result.resources.filter((item) => item.kind === "script"),
      style: result.resources.filter((item) => item.kind === "style"),
    };
    return (
      <>
        <p className="panel-note">
          {result.resources.length} resources: {groups.image.length} images, {groups.script.length} scripts,{" "}
          {groups.style.length} styles.
        </p>
        {Object.entries(groups).map(([kind, items]) =>
          items.length === 0 ? null : (
            <div key={kind}>
              <h2>{kind}</h2>
              <ul className="result-list">
                {items.slice(0, 100).map((item, index) => (
                  <li key={`${item.url}-${index}`}>{item.url}</li>
                ))}
              </ul>
            </div>
          ),
        )}
      </>
    );
  }

  return (
    <>
      <p className="panel-note">
        Status {result.status}. {result.links.length} links, {result.resources.length} resources,{" "}
        {result.forms.length} forms.
      </p>
      {result.forms.length > 0 ? (
        <>
          <h2>Forms</h2>
          <ul className="result-list">
            {result.forms.map((form, index) => (
              <li key={index}>
                {form.method.toUpperCase()} {form.action} ({form.fields.join(", ") || "no fields"})
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}
