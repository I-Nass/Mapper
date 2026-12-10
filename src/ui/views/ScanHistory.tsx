import { ScopeChip } from "../components/ScopeChip.tsx";
import { formatTime, toHistoryRows, type SessionView } from "../session.ts";

interface ScanHistoryProps {
  sessions: readonly SessionView[];
  onOpen: (session: SessionView) => void;
}

export function ScanHistory({ sessions, onOpen }: ScanHistoryProps) {
  const rows = toHistoryRows(sessions);

  return (
    <section className="panel" aria-labelledby="history-title">
      <h1 id="history-title">Scan History</h1>
      <p className="panel-note">
        Each row keeps the scope values that the session started with.
      </p>

      {rows.length === 0 ? (
        <p className="empty-state">No sessions yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="visually-hidden">Started sessions and their local scope values</caption>
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Target</th>
                <th scope="col">Local scope</th>
                <th scope="col">Reason</th>
                <th scope="col">Policy</th>
                <th scope="col">Open</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const entry = sessions.find((item) => item.sessionId === row.sessionId);
                return (
                  <tr key={row.sessionId}>
                    <td>{formatTime(row.startedAt)}</td>
                    <td className="cell-url">{row.targetUrl}</td>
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
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="panel-note">The chip above shows the current session.</p>
      <ScopeChip session={sessions.length === 0 ? null : sessions[sessions.length - 1]} />
    </section>
  );
}
