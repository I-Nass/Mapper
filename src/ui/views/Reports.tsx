import { useEffect, useMemo, useState } from "react";

import {
  compareScope,
  renderCsvReport,
  renderHtmlReport,
  renderJsonReport,
  renderMarkdownReport,
  renderPdfReport,
  renderSarifReport,
} from "../../core/report/index.ts";
import { downloadFile } from "../download.ts";
import { getDatabase } from "../db.ts";
import { listScopeDecisions, type ScopeDecisionRow } from "../../core/db/scopeRepository.ts";
import { loadSessionArtifacts, type SessionArtifacts } from "../../core/db/artifactRepository.ts";
import { compareSessionSnapshots, type SnapshotDiff } from "../../core/db/history.ts";
import { diffSshInventories } from "../../core/server/sshParser.ts";
import {
  artifactsFromCrawl,
  reportFileName,
  reportInputFromDatabase,
  reportInputFromSession,
} from "../reportAdapter.ts";
import type { CrawlResult } from "../../core/discovery/crawler.ts";
import { formatTime, type SessionView } from "../session.ts";
import { readSavedView, writeSavedView } from "../savedViews.ts";
import { listEvidenceAnnotations } from "../../core/db/evidenceAnnotations.ts";

interface ReportsProps {
  sessions: readonly SessionView[];
  current: SessionView | null;
  activeCrawl?: CrawlResult | null;
  initialBeforeId?: string | null;
  initialAfterId?: string | null;
}

export function Reports({
  sessions,
  current,
  activeCrawl = null,
  initialBeforeId = null,
  initialAfterId = null,
}: ReportsProps) {
  const newestFirst = useMemo(
    () => [...sessions].sort((left, right) => right.startedAt.localeCompare(left.startedAt)),
    [sessions],
  );

  const [selectedId, setSelectedId] = useState<string | null>(() => readSavedView("report:settings", { sessionId: current?.sessionId ?? newestFirst[0]?.sessionId ?? null }).sessionId);
  const selected = newestFirst.find((entry) => entry.sessionId === selectedId) ?? newestFirst[0] ?? null;

  const [beforeId, setBeforeId] = useState<string | null>(initialBeforeId ?? newestFirst[1]?.sessionId ?? null);
  const [afterId, setAfterId] = useState<string | null>(initialAfterId ?? newestFirst[0]?.sessionId ?? null);
  const initialReportView = readSavedView("report:settings", { engagementTitle: "", organization: "", logoUrl: "", redactionProfile: "partial" as const, assessor: "", executiveSummary: "", includeScope: true, includeDecisions: true, includeArtifacts: true, includeFindings: true });
  const [engagementTitle, setEngagementTitle] = useState(initialReportView.engagementTitle);
  const [organization, setOrganization] = useState(initialReportView.organization);
  const [logoUrl, setLogoUrl] = useState(initialReportView.logoUrl);
  const [redactionProfile, setRedactionProfile] = useState<"strict" | "partial">(initialReportView.redactionProfile);
  const [assessor, setAssessor] = useState(initialReportView.assessor);
  const [executiveSummary, setExecutiveSummary] = useState(initialReportView.executiveSummary);
  const [includeScope, setIncludeScope] = useState(initialReportView.includeScope);
  const [includeDecisions, setIncludeDecisions] = useState(initialReportView.includeDecisions);
  const [includeArtifacts, setIncludeArtifacts] = useState(initialReportView.includeArtifacts);
  const [includeFindings, setIncludeFindings] = useState(initialReportView.includeFindings);
  const [activeProfile, setActiveProfile] = useState("Custom");
  const [stored, setStored] = useState<{
    decisions: ScopeDecisionRow[];
    artifacts: SessionArtifacts;
    annotations: Awaited<ReturnType<typeof listEvidenceAnnotations>>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setStored(null);
    const dbSessionId = selected?.dbSessionId ?? null;
    if (dbSessionId === null) {
      return () => {
        active = false;
      };
    }

    void (async () => {
      try {
        const db = await getDatabase();
        const [decisions, artifacts, annotations] = await Promise.all([
          listScopeDecisions(db, dbSessionId),
          loadSessionArtifacts(db, dbSessionId),
          listEvidenceAnnotations(db, dbSessionId),
        ]);
        if (active) {
          setStored({ decisions, artifacts, annotations });
        }
      } catch (error) {
        console.warn("Mapper could not load the stored report rows.", error);
      }
    })();

    return () => {
      active = false;
    };
  }, [selected?.dbSessionId]);

  const input = useMemo(() => {
    if (selected === null) return null;
    const base =
      stored === null
        ? reportInputFromSession(selected)
        : reportInputFromDatabase(selected, stored);
    if (activeCrawl !== null && selected.sessionId === current?.sessionId) {
      const live = artifactsFromCrawl(activeCrawl);
      if (base.artifacts === undefined) {
        return { ...base, artifacts: live };
      }
      return {
        ...base,
        artifacts: {
          ...live,
          ...base.artifacts,
          routes: base.artifacts.routes.length > 0 ? base.artifacts.routes : live.routes,
          resources: base.artifacts.resources.length > 0 ? base.artifacts.resources : live.resources,
          findings: base.artifacts.findings.length > 0 ? base.artifacts.findings : live.findings,
          technologies: base.artifacts.technologies.length > 0 ? base.artifacts.technologies : live.technologies,
          indicators: live.indicators,
          sourceMaps: live.sourceMaps,
          tls: live.tls,
          headerGrade: live.headerGrade,
        },
      };
    }
    return base;
  }, [selected, stored, activeCrawl, current?.sessionId]);
  const html = input === null ? "" : renderHtmlReport(input);

  useEffect(() => writeSavedView("report:settings", { sessionId: selectedId, engagementTitle, organization, logoUrl, redactionProfile, assessor, executiveSummary, includeScope, includeDecisions, includeArtifacts, includeFindings }), [selectedId, engagementTitle, organization, logoUrl, redactionProfile, assessor, executiveSummary, includeScope, includeDecisions, includeArtifacts, includeFindings]);

  function applyReportProfile(name: string): void {
    setActiveProfile(name);
    if (name === "Engineering") { setRedactionProfile("partial"); setIncludeScope(true); setIncludeDecisions(true); setIncludeArtifacts(true); setIncludeFindings(true); setExecutiveSummary("Technical reconnaissance results, evidence, and findings for engineering review."); }
    else if (name === "Audit") { setRedactionProfile("strict"); setIncludeScope(true); setIncludeDecisions(true); setIncludeArtifacts(true); setIncludeFindings(true); setExecutiveSummary("Evidence-led assessment record. Review limitations and coverage before drawing conclusions."); }
    else if (name === "Executive") { setRedactionProfile("strict"); setIncludeScope(true); setIncludeDecisions(false); setIncludeArtifacts(false); setIncludeFindings(true); setExecutiveSummary("High-level summary of the observed application surface and notable findings."); }
  }

  const before = newestFirst.find((entry) => entry.sessionId === beforeId) ?? null;
  const after = newestFirst.find((entry) => entry.sessionId === afterId) ?? null;
  const comparison =
    before !== null && after !== null
      ? compareScope(reportInputFromSession(before), reportInputFromSession(after))
      : null;

  const [diff, setDiff] = useState<SnapshotDiff | null>(null);
  const [diffNote, setDiffNote] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const beforeDb = before?.dbSessionId ?? null;
    const afterDb = after?.dbSessionId ?? null;
    if (beforeDb === null || afterDb === null) {
      setDiff(null);
      setDiffNote(before === null || after === null ? null : "Both sessions need stored artifacts to compare.");
      return () => {
        active = false;
      };
    }

    void (async () => {
      try {
        const db = await getDatabase();
        const result = await compareSessionSnapshots(db, beforeDb, afterDb);
        if (active) {
          setDiff(result);
          setDiffNote(null);
        }
      } catch (error) {
        console.warn("Mapper could not compare the stored artifacts.", error);
        if (active) {
          setDiff(null);
          setDiffNote("Mapper could not read the stored artifacts for these sessions.");
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [before?.dbSessionId, after?.dbSessionId]);

  function handleExport(format: "html" | "json" | "csv" | "pdf" | "md" | "sarif"): void {
    if (selected === null || input === null) {
      return;
    }

    const name = reportFileName(selected, format === "md" ? "md" : format === "sarif" ? "sarif.json" : format);
    if (format === "html") {
      downloadFile(name, [renderHtmlReport(input)], "text/html;charset=utf-8");
    } else if (format === "json") {
      downloadFile(name, [renderJsonReport(input)], "application/json;charset=utf-8");
    } else if (format === "csv") {
      downloadFile(name, [renderCsvReport(input)], "text/csv;charset=utf-8");
    } else if (format === "md") {
      downloadFile(
        name,
        [
          renderMarkdownReport(input, {
            engagementTitle,
            organization,
            logoUrl,
            redactionProfile,
            assessor,
            executiveSummary,
            includeScope,
            includeDecisions,
            includeArtifacts,
            includeFindings,
          }),
        ],
        "text/markdown;charset=utf-8",
      );
    } else if (format === "sarif") {
      downloadFile(name, [renderSarifReport(input)], "application/sarif+json;charset=utf-8");
    } else {
      const bytes = renderPdfReport(input, new Date(), {
        engagementTitle,
        organization,
        logoUrl,
        redactionProfile,
        assessor,
        executiveSummary,
        includeScope,
        includeDecisions,
        includeArtifacts,
        includeFindings,
      });
      downloadFile(name, [new Uint8Array(bytes)], "application/pdf");
    }
  }

  const changedEvidence = [
    ...(diff?.changedResources ?? []).map((change) => ({ kind: "Resource body", label: change.url, before: change.before, after: change.after })),
    ...(diff?.changedEndpointSchemas ?? []).map((change) => ({ kind: "Endpoint schema", label: change.endpoint, before: change.before, after: change.after })),
    ...(diff?.changedFindingSeverity ?? []).map((change) => ({ kind: "Finding severity", label: change.finding, before: change.before, after: change.after })),
  ];

  function handleEvidenceBundleExport(): void {
    if (selected === null || stored === null) return;
    const redactText = (value: string | null): string | null => value === null ? null : value
      .replace(/\b(authorization\s*[:=]\s*bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1[REDACTED]")
      .replace(/\b(api[_-]?key|token|secret|password)\b(["'\s:=]+)[^\s,"'<>]{4,}/gi, "$1$2[REDACTED]");
    const payload = {
      format: "mapper-evidence-bundle",
      version: 1,
      exportedAt: new Date().toISOString(),
      session: { id: selected.sessionId, targetUrl: selected.targetUrl, startedAt: selected.startedAt, roleProfileName: selected.roleProfileName ?? null },
      coverage: selected.captureCoverage ?? null,
      scopeDecisions: stored.decisions,
      evidence: {
        routes: stored.artifacts.routes,
        resources: stored.artifacts.resources,
        components: stored.artifacts.components,
        endpoints: stored.artifacts.endpoints.map((endpoint) => ({ ...endpoint, evidence: redactText(endpoint.evidence) })),
        serviceWorkers: stored.artifacts.serviceWorkers,
        cookieAttributes: stored.artifacts.cookieAttributes,
        clientHintObservation: stored.artifacts.clientHintObservation ?? null,
        trackers: stored.artifacts.trackers.map((tracker) => ({ ...tracker, matchedText: redactText(tracker.matchedText ?? null), context: redactText(tracker.context ?? null) })),
        findings: stored.artifacts.findings.map(({ reveal: _reveal, ...finding }) => ({
          ...finding,
          detail: redactText(finding.detail), evidence: redactText(finding.evidence), note: redactText(finding.note ?? null),
        })),
        annotations: stored.annotations.map((annotation) => ({ evidenceId: annotation.evidence_id, note: redactText(annotation.note) ?? "", updatedAt: annotation.updated_at })),
      },
      limits: ["Response bodies, cookies, authentication headers, and screenshot bytes are excluded.", "Findings are evidence leads and should be reviewed against their source context."],
    };
    const safeTarget = new URL(selected.targetUrl).hostname.replace(/[^a-z0-9.-]/gi, "_");
    downloadFile(`mapper-evidence-${safeTarget}-${selected.sessionId.slice(0, 8)}.json`, [JSON.stringify(payload, null, 2)], "application/json;charset=utf-8");
  }

  if (selected === null || input === null) {
    return (
      <section className="panel" aria-labelledby="reports-title">
        <h1 id="reports-title">Reports</h1>
        <p className="panel-note">Start a session to make a report.</p>
      </section>
    );
  }

  return (
    <section className="panel panel-wide" aria-labelledby="reports-title">
      <h1 id="reports-title">Reports</h1>
      <p className="panel-note">
        The report keeps the scope values of the session. It shows the banner when the switch was on.
      </p>

      <div className="field">
        <label htmlFor="report-session">Session</label>
        <select
          id="report-session"
          value={selected.sessionId}
          onChange={(event) => setSelectedId(event.target.value)}
        >
          {newestFirst.map((entry) => (
            <option key={entry.sessionId} value={entry.sessionId}>
              {formatTime(entry.startedAt)} - {entry.targetUrl} - local scope{" "}
              {entry.localScopeEnabled ? "on" : "off"}
              {entry.roleProfileName ? ` - ${entry.roleProfileName} child scan` : ""}
            </option>
          ))}
        </select>
      </div>

      <div className="form-actions report-actions">
        <button type="button" className="button button-primary" onClick={() => handleExport("pdf")}>
          Export PDF
        </button>
        <button type="button" className="button button-secondary" onClick={() => handleExport("html")}>
          Export HTML
        </button>
        <button type="button" className="button button-secondary" onClick={() => handleExport("json")}>
          Export JSON
        </button>
        <button type="button" className="button button-secondary" onClick={() => handleExport("csv")}>
          Export CSV
        </button>
        <button type="button" className="button button-secondary" onClick={() => handleExport("md")}>
          Export Markdown
        </button>
        <button type="button" className="button button-secondary" onClick={() => handleExport("sarif")}>
          Export SARIF
        </button>
        <button type="button" className="button button-secondary" onClick={handleEvidenceBundleExport} disabled={stored === null}>
          Export redacted evidence bundle
        </button>
      </div>

      <details className="advanced-section">
        <summary>Report template customization (Markdown)</summary>
        <div className="field"><label htmlFor="report-profile">Report profile</label><select id="report-profile" value={activeProfile} onChange={(event) => applyReportProfile(event.target.value)}><option>Custom</option><option>Engineering</option><option>Audit</option><option>Executive</option></select><p className="panel-note">Profiles set report defaults; all settings remain editable and are saved locally.</p></div>
        <div className="auth-cookie-row">
          <div>
            <label htmlFor="report-engagement">Engagement title</label>
            <input
              id="report-engagement"
              type="text"
              value={engagementTitle}
              onChange={(e) => setEngagementTitle(e.target.value)}
              placeholder="Q4 Web Recon Assessment"
            />
          </div>
          <div>
            <label htmlFor="report-org">Organization</label>
            <input
              id="report-org"
              type="text"
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              placeholder="Acme Security"
            />
          </div>
          <div>
            <label htmlFor="report-logo">Logo URL (optional)</label>
            <input
              id="report-logo"
              type="url"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://example.com/logo.png"
            />
          </div>
          <div>
            <label htmlFor="report-redaction">Redaction profile</label>
            <select
              id="report-redaction"
              value={redactionProfile}
              onChange={(e) => setRedactionProfile(e.target.value as "strict" | "partial")}
            >
              <option value="partial">Partial (default masked tokens)</option>
              <option value="strict">Strict (hide all redacted evidence)</option>
            </select>
          </div>
          <div>
            <label htmlFor="report-assessor">Assessor</label>
            <input
              id="report-assessor"
              type="text"
              value={assessor}
              onChange={(e) => setAssessor(e.target.value)}
              placeholder="Security Analyst"
            />
          </div>
        </div>
        <label htmlFor="report-exec-summary">Executive summary</label>
        <textarea
          id="report-exec-summary"
          rows={3}
          value={executiveSummary}
          onChange={(e) => setExecutiveSummary(e.target.value)}
          placeholder="Optional engagement context and summary…"
        />
        <div className="endpoint-controls">
          <label className="structure-filter">
            <input type="checkbox" checked={includeScope} onChange={(e) => setIncludeScope(e.target.checked)} />
            Scope
          </label>
          <label className="structure-filter">
            <input type="checkbox" checked={includeDecisions} onChange={(e) => setIncludeDecisions(e.target.checked)} />
            Decisions
          </label>
          <label className="structure-filter">
            <input type="checkbox" checked={includeArtifacts} onChange={(e) => setIncludeArtifacts(e.target.checked)} />
            Artifacts
          </label>
          <label className="structure-filter">
            <input type="checkbox" checked={includeFindings} onChange={(e) => setIncludeFindings(e.target.checked)} />
            Findings
          </label>
        </div>
      </details>

      <p className="panel-note">
        Decision rows and discovered artifacts come from the stored session when Mapper has saved it.
      </p>

      <iframe
        className="report-preview"
        title="Report preview"
        sandbox=""
        srcDoc={html}
      />

      <section className="report-compare" aria-labelledby="compare-title">
        <h2 id="compare-title">Scope comparison</h2>
        <div className="compare-selects">
          <div className="field">
            <label htmlFor="compare-before">Earlier session</label>
            <select
              id="compare-before"
              value={beforeId ?? ""}
              onChange={(event) => setBeforeId(event.target.value === "" ? null : event.target.value)}
            >
              <option value="">No session</option>
              {newestFirst.map((entry) => (
                <option key={entry.sessionId} value={entry.sessionId}>
                  {formatTime(entry.startedAt)} - {entry.targetUrl}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="compare-after">Later session</label>
            <select
              id="compare-after"
              value={afterId ?? ""}
              onChange={(event) => setAfterId(event.target.value === "" ? null : event.target.value)}
            >
              <option value="">No session</option>
              {newestFirst.map((entry) => (
                <option key={entry.sessionId} value={entry.sessionId}>
                  {formatTime(entry.startedAt)} - {entry.targetUrl}
                </option>
              ))}
            </select>
          </div>
        </div>

        {comparison === null ? (
          <p className="empty-state">Select two sessions to compare.</p>
        ) : (
          <>
            <p className={comparison.switchChanged ? "compare-change" : "panel-note"}>{comparison.message}</p>
            <div className="table-wrap">
              <table>
                <caption className="visually-hidden">Scope values of the two sessions</caption>
                <thead>
                  <tr>
                    <th scope="col">Value</th>
                    <th scope="col">Earlier</th>
                    <th scope="col">Later</th>
                    <th scope="col">Changed</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.rows.map((row) => (
                    <tr key={row.field}>
                      <th scope="row">{row.label}</th>
                      <td>{row.before}</td>
                      <td>{row.after}</td>
                      <td>{row.changed ? "Yes" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="report-compare" aria-labelledby="changes-title">
        <h2 id="changes-title">Structural changes</h2>
        {before?.sshSummary && after?.sshSummary ? (() => {
          const sshDiff = diffSshInventories(before.sshSummary.stdout, after.sshSummary.stdout);
          return (
            <div className="overview-metric-box" style={{ marginBottom: "0.85rem" }}>
              <strong>SSH Host Inventory Diff</strong>
              <p className="panel-note">
                Listeners: +{sshDiff.addedListeners.length} / -{sshDiff.removedListeners.length} · Services: +{sshDiff.addedServices.length} / -{sshDiff.removedServices.length} · Containers: +{sshDiff.addedContainers.length} / -{sshDiff.removedContainers.length}
              </p>
              {sshDiff.addedListeners.length > 0 ? <p className="panel-note">Added listeners: <code>{sshDiff.addedListeners.join(", ")}</code></p> : null}
              {sshDiff.removedListeners.length > 0 ? <p className="panel-note">Removed listeners: <code>{sshDiff.removedListeners.join(", ")}</code></p> : null}
              {sshDiff.addedServices.length > 0 ? <p className="panel-note">Added services: <code>{sshDiff.addedServices.join(", ")}</code></p> : null}
            </div>
          );
        })() : null}
        {before?.domainSummary && after?.domainSummary ? (() => {
          const beforeSet = new Set(before.domainSummary.subdomains);
          const afterSet = new Set(after.domainSummary.subdomains);
          const addedSubs = after.domainSummary.subdomains.filter((s) => !beforeSet.has(s));
          const removedSubs = before.domainSummary.subdomains.filter((s) => !afterSet.has(s));
          return (
            <div className="overview-metric-box" style={{ marginBottom: "0.85rem" }}>
              <strong>Domain Recon Subdomain Diff</strong>
              <p className="panel-note">
                Subdomains: +{addedSubs.length} added / -{removedSubs.length} removed
              </p>
              {addedSubs.length > 0 ? <p className="panel-note">Added: <code>{addedSubs.slice(0, 20).join(", ")}</code></p> : null}
              {removedSubs.length > 0 ? <p className="panel-note">Removed: <code>{removedSubs.slice(0, 20).join(", ")}</code></p> : null}
            </div>
          );
        })() : null}
        <p className="panel-note">
          Added/removed evidence, changed resource hashes, and inferred endpoint-schema differences between the two selected sessions.
        </p>
        {diffNote !== null ? (
          <p className="empty-state">{diffNote}</p>
        ) : diff === null ? (
          <p className="empty-state">Select two stored sessions to compare.</p>
        ) : (
          <div className="change-grid">
            {(() => {
              const privilegedAdded = [...diff.addedRoutes, ...diff.removedRoutes].filter((r) =>
                /\/(?:admin|staff|internal|debug|manage|users\/\d+|users\/:id)/i.test(r),
              );
              return privilegedAdded.length > 0 ? (
                <div className="scope-banner" role="status" style={{ gridColumn: "1 / -1" }}>
                  <strong>Role / Privilege Surface Difference Detected</strong>
                  <p>
                    Privileged route(s) changed between sessions: <code>{privilegedAdded.join(", ")}</code>. Verify
                    server-side role access controls.
                  </p>
                </div>
              ) : null;
            })()}
            {(
              [
                ["Routes", diff.addedRoutes, diff.removedRoutes],
                ["Resources", diff.addedResources, diff.removedResources],
                ["Endpoints", diff.addedEndpoints ?? [], diff.removedEndpoints ?? []],
                ["Third-party trackers", diff.addedTrackers ?? [], diff.removedTrackers ?? []],
                ["Service-worker registrations", diff.addedServiceWorkers ?? [], diff.removedServiceWorkers ?? []],
                ["Cookie attribute observations", diff.addedCookieAttributes ?? [], diff.removedCookieAttributes ?? []],
                ["Technologies", diff.addedTechnologies, diff.removedTechnologies],
                ["Findings", diff.addedFindings, diff.removedFindings],
                ["Components", diff.addedComponents ?? [], diff.removedComponents ?? []],
              ] as const
            ).map(([label, added, removed]) => (
              <div key={label} className="change-block">
                <h3>{label}</h3>
                <p className="panel-note">
                  Added {added.length}. Removed {removed.length}.
                </p>
                {added.length > 0 ? (
                  <ul className="result-list">
                    {added.slice(0, 20).map((entry) => (
                      <li key={`a-${entry}`}>
                        <span className="confidence-badge confidence-observed">added</span> {entry}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {removed.length > 0 ? (
                  <ul className="result-list">
                    {removed.slice(0, 20).map((entry) => (
                      <li key={`r-${entry}`}>
                        <span className="confidence-badge confidence-inferred">removed</span> {entry}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {added.length === 0 && removed.length === 0 ? (
                  <p className="panel-note">No change.</p>
                ) : null}
              </div>
            ))}
            {changedEvidence.length > 0 ? (
              <div className="change-block">
                <h3>Changed evidence</h3>
                <ul className="result-list">{changedEvidence.slice(0, 80).map((change) => <li key={`${change.kind}:${change.label}`}><span className="kind-badge">{change.kind}</span> <strong>{change.label}</strong><p className="panel-note">Before: <code>{change.before.slice(0, 220)}</code></p><p className="panel-note">After: <code>{change.after.slice(0, 220)}</code></p></li>)}</ul>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </section>
  );
}
