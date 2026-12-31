import { useMemo, useState } from "react";

import { exportEncryptedSession, importEncryptedSession } from "../../core/db/bundleArchive.ts";
import { ScopeChip } from "../components/ScopeChip.tsx";
import { downloadFile } from "../download.ts";
import { formatTime, scanKindLabel, toHistoryRows, type ScanKind, type SessionView } from "../session.ts";

interface ScanHistoryProps {
  sessions: readonly SessionView[];
  onOpen: (session: SessionView) => void;
  onDelete?: (sessionId: string) => void;
  onCompare?: (beforeId: string, afterId: string) => void;
}

export function ScanHistory({ sessions, onOpen, onDelete, onCompare }: ScanHistoryProps) {
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | ScanKind | "role">("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [archived, setArchived] = useState<string[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bundlePass, setBundlePass] = useState("");
  const [bundleStatus, setBundleStatus] = useState<string | null>(null);

  const allRows = toHistoryRows(sessions);
  const timelineGroups = useMemo(() => {
    const groups = new Map<string, SessionView[]>();
    for (const session of [...sessions].sort((a, b) => b.startedAt.localeCompare(a.startedAt))) {
      let targetKey = session.targetUrl;
      try { targetKey = new URL(session.targetUrl).origin; } catch { /* keep the captured target text */ }
      const group = groups.get(targetKey) ?? [];
      group.push(session);
      groups.set(targetKey, group);
    }
    return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right));
  }, [sessions]);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allRows.filter((row) => {
      if (!showArchived && archived.includes(row.sessionId)) return false;
      const entry = sessions.find((item) => item.sessionId === row.sessionId);
      if (kindFilter === "role" && !entry?.roleProfileName) return false;
      if (kindFilter !== "all" && kindFilter !== "role" && row.scanKind !== kindFilter) return false;
      if (q !== "" && !row.targetUrl.toLowerCase().includes(q) && !row.reason.toLowerCase().includes(q)) {
        return false;
      }
      if (dateFrom !== "" && row.startedAt.slice(0, 10) < dateFrom) return false;
      if (dateTo !== "" && row.startedAt.slice(0, 10) > dateTo) return false;
      return true;
    });
  }, [allRows, sessions, kindFilter, query, dateFrom, dateTo, archived, showArchived]);

  function toggleSelect(sessionId: string): void {
    setSelectedIds((prev) => {
      if (prev.includes(sessionId)) return prev.filter((id) => id !== sessionId);
      if (prev.length >= 2) return [prev[1], sessionId];
      return [...prev, sessionId];
    });
  }

  return (
    <section className="panel panel-wide" aria-labelledby="history-title">
      <h1 id="history-title">Scan History</h1>
      <p className="panel-note">
        Each row keeps the scope values that the session started with.
      </p>

      {allRows.length > 0 ? (
        <>
        <div className="view-toggle" role="group" aria-label="Filter by scan type">
          {(
            [
              ["all", "All"],
              ["web", "Web crawl"],
              ["domain", "Domain recon"],
              ["ssh", "SSH inventory"],
              ["role", "Role sub-scan"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`button ${kindFilter === id ? "button-primary" : "button-secondary"}`}
              aria-pressed={kindFilter === id}
              onClick={() => setKindFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="endpoint-controls">
          <input
            type="search"
            className="endpoint-search"
            aria-label="Search sessions by target URL or reason"
            placeholder="Filter by target URL…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <label>
            From{" "}
            <input type="date" aria-label="From date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </label>
          <label>
            To{" "}
            <input type="date" aria-label="To date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </label>
          <label className="structure-filter">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            Show archived ({archived.length})
          </label>
          {onCompare && selectedIds.length === 2 ? (
            <button
              type="button"
              className="button button-primary"
              onClick={() => onCompare(selectedIds[0], selectedIds[1])}
            >
              Compare selected (2)
            </button>
          ) : null}
        </div>
        </>
      ) : null}

      {rows.length === 0 ? (
        <p className="empty-state">No sessions yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="visually-hidden">Started sessions and their local scope values</caption>
            <thead>
              <tr>
                {onCompare ? <th scope="col">Diff</th> : null}
                <th scope="col">Time</th>
                <th scope="col">Type</th>
                <th scope="col">Target</th>
                <th scope="col">Local scope</th>
                <th scope="col">Reason</th>
                <th scope="col">Policy</th>
                <th scope="col">Open</th>
                <th scope="col">Manage</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const entry = sessions.find((item) => item.sessionId === row.sessionId);
                const isArchived = archived.includes(row.sessionId);
                return (
                  <tr key={row.sessionId}>
                    {onCompare ? (
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.targetUrl} for comparison`}
                          checked={selectedIds.includes(row.sessionId)}
                          onChange={() => toggleSelect(row.sessionId)}
                        />
                      </td>
                    ) : null}
                    <td>{formatTime(row.startedAt)}</td>
                    <td>
                      <span className="kind-badge">{scanKindLabel(entry ?? { scanKind: row.scanKind })}</span>
                    </td>
                    <td className="cell-url">{row.targetUrl}{entry?.roleProfileName || entry?.scanLabel ? <p className="panel-note"><span className="kind-badge">{entry.roleProfileName ? `${entry.roleProfileName} child scan` : entry.scanLabel}</span>{entry.parentSessionId ? ` Parent: ${entry.parentSessionId}` : ""}</p> : null}</td>
                    <td>
                      <span className={row.localScope === "Yes" ? "flag flag-on" : "flag"}>
                        {row.localScope}
                      </span>
                    </td>
                    <td>{row.reason === "" ? "—" : row.reason}</td>
                    <td>{row.policyVersion}</td>
                    <td>
                      {entry !== undefined ? (
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => onOpen(entry)}
                          aria-label={`Open session for ${row.targetUrl}`}
                        >
                          Open
                        </button>
                      ) : null}
                    </td>
                    <td className="history-actions">
                      <button
                        type="button"
                        className="link-button"
                        onClick={() =>
                          setArchived((prev) =>
                            isArchived ? prev.filter((id) => id !== row.sessionId) : [...prev, row.sessionId],
                          )
                        }
                      >
                        {isArchived ? "Unarchive" : "Archive"}
                      </button>
                      {onDelete ? (
                        <>
                          {" · "}
                          <button
                            type="button"
                            className="link-button"
                            onClick={() => onDelete(row.sessionId)}
                            aria-label={`Delete session for ${row.targetUrl}`}
                          >
                            Delete
                          </button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="panel-note">The chip above shows the current session.</p>
      <ScopeChip session={sessions.length === 0 ? null : sessions[sessions.length - 1]} />

      {sessions.length > 0 ? (
        <section className="report-compare" aria-labelledby="history-timeline-title">
          <h2 id="history-timeline-title">Cross-scan timeline</h2>
          <p className="panel-note">Sessions are grouped by origin. Coverage is recorded per session; compare two sessions to inspect stored artifact changes.</p>
          <div className="change-grid">
            {timelineGroups.map(([target, entries]) => (
              <div key={target} className="change-block">
                <h3>{target}</h3>
                <p className="panel-note">{entries.length} session{entries.length === 1 ? "" : "s"}</p>
                <ol className="result-list">
                  {entries.map((entry) => (
                    <li key={entry.sessionId}>
                      <strong>{formatTime(entry.startedAt)}</strong>
                      {entry.roleProfileName || entry.scanLabel ? <span className="kind-badge">{entry.roleProfileName ? `${entry.roleProfileName} sub-scan` : entry.scanLabel}</span> : null}
                      <span className="panel-note">{entry.captureCoverage
                        ? ` · ${entry.captureCoverage.fetched}/${entry.captureCoverage.attempted} fetched · ${entry.captureCoverage.failed} failed · ${entry.captureCoverage.capped} capped`
                        : " · coverage unavailable for this session"}</span>
                      {entry.parentSessionId ? <span className="panel-note"> · parent {entry.parentSessionId.slice(0, 8)}</span> : null}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <details className="advanced-section">
        <summary>Encrypted .mapper session bundle export / import</summary>
        <div className="endpoint-controls">
          <input
            type="password"
            className="endpoint-search"
            aria-label="Bundle passphrase"
            placeholder="Passphrase (min 4 chars)…"
            value={bundlePass}
            onChange={(e) => setBundlePass(e.target.value)}
          />
          <button
            type="button"
            className="button button-secondary"
            disabled={sessions.length === 0}
            onClick={() => {
              void (async () => {
                try {
                  const target = sessions[sessions.length - 1];
                  const encrypted = await exportEncryptedSession(target, null, bundlePass);
                  downloadFile(`session-${target.sessionId}.mapper`, [encrypted], "application/json");
                  setBundleStatus("Encrypted bundle exported.");
                } catch (err) {
                  setBundleStatus(err instanceof Error ? err.message : String(err));
                }
              })();
            }}
          >
            Export latest .mapper
          </button>
          <label className="button button-secondary">
            Import .mapper
            <input
              type="file"
              accept=".mapper,.json"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void (async () => {
                  try {
                    const text = await file.text();
                    const payload = await importEncryptedSession(text, bundlePass);
                    const imported = payload.session as SessionView | undefined;
                    if (imported && imported.targetUrl) {
                      onOpen(imported);
                      setBundleStatus(`Imported session for ${imported.targetUrl}.`);
                    }
                  } catch (err) {
                    setBundleStatus(err instanceof Error ? err.message : String(err));
                  }
                })();
              }}
            />
          </label>
        </div>
        {bundleStatus ? <p className="panel-note">{bundleStatus}</p> : null}
      </details>
    </section>
  );
}
