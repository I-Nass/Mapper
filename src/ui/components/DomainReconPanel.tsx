import { useMemo, useState } from "react";

import type { AiContextItem } from "../../core/ai/assistant.ts";
import { analyseDomainPosture } from "../../core/domain/posture.ts";
import { runDomainRecon, type DomainReconResult } from "../../core/domain/recon.ts";
import { CopyButton } from "./CopyButton.tsx";

declare global {
  interface Window {
    electronAPI?: {
      domainRecon?: (payload: { domain: string }) => Promise<DomainReconResult>;
    };
  }
}

interface DomainReconPanelProps {
  onUseTarget: (url: string) => void;
  onRecorded?: (result: DomainReconResult) => void;
  onSendToAi?: (item: AiContextItem) => void;
}

export function DomainReconPanel({ onUseTarget, onRecorded, onSendToAi }: DomainReconPanelProps) {
  const [domain, setDomain] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<DomainReconResult | null>(null);
  const posture = useMemo(() => (result ? analyseDomainPosture(result) : null), [result]);

  async function run(): Promise<void> {
    setRunning(true);
    setError("");
    setResult(null);
    try {
      const bridge = window.electronAPI?.domainRecon;
      const next = bridge ? await bridge({ domain }) : await runDomainRecon(domain);
      setResult(next);
      onRecorded?.(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setRunning(false);
    }
  }

  function exportResult(): void {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `mapper-domain-recon-${result.domain}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="panel overview-metric-box domain-recon-panel" aria-labelledby="domain-recon-title">
      <h2 id="domain-recon-title">Domain Recon · passive</h2>
      <p className="panel-note">
        Looks up certificate-transparency names and DNS records through crt.sh and Google Public DNS. These third-party services receive the domain and queried names. Mapper does not probe discovered web hosts in this mode.
      </p>
      <div className="endpoint-controls">
        <label>
          Public domain
          <input value={domain} onChange={(event) => setDomain(event.target.value)} placeholder="example.org" autoComplete="off" />
        </label>
        <button className="button button-primary" type="button" disabled={!authorized || running || domain.trim() === ""} onClick={() => void run()}>
          {running ? "Collecting public evidence…" : "Run passive lookup"}
        </button>
      </div>
      <label className="check-row">
        <input type="checkbox" checked={authorized} onChange={(event) => setAuthorized(event.target.checked)} />
        I am authorized to look up this domain and understand it will be sent to the listed metadata services.
      </label>
      {error ? <p className="scope-blocked" role="alert">{error}</p> : null}
      {result ? (
        <div className="domain-recon-results" role="region" aria-label={`Domain evidence for ${result.domain}`}>
          <div className="form-actions">
            <strong>{result.domain} · {result.subdomains.length} candidate names · {result.records.length} records</strong>
            <button className="button button-secondary button-compact" type="button" onClick={exportResult}>Export JSON</button>
            {onSendToAi ? (
              <button
                className="button button-secondary button-compact"
                type="button"
                onClick={() =>
                  onSendToAi({
                    id: `domain:${result.domain}`,
                    kind: "domain",
                    title: `Domain Recon ${result.domain}`,
                    content: [
                      `Domain: ${result.domain} (${result.subdomains.length} subdomains, ${result.records.length} records)`,
                      posture ? `Posture:\n${posture.checks.map((c) => `- [${c.status}] ${c.label}: ${c.detail}`).join("\n")}` : "",
                      posture && posture.danglingCnames.length > 0
                        ? `Dangling CNAME hints:\n${posture.danglingCnames.map((h) => `- ${h.subdomain} -> ${h.target} (${h.provider})`).join("\n")}`
                        : "",
                    ]
                      .filter(Boolean)
                      .join("\n\n"),
                  })
                }
              >
                Send to AI
              </button>
            ) : null}
          </div>
          <p className="panel-note">Candidates are names present in public certificate data, not verified live sites or proof of ownership. DNS answers do not establish that a host is in scope for a web scan.</p>
          {result.candidateLimitReached ? <p className="panel-note" role="status">The candidate display/query cap of 40 names was reached. This result is partial.</p> : null}
          {result.failedLookups.length > 0 ? <p className="panel-note" role="status">{result.failedLookups.length} lookups failed or were unavailable. Review the failure list below; the result is partial.</p> : null}
          <h3>RDAP registration evidence</h3>
          {result.rdap ? <div className="overview-metric-box"><p><strong>RDAP name:</strong> {result.rdap.name ?? result.domain}</p><p><strong>Statuses:</strong> {result.rdap.statuses.join(", ") || "not returned"}</p><p><strong>Nameservers:</strong> {result.rdap.nameservers.join(", ") || "not returned"}</p><p><strong>DNSSEC delegation signed:</strong> {result.rdap.delegationSigned === null ? "not returned" : result.rdap.delegationSigned ? "yes" : "no"}</p><p><strong>Events:</strong> {result.rdap.events.map((event) => `${event.action}: ${event.date}`).join(" · ") || "not returned"}</p><p className="panel-note">{result.rdap.source}. Registrant contact data is not displayed.</p></div> : <p className="empty-state">RDAP evidence unavailable; see lookup failures.</p>}
          {posture ? (
            <>
              <h3>DNS &amp; Email Security Posture</h3>
              <ul className="result-list">
                {posture.checks.map((chk) => (
                  <li key={chk.id}>
                    <span className={`severity-badge severity-${chk.status === "pass" ? "info" : chk.status === "warn" ? "medium" : "low"}`}>
                      {chk.status}
                    </span>{" "}
                    <strong>{chk.label}</strong> — {chk.detail}
                  </li>
                ))}
              </ul>
              {posture.providers.length > 0 ? (
                <>
                  <h3>Hosting &amp; CDN Provider Clusters</h3>
                  <ul className="result-list">
                    {posture.providers.map((cluster) => (
                      <li key={cluster.provider}>
                        <span className="kind-badge">{cluster.provider}</span>{" "}
                        {cluster.matches.slice(0, 8).join(", ")}
                        {cluster.matches.length > 8 ? ` (+${cluster.matches.length - 8} more)` : ""}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              {posture.danglingCnames.length > 0 ? (
                <>
                  <h3>Passive Dangling CNAME Hints ({posture.danglingCnames.length})</h3>
                  <ul className="result-list">
                    {posture.danglingCnames.map((hint, idx) => (
                      <li key={`${hint.subdomain}-${idx}`}>
                        <span className="severity-badge severity-medium">inferred</span>{" "}
                        <code>{hint.subdomain}</code> → <code>{hint.target}</code> ({hint.provider})
                        <p className="panel-note">{hint.note}</p>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </>
          ) : null}
          <h3>Candidate hostnames</h3>
          {result.subdomains.length === 0 ? <p>No in-scope names were returned by the certificate-transparency source.</p> : (
            <ul className="result-list">
              {result.subdomains.map((name) => (
                <li className="resource-row" key={name}>
                  <code>{name}</code>
                  <div className="form-actions">
                    <button className="button button-secondary button-compact" type="button" onClick={() => onUseTarget(`https://${name}/`)}>Use in web scan</button>
                    <CopyButton value={name} label="Copy" />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <h3>DNS and certificate evidence</h3>
          {result.records.length === 0 ? <p>No DNS or certificate records were returned.</p> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Name</th><th>Type</th><th>Value / evidence</th><th>Source</th></tr></thead>
                <tbody>{result.records.map((record) => <tr key={record.id}><td>{record.name}</td><td>{record.type}</td><td className="cell-url">{record.value}</td><td>{record.source}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {result.failedLookups.length > 0 ? <details><summary>Lookup failures ({result.failedLookups.length})</summary><ul>{result.failedLookups.map((failure, index) => <li key={`${failure.name}-${failure.type}-${index}`}><code>{failure.name}</code> {failure.type}: {failure.reason}</li>)}</ul></details> : null}
          <p className="panel-note">Queried {result.queriedNames} names. Sources: {result.sources.join("; ")}. Captured {new Date(result.completedAt).toLocaleString()}.</p>
        </div>
      ) : null}
    </section>
  );
}
