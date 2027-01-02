import { useEffect, useMemo, useState } from "react";

import type { AiContextItem } from "../../core/ai/assistant.ts";
import { createProject, listProjects, type ProjectRow } from "../../core/db/scopeRepository.ts";
import type { CrawlProgress, CrawlResult } from "../../core/discovery/crawler.ts";
import { scoreArc } from "../../core/visual/arc.ts";
import { ScopeChip } from "../components/ScopeChip.tsx";
import type { TabId } from "../components/TopNav.tsx";
import { getDatabase, getDatabaseRecoveryWarning } from "../db.ts";
import type { ScanResult } from "../scanBrowser.ts";
import { APP_TAG } from "../../core/version.ts";
import { formatTime, scanKindLabel, type SessionView } from "../session.ts";
import { suggestCoverageRescans } from "../../core/discovery/coverageSuggestions.ts";

interface OverviewProps {
  session: SessionView | null;
  sessions: readonly SessionView[];
  result: ScanResult | null;
  crawl: CrawlResult | null;
  scanning: boolean;
  progress: CrawlProgress | null;
  onCancel: () => void;
  onResume?: () => void;
  onRerunLast: () => void;
  onRefetchKeyword?: (keyword: string) => void;
  onOpenCodeFlow?: (query: string) => void;
  onSendToAi?: (item: AiContextItem) => void;
  onNavigate: (tab: TabId) => void;
  onOpenSession: (session: SessionView) => void;
  onRescanSeeds?: (seeds: string[]) => void;
}

export function Overview({
  session,
  sessions,
  result,
  crawl,
  scanning,
  progress,
  onCancel,
  onResume,
  onRerunLast,
  onRefetchKeyword,
  onOpenCodeFlow,
  onSendToAi,
  onNavigate,
  onOpenSession,
  onRescanSeeds,
}: OverviewProps) {
  const recent = [...sessions].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 5);
  const findings = crawl?.findings ?? [];
  const highFindings = findings.filter((f) => f.severity === "high" || f.severity === "medium");
  const routesCount = crawl?.routes.length ?? result?.links.length ?? 0;
  const resourcesCount = crawl?.resources.length ?? result?.resources.length ?? 0;
  const endpointsCount = crawl?.endpoints?.length ?? 0;
  const sourceMapsCount = crawl?.sourceMaps?.length ?? 0;
  const coverageSuggestions = useMemo(() => session && crawl ? suggestCoverageRescans(session.targetUrl, crawl) : [], [session, crawl]);
  const dbWarning = getDatabaseRecoveryWarning();
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>(() => {
    try {
      return window.localStorage.getItem("mapper.projectId") ?? "";
    } catch {
      return "";
    }
  });
  const [newProjectName, setNewProjectName] = useState("");
  const [watchEnabled, setWatchEnabled] = useState(false);
  const [customKeyword, setCustomKeyword] = useState("");
  const [updateStatus, setUpdateStatus] = useState<{ label: string; url?: string } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  async function handleCheckUpdates(): Promise<void> {
    setCheckingUpdate(true);
    setUpdateStatus(null);
    try {
      const res = await fetch("https://api.github.com/repos/I-Nass/Mapper/releases/latest", {
        headers: { accept: "application/vnd.github+json" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { tag_name?: string; html_url?: string };
      const latest = data.tag_name ?? "";
      if (!latest || latest === APP_TAG) {
        setUpdateStatus({ label: `Up to date (${APP_TAG})` });
      } else {
        setUpdateStatus({ label: `Update available: ${latest}`, url: data.html_url });
      }
    } catch {
      setUpdateStatus({ label: "Could not check updates (offline)" });
    } finally {
      setCheckingUpdate(false);
    }
  }

  useEffect(() => {
    void (async () => {
      try {
        const db = await getDatabase();
        const rows = await listProjects(db);
        setProjects(rows);
        if (activeProjectId === "" && rows[0]) {
          setActiveProjectId(rows[0].project_id);
        }
      } catch {
        // Ignore when DB is unavailable.
      }
    })();
  }, [activeProjectId]);

  useEffect(() => {
    if (!watchEnabled || session === null) return;
    const id = window.setInterval(() => {
      if (!scanning) onRerunLast();
    }, 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [watchEnabled, session, scanning, onRerunLast]);

  const avgArc = useMemo(() => {
    if (crawl === null || crawl.pages.length === 0) return null;
    const bodies = crawl.bodies ?? {};
    const hasCss = crawl.resources.some((r) => r.kind === "css");
    const assets = crawl.resources.filter((r) => r.kind === "image").length;
    const scores = crawl.pages.map((page) => {
      const html = bodies[page.url] ?? "";
      const arc = scoreArc({
        hasHtml: html.trim() !== "" || page.status > 0,
        textLines: Math.min(20, Math.floor(html.length / 400)),
        hasCss,
        assets,
        observed: page.status > 0,
        routeKnown: true,
      });
      return (arc.structural + arc.visual + arc.resource + arc.route) / 4;
    });
    const avg = scores.reduce((sum, v) => sum + v, 0) / scores.length;
    return Math.round(avg * 100);
  }, [crawl]);

  const renderingCounts = useMemo(() => {
    const counts = { csr: 0, ssr: 0, hybrid: 0, unknown: 0 };
    const routes = crawl?.rendering?.routes ?? {};
    for (const entry of Object.values(routes)) {
      if (entry.model === "csr") counts.csr += 1;
      else if (entry.model === "ssr") counts.ssr += 1;
      else if (entry.model === "hybrid") counts.hybrid += 1;
      else counts.unknown += 1;
    }
    return counts;
  }, [crawl]);

  const topFinding = useMemo(() => {
    const order = { high: 4, medium: 3, low: 2, info: 1 } as const;
    return [...findings].sort((a, b) => order[b.severity] - order[a.severity])[0] ?? null;
  }, [findings]);

  const discoveredKeywords = useMemo(() => {
    const candidates = ["admin", "user", "manager", "auth", "login", "api", "firebase", "profile", "settings", "dashboard", "debug"];
    const corpus = [
      ...(crawl?.routes ?? []).map((r) => r.path),
      ...(crawl?.endpoints ?? []).map((e) => e.url),
      ...(crawl?.components ?? []).map((c) => c.name),
    ]
      .join(" ")
      .toLowerCase();
    const hits = candidates.filter((kw) => corpus.includes(kw));
    return hits.length > 0 ? hits.slice(0, 8) : ["admin", "user", "auth", "api"];
  }, [crawl]);

  return (
    <section className="panel panel-wide" aria-labelledby="overview-title">
      <div className="view-header">
        <h1 id="overview-title">Overview</h1>
        <ScopeChip session={session} />
      </div>

      {dbWarning !== null ? (
        <div className="blocked-message" role="alert">
          <strong>Database recovery warning</strong>
          <p>{dbWarning}</p>
        </div>
      ) : null}

      <div className="endpoint-controls">
        <label>
          Workspace project{" "}
          <select
            aria-label="Workspace project"
            value={activeProjectId}
            onChange={(e) => {
              setActiveProjectId(e.target.value);
              try {
                window.localStorage.setItem("mapper.projectId", e.target.value);
              } catch {
                // Ignore.
              }
            }}
          >
            {projects.length === 0 ? <option value="">Default project</option> : null}
            {projects.map((p) => (
              <option key={p.project_id} value={p.project_id}>
                {p.project_name}
              </option>
            ))}
          </select>
        </label>
        <input
          type="text"
          className="endpoint-search"
          aria-label="New project name"
          placeholder="New project name…"
          value={newProjectName}
          onChange={(e) => setNewProjectName(e.target.value)}
        />
        <button
          type="button"
          className="button button-secondary"
          onClick={() => {
            if (newProjectName.trim() === "") return;
            void (async () => {
              try {
                const db = await getDatabase();
                const created = await createProject(db, newProjectName.trim(), "Created in Overview");
                setProjects((prev) => [...prev, created]);
                setActiveProjectId(created.project_id);
                window.localStorage.setItem("mapper.projectId", created.project_id);
                setNewProjectName("");
              } catch {
                // Ignore.
              }
            })();
          }}
        >
          Create project
        </button>
        {session !== null ? (
          <label className="structure-filter">
            <input type="checkbox" checked={watchEnabled} onChange={(e) => setWatchEnabled(e.target.checked)} />
            Watch scan (every 5 min)
          </label>
        ) : null}
        <button
          type="button"
          className="button button-secondary"
          onClick={() => void handleCheckUpdates()}
          disabled={checkingUpdate}
        >
          {checkingUpdate ? "Checking…" : "Check for updates"}
        </button>
        {updateStatus ? (
          <span className="panel-note">
            {updateStatus.url ? (
              <a href={updateStatus.url} target="_blank" rel="noreferrer">
                {updateStatus.label}
              </a>
            ) : (
              updateStatus.label
            )}
          </span>
        ) : null}
      </div>

      {session === null ? (
        <div className="overview-empty">
          <p className="panel-note">
            No active reconnaissance session. Start a new scan to map routes, resources, endpoints, and exposures.
          </p>
          <div className="form-actions">
            <button type="button" className="button button-primary" onClick={() => onNavigate("new")}>
              New scan
            </button>
            <button type="button" className="button button-secondary" onClick={() => onNavigate("help")}>
              Help
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="panel-note">
            <span className="kind-badge">{scanKindLabel(session)}</span>{" "}
            Target <strong>{session.targetUrl}</strong> · Started {formatTime(session.startedAt)} · Address class:{" "}
            {session.addressClass}
            {crawl?.rendering ? ` · Rendering: ${crawl.rendering.summary.model}` : ""}
            {crawl?.cancelled ? " · Cancelled (partial results)" : ""}
          </p>
          {session.domainSummary ? (
            <div className="overview-metric-box" style={{ marginTop: "0.75rem" }}>
              <strong>Domain Recon Summary — {session.domainSummary.domain}</strong>
              <p className="panel-note">
                {session.domainSummary.subdomains.length} candidate subdomain(s) · {session.domainSummary.recordCount} DNS/CT record(s) · Completed {formatTime(session.domainSummary.completedAt)}
              </p>
            </div>
          ) : null}
          {session.sshSummary ? (
            <div className="overview-metric-box" style={{ marginTop: "0.75rem" }}>
              <strong>SSH Inventory Summary — {session.sshSummary.username}@{session.sshSummary.host}:{session.sshSummary.port}</strong>
              <p className="panel-note">
                Exit code {session.sshSummary.exitCode} · Collected {formatTime(session.sshSummary.collectedAt)}
              </p>
              <pre className="code-preview">{session.sshSummary.stdout.slice(0, 2000)}</pre>
            </div>
          ) : null}
          {session.roleProfileName || session.scanLabel ? <div className="scope-banner"><strong>{session.roleProfileName ? `${session.roleProfileName} role sub-scan` : session.scanLabel}</strong><p>Linked to parent session {session.parentSessionId ?? "unavailable"}. {session.roleProfileName ? "Role paths are discovery hints; this result does not confirm role access." : "This is a targeted scan seeded from evidence gaps in its parent session."}</p>{sessions.find((entry) => entry.sessionId === session.parentSessionId) ? <button type="button" className="button button-secondary" onClick={() => onOpenSession(sessions.find((entry) => entry.sessionId === session.parentSessionId)!)}>Open parent session</button> : null}</div> : null}

          <div className="form-actions" role="group" aria-label="Quick actions">
            <button type="button" className="button button-secondary" onClick={onRerunLast} disabled={scanning}>
              Re-run last scan
            </button>
            {crawl?.cancelled && crawl.remainingQueue && onResume ? (
              <button type="button" className="button button-primary" onClick={onResume} disabled={scanning}>
                Resume crawl ({crawl.remainingQueue.length} queued)
              </button>
            ) : null}
            <button type="button" className="button button-secondary" onClick={() => onNavigate("reports")}>
              Export report
            </button>
            {topFinding !== null ? (
              <button type="button" className="button button-secondary" onClick={() => onNavigate("findings")}>
                Jump to highest finding ({topFinding.severity})
              </button>
            ) : null}
            {onOpenCodeFlow ? (
              <button type="button" className="button button-secondary" onClick={() => onOpenCodeFlow("")}>
                Open Code Flow →
              </button>
            ) : null}
            {onSendToAi ? (
              <button
                type="button"
                className="button button-secondary"
                onClick={() =>
                  onSendToAi({
                    id: `session:${session.sessionId}`,
                    kind: "session",
                    title: `Session ${session.targetUrl}`,
                    content: [
                      `Target: ${session.targetUrl} (${scanKindLabel(session)})`,
                      `Routes: ${routesCount}, Resources: ${resourcesCount}, Endpoints: ${endpointsCount}, Findings: ${findings.length} (${highFindings.length} high/medium)`,
                      crawl?.tls ? `TLS: ${crawl.tls.protocol ?? "—"} · ${crawl.tls.cipher ?? "—"} · Issuer: ${crawl.tls.issuer ?? "—"}` : "",
                      findings.length > 0
                        ? `Top findings:\n${findings.slice(0, 8).map((f) => `- [${f.severity}] ${f.title} (${f.category})`).join("\n")}`
                        : "",
                    ]
                      .filter(Boolean)
                      .join("\n"),
                  })
                }
              >
                Send to AI
              </button>
            ) : null}
          </div>

          {onRefetchKeyword ? (
            <div className="overview-metric-box" style={{ marginTop: "0.75rem" }}>
              <strong>Targeted refetch by role / keyword</strong>
              <p className="panel-note">
                Seed a read-only re-crawl around discovered roles or surfaces (e.g. admin, user, manager, auth):
              </p>
              <div className="keyword-chips">
                {discoveredKeywords.map((kw) => (
                  <button
                    key={kw}
                    type="button"
                    className="button button-secondary"
                    disabled={scanning}
                    onClick={() => onRefetchKeyword(kw)}
                  >
                    Refetch “{kw}”
                  </button>
                ))}
                <input
                  type="text"
                  className="endpoint-search"
                  style={{ minWidth: "150px" }}
                  aria-label="Custom refetch keyword"
                  placeholder="Custom keyword…"
                  value={customKeyword}
                  onChange={(e) => setCustomKeyword(e.target.value)}
                />
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={scanning || customKeyword.trim() === ""}
                  onClick={() => {
                    onRefetchKeyword(customKeyword);
                    setCustomKeyword("");
                  }}
                >
                  Refetch
                </button>
              </div>
            </div>
          ) : null}

          {crawl?.challengeDetected ? (
            <div className="scope-banner" role="status" style={{ marginTop: "0.75rem" }}>
              <strong>Anti-bot challenge detected ({crawl.challengeDetected.provider})</strong>
              <p>
                {crawl.challengeDetected.reason} Mapper stopped crawling blocked routes politely and did not attempt to bypass the challenge.
              </p>
            </div>
          ) : null}

          {crawl?.tls || crawl?.wafDetected || crawl?.hostingProfile || highFindings.length > 0 ? (
            <div className="overview-metric-box" style={{ marginTop: "0.75rem" }}>
              <p className="panel-note">
                {crawl?.hostingProfile ? (
                  <>
                    <strong>Hosting / Edge:</strong> {crawl.hostingProfile.label} ({crawl.hostingProfile.evidence})
                    {crawl.hostingProfile.adapted ? " · Adaptive pacing active" : ""}
                    {" · "}
                  </>
                ) : null}
                {crawl?.tls ? (
                  <>
                    <strong>TLS:</strong> {crawl.tls.protocol ?? "—"} · {crawl.tls.cipher ?? "—"} · Issuer:{" "}
                    {crawl.tls.issuer ?? "—"} · Valid until: {crawl.tls.validTo ?? "—"}
                    {" · "}
                  </>
                ) : null}
                {crawl?.wafDetected ? (
                  <>
                    <strong>WAF/Throttle:</strong> {crawl.wafDetected}
                    {" · "}
                  </>
                ) : null}
                {highFindings.length > 0 ? (
                  <span className="severity-badge severity-high">
                    Regression watch: {highFindings.length} high/medium finding(s)
                  </span>
                ) : null}
              </p>
              {crawl?.hostingProfile ? (
                <p className="panel-note" style={{ marginTop: "0.25rem" }}>
                  Strategy: {crawl.hostingProfile.strategySummary}
                </p>
              ) : null}
            </div>
          ) : null}

          {scanning ? (
            <div className="progress-banner" role="status" aria-live="polite">
              <div>
                <strong>
                  Crawl in progress{progress?.hostingProfileLabel ? ` · ${progress.hostingProfileLabel}` : ""}
                </strong>
                <p className="panel-note">
                  {progress
                    ? `${progress.pagesCrawled} pages crawled · ${progress.queueSize} queued · ${progress.routesFound} routes · ${progress.resourcesFound} resources`
                    : "Starting guarded crawl…"}
                </p>
                {progress ? <p className="panel-note cell-url">Current: {progress.currentUrl}</p> : null}
              </div>
              <button type="button" className="button button-secondary" onClick={onCancel}>
                Cancel crawl
              </button>
            </div>
          ) : null}

          {crawl?.coverage ? (
            <section className="capture-coverage" aria-label="Capture coverage">
              <h2>Capture coverage</h2>
              <div className="coverage-grid"><span>Attempted <strong>{crawl.coverage.attempted}</strong></span><span>Fetched <strong>{crawl.coverage.fetched}</strong></span><span>Failed/blocked <strong>{crawl.coverage.failed}</strong></span><span>Skipped <strong>{crawl.coverage.skipped}</strong></span><span>Capped <strong>{crawl.coverage.capped}</strong></span></div>
              {crawl.coverage.reasons.map((reason) => <p className="panel-note" key={reason}>{reason}</p>)}
              <p className="panel-note">Skipped counts are currently only reported when the crawler can identify a deliberate skip. A zero does not imply every candidate was fetched.</p>
            </section>
          ) : null}

          {coverageSuggestions.length > 0 ? <section className="capture-coverage" aria-label="Coverage-guided rescan suggestions"><h2>Coverage-guided rescan suggestions ({coverageSuggestions.length})</h2><p className="panel-note">Suggestions come from failed fetches, unobserved route candidates, or work left queued at cancellation. Starting one creates a separate child scan using the existing guarded crawl.</p><div className="form-actions"><button type="button" className="button button-primary" disabled={scanning || !onRescanSeeds} onClick={() => onRescanSeeds?.(coverageSuggestions.map((item) => item.url))}>Rescan all suggestions</button></div><ul className="result-list">{coverageSuggestions.map((item) => <li key={item.url}><span className="kind-badge">{item.kind}</span> <strong className="cell-url">{item.url}</strong><p className="panel-note">{item.reason}</p><button type="button" className="button button-secondary" disabled={scanning || !onRescanSeeds} onClick={() => onRescanSeeds?.([item.url])}>Rescan this candidate</button></li>)}</ul></section> : null}

          <div className="overview-grid">
            <button type="button" className="overview-card" onClick={() => onNavigate("structure")}>
              <span className="overview-label">Routes</span>
              <strong className="overview-value">{routesCount}</strong>
              <span className="overview-sub">{crawl?.pages.length ?? 0} pages fetched</span>
            </button>
            <button type="button" className="overview-card" onClick={() => onNavigate("resources")}>
              <span className="overview-label">Resources</span>
              <strong className="overview-value">{resourcesCount}</strong>
              <span className="overview-sub">{crawl?.components.length ?? 0} components</span>
            </button>
            <button type="button" className="overview-card" onClick={() => onNavigate("endpoints")}>
              <span className="overview-label">Endpoints</span>
              <strong className="overview-value">{endpointsCount}</strong>
              <span className="overview-sub">{sourceMapsCount} unpacked source maps</span>
            </button>
            <button type="button" className="overview-card" onClick={() => onNavigate("findings")}>
              <span className="overview-label">Findings</span>
              <strong className="overview-value">{findings.length}</strong>
              <span className="overview-sub">{highFindings.length} high / medium</span>
            </button>
          </div>

          <div className="overview-metrics-row">
            <div className="overview-metric-box">
              <h2>Average session ARC score</h2>
              {avgArc === null ? (
                <p className="panel-note">No pages scored yet.</p>
              ) : (
                <>
                  <div className="arc-gauge-track" role="progressbar" aria-valuenow={avgArc} aria-valuemin={0} aria-valuemax={100}>
                    <div className="arc-gauge-fill" style={{ width: `${avgArc}%` }} />
                  </div>
                  <p className="panel-note">
                    <strong>{avgArc}%</strong> average reconstruction confidence across {crawl?.pages.length ?? 0} pages.
                  </p>
                </>
              )}
            </div>

            <div className="overview-metric-box">
              <h2>Rendering architecture</h2>
              <p className="panel-note">
                CSR: <strong>{renderingCounts.csr}</strong> · SSR: <strong>{renderingCounts.ssr}</strong> · Hybrid:{" "}
                <strong>{renderingCounts.hybrid}</strong> · Unknown: <strong>{renderingCounts.unknown}</strong>
              </p>
            </div>
          </div>

          {findings.length > 0 ? (
            <section className="overview-section" aria-labelledby="overview-findings-title">
              <h2 id="overview-findings-title">Key findings</h2>
              <ul className="result-list">
                {findings.slice(0, 5).map((finding, idx) => (
                  <li key={`${finding.title}-${idx}`}>
                    <span className={`severity-badge severity-${finding.severity}`}>{finding.severity}</span>{" "}
                    <strong>{finding.title}</strong>
                    {finding.detail ? <p className="panel-note">{finding.detail}</p> : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {recent.length > 0 ? (
        <section className="overview-section" aria-labelledby="overview-recent-title">
          <h2 id="overview-recent-title">Recent sessions</h2>
          <ul className="result-list">
            {recent.map((entry) => (
              <li key={entry.sessionId} className="overview-recent-row">
                <div>
                  <strong className="cell-url">{entry.targetUrl}</strong>
                  <p className="panel-note">
                    {formatTime(entry.startedAt)} · {entry.localScopeEnabled ? "Local scope" : "Public scope"}
                  </p>
                </div>
                <button type="button" className="button button-secondary" onClick={() => onOpenSession(entry)}>
                  Open
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
