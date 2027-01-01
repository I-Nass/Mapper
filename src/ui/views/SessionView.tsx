import { useEffect, useMemo, useState } from "react";

import type { AiContextItem } from "../../core/ai/assistant.ts";
import { analyseVulnerabilityIndicators, type VulnerabilityIndicator } from "../../core/analysis/vulnIndicators.ts";
import type { WhiteboxCorrelationResult } from "../../core/analysis/whiteboxCorrelate.ts";
import { buildFrameworkChecklists } from "../../core/exposure/checklists.ts";
import { analyseExposure } from "../../core/exposure/detect.ts";
import { analyseCsp, gradeSecurityHeaders } from "../../core/exposure/posture.ts";
import {
  applySuppressionRules,
  evaluateCustomRules,
  type CustomRegexRule,
  type SuppressionRule,
} from "../../core/exposure/rules.ts";
import type { CrawlResult, DiscoveredFinding } from "../../core/discovery/crawler.ts";
import { searchFetchedBodies } from "../../core/discovery/searchBodies.ts";
import { updateFindingNote, updateFindingStatus, type FindingStatus } from "../../core/db/artifactRepository.ts";
import { detectTechnologies } from "../../core/technology/detect.ts";
import { buildEvidenceIndex } from "../../core/evidence/index.ts";
import { readSavedView, writeSavedView } from "../savedViews.ts";
import { renderSarifReport } from "../../core/report/sarif.ts";
import { buildUrlList } from "../../core/report/urlList.ts";
import { CopyButton } from "../components/CopyButton.tsx";
import { ScopeChip, chipLabel } from "../components/ScopeChip.tsx";
import { SourceContextDrawer } from "../components/SourceContextDrawer.tsx";
import { EncodingDecoder } from "../components/EncodingDecoder.tsx";
import { EvidenceAnnotation } from "../components/EvidenceAnnotation.tsx";
import { getDatabase } from "../db.ts";
import { downloadFile } from "../download.ts";
import { reportInputFromSession } from "../reportAdapter.ts";
import type { ScanResult } from "../scanBrowser.ts";
import { formatTime, type SessionView as SessionRecord } from "../session.ts";

const TITLES = {
  structure: "Structure",
  resources: "Resources",
  findings: "Findings",
} as const;

interface SessionPanelProps {
  session: SessionRecord | null;
  view: keyof typeof TITLES;
  result?: ScanResult | null;
  crawl?: CrawlResult | null;
  scanning?: boolean;
  onOpenCodeFlow?: (query: string) => void;
  onRefetchResource?: (url: string, maxResponseBytes: number) => Promise<unknown>;
  onSendToAi?: (item: AiContextItem) => void;
  onDecodeValue?: (value: string) => void;
}

/** A session view. The chip stays visible on every view (Section 25.5). */
export function SessionView({
  session,
  view,
  result = null,
  crawl = null,
  scanning = false,
  onOpenCodeFlow,
  onRefetchResource,
  onSendToAi,
  onDecodeValue,
}: SessionPanelProps) {
  const title = TITLES[view];
  const hasData = result !== null || crawl !== null;

  if (session === null) {
    return (
      <section className="panel" aria-labelledby="empty-view-title">
        <h1 id="empty-view-title">{title}</h1>
        <p className="panel-note">Start a session on the New scan tab to fill this view.</p>
      </section>
    );
  }

  const failure = result !== null && result.error !== null ? result.error : null;

  return (
    <section className="panel panel-wide" aria-labelledby="session-view-title">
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
      {scanning ? <p className="panel-note">Crawling the target…</p> : null}
      {!scanning && failure !== null ? <p className="panel-note">Scan failed: {failure}</p> : null}
      {!scanning && hasData ? (
        view === "resources" ? (
          <ResourcesBody session={session} result={result} crawl={crawl} onOpenCodeFlow={onOpenCodeFlow} onRefetchResource={onRefetchResource} onSendToAi={onSendToAi} />
        ) : view === "findings" ? (
          <FindingsBody session={session} result={result} crawl={crawl} onOpenCodeFlow={onOpenCodeFlow} onRefetchResource={onRefetchResource} onSendToAi={onSendToAi} onDecodeValue={onDecodeValue} />
        ) : (
          <StructureFallback result={result} crawl={crawl} />
        )
      ) : null}
      {!scanning && !hasData ? (
        <p className="empty-state">No data yet. Start a scan on the New scan tab.</p>
      ) : null}
    </section>
  );
}

function StructureFallback({ result, crawl }: { result: ScanResult | null; crawl: CrawlResult | null }) {
  const links = result?.links ?? [];
  return (
    <>
      <p className="panel-note">
        {crawl?.routes.length ?? links.length} routes across {crawl?.pages.length ?? 1} page
        {(crawl?.pages.length ?? 1) === 1 ? "" : "s"}. Open the Structure tab for the tree.
      </p>
      <ul className="result-list">
        {links.slice(0, 100).map((link, index) => (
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

function ResourcesBody({
  session,
  result,
  crawl,
  onOpenCodeFlow,
  onRefetchResource,
  onSendToAi,
}: {
  session: SessionRecord;
  result: ScanResult | null;
  crawl: CrawlResult | null;
  onOpenCodeFlow?: (query: string) => void;
  onRefetchResource?: (url: string, maxResponseBytes: number) => Promise<unknown>;
  onSendToAi?: (item: AiContextItem) => void;
}) {
  const saved = readSavedView(`resources:${session.sessionId}`, { mimeFilter: "all", sizeFilter: "all" as const, duplicatesOnly: false, bodySearch: "", bodyRegex: false, showHeaders: false });
  const [mimeFilter, setMimeFilter] = useState(saved.mimeFilter);
  const [sizeFilter, setSizeFilter] = useState<"all" | "small" | "medium" | "large">(saved.sizeFilter);
  const [duplicatesOnly, setDuplicatesOnly] = useState(saved.duplicatesOnly);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [refetchStatus, setRefetchStatus] = useState<Record<string, { summary: string; diffPreview: string | null }>>({});
  const [activeDiffUrl, setActiveDiffUrl] = useState<string | null>(null);
  const [refetchingUrl, setRefetchingUrl] = useState<string | null>(null);
  const [bodySearch, setBodySearch] = useState(saved.bodySearch);
  const [bodyRegex, setBodyRegex] = useState(saved.bodyRegex);
  const [showHeaders, setShowHeaders] = useState(saved.showHeaders);

  useEffect(() => writeSavedView(`resources:${session.sessionId}`, { mimeFilter, sizeFilter, duplicatesOnly, bodySearch, bodyRegex, showHeaders }), [session.sessionId, mimeFilter, sizeFilter, duplicatesOnly, bodySearch, bodyRegex, showHeaders]);

  const bodies = crawl?.bodies ?? {};
  const bodyHits = useMemo(
    () => searchFetchedBodies(bodies, bodySearch, bodyRegex, 50),
    [bodies, bodySearch, bodyRegex],
  );

  const shaCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of crawl?.resources ?? []) {
      if (r.sha256) counts.set(r.sha256, (counts.get(r.sha256) ?? 0) + 1);
    }
    return counts;
  }, [crawl]);

  const mimeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of crawl?.resources ?? []) {
      if (r.contentType) set.add(r.contentType.split(";")[0].trim());
    }
    return [...set].sort();
  }, [crawl]);

  if (crawl !== null && crawl.resources.length > 0) {
    const filtered = crawl.resources.filter((r) => {
      if (mimeFilter !== "all" && !(r.contentType ?? "").includes(mimeFilter)) return false;
      if (sizeFilter === "small" && (r.bytes ?? 0) >= 10_000) return false;
      if (sizeFilter === "medium" && ((r.bytes ?? 0) < 10_000 || (r.bytes ?? 0) > 100_000)) return false;
      if (sizeFilter === "large" && (r.bytes ?? 0) <= 100_000) return false;
      if (duplicatesOnly && (!r.sha256 || (shaCounts.get(r.sha256) ?? 0) < 2)) return false;
      return true;
    });

    const kinds = ["html", "css", "js", "image", "font", "manifest", "sourcemap", "other"] as const;
    const groups = kinds
      .map((kind) => ({ kind, items: filtered.filter((resource) => resource.kind === kind) }))
      .filter((group) => group.items.length > 0);
    const urlList = buildUrlList({ baseUrl: session.targetUrl, routes: crawl.routes, resources: crawl.resources });
    const previewBody = previewUrl !== null ? bodies[previewUrl] ?? null : null;

    return (
      <>
        <p className="panel-note">
          {filtered.length} of {crawl.resources.length} resources
          {crawl.duplicates ? `, ${crawl.duplicates} duplicate page${crawl.duplicates === 1 ? "" : "s"} skipped` : ""}.
        </p>

        <div className="endpoint-controls">
          <div className="form-actions resource-actions">
            <CopyButton label="Copy all URLs" value={urlList} />
          </div>
          <label>
            MIME{" "}
            <select aria-label="Filter by MIME type" value={mimeFilter} onChange={(e) => setMimeFilter(e.target.value)}>
              <option value="all">All</option>
              {mimeOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label>
            Size{" "}
            <select
              aria-label="Filter by byte size"
              value={sizeFilter}
              onChange={(e) => setSizeFilter(e.target.value as "all" | "small" | "medium" | "large")}
            >
              <option value="all">All</option>
              <option value="small">&lt; 10 KB</option>
              <option value="medium">10–100 KB</option>
              <option value="large">&gt; 100 KB</option>
            </select>
          </label>
          <label className="structure-filter">
            <input type="checkbox" checked={duplicatesOnly} onChange={(e) => setDuplicatesOnly(e.target.checked)} />
            Duplicate SHA-256 only
          </label>
        </div>

        {activeDiffUrl !== null && refetchStatus[activeDiffUrl]?.diffPreview ? (
          <div className="resource-preview-drawer" role="region" aria-label="Single-file refetch diff">
            <div className="visual-pane-header">
              <strong className="cell-url">Single-File Refetch Diff: {activeDiffUrl}</strong>
              <button type="button" className="button button-secondary" onClick={() => setActiveDiffUrl(null)}>
                Close
              </button>
            </div>
            <pre className="code-preview">{refetchStatus[activeDiffUrl].diffPreview}</pre>
          </div>
        ) : null}

        {previewUrl !== null ? (
          <SourceContextDrawer
            sourceUrl={previewUrl}
            body={previewBody}
            onClose={() => setPreviewUrl(null)}
            onTraceCodeFlow={onOpenCodeFlow}
            onRefetchResource={onRefetchResource}
            onSendToAi={onSendToAi}
          />
        ) : null}

        <details className="advanced-section">
          <summary>Full-text search across fetched bodies &amp; HTTP header/redirect replay</summary>
          <div className="endpoint-controls">
            <input
              type="search"
              className="endpoint-search"
              aria-label="Search across all fetched bodies"
              placeholder="Search JS, HTML, CSS, JSON…"
              value={bodySearch}
              onChange={(e) => setBodySearch(e.target.value)}
            />
            <label className="structure-filter">
              <input type="checkbox" checked={bodyRegex} onChange={(e) => setBodyRegex(e.target.checked)} />
              Regex
            </label>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setShowHeaders((v) => !v)}
            >
              {showHeaders ? "Hide response headers" : "Show response headers"}
            </button>
          </div>
          {bodySearch.trim() !== "" ? (
            bodyHits.length === 0 ? (
              <p className="panel-note">No matches in fetched bodies.</p>
            ) : (
              <ul className="result-list">
                {bodyHits.map((hit, i) => (
                  <li key={`${hit.url}-${hit.line}-${i}`}>
                    <strong className="cell-url">{hit.url}</strong> · line {hit.line}
                    <pre className="code-preview">{hit.snippet}</pre>
                  </li>
                ))}
              </ul>
            )
          ) : null}
          {showHeaders ? (
            <pre className="code-preview">
              {JSON.stringify(crawl.responseHeaders ?? {}, null, 2)}
            </pre>
          ) : null}
        </details>

        {(crawl.ssrStates?.length ?? 0) > 0 || (crawl.workersAndWasm?.length ?? 0) > 0 ? (
          <details className="advanced-section">
            <summary>
              SSR Hydration State ({crawl.ssrStates?.length ?? 0}) &amp; Workers/Wasm ({crawl.workersAndWasm?.length ?? 0})
            </summary>
            {crawl.ssrStates?.map((blob, idx) => (
              <div key={`ssr-${idx}`} style={{ marginTop: "0.5rem" }}>
                <strong>
                  {blob.framework} ({blob.keys.join(", ")})
                </strong>{" "}
                <span className="panel-note cell-url">{blob.sourceUrl}</span>
                <pre className="code-preview">{blob.preview}</pre>
              </div>
            ))}
            {crawl.workersAndWasm && crawl.workersAndWasm.length > 0 ? (
              <ul className="result-list">
                {crawl.workersAndWasm.map((ww, idx) => (
                  <li key={`ww-${idx}`}>
                    <span className="kind-badge">{ww.kind}</span> <strong className="cell-url">{ww.target}</strong>{" "}
                    <span className="panel-note cell-url">({ww.sourceUrl})</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </details>
        ) : null}

        {groups.map((group) => (
          <div key={group.kind}>
            <h2>
              {group.kind} ({group.items.length})
            </h2>
            <ul className="result-list">
              {group.items.slice(0, 100).map((item, index) => (
                <li key={`${item.url}-${index}`} className="resource-row">
                  <a href={item.url} target="_blank" rel="noreferrer">
                    {item.url}
                  </a>
                  <span className="resource-meta">
                    {item.bytes !== null ? `${item.bytes} B` : ""}
                    {item.sha256 ? ` · ${item.sha256.slice(0, 8)}` : ""}
                  </span>
                  {typeof bodies[item.url] === "string" ? (
                    <button type="button" className="button button-secondary" onClick={() => setPreviewUrl(item.url)}>
                      Inspect
                    </button>
                  ) : null}
                  {onRefetchResource && !item.url.includes(".map#") ? (
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={refetchingUrl === item.url}
                      onClick={() => {
                        setRefetchingUrl(item.url);
                        void Promise.resolve(onRefetchResource(item.url, 5 * 1024 * 1024))
                          .then((res) => {
                            const parsed =
                              res && typeof res === "object" && "summary" in res
                                ? (res as { summary: string; diffPreview: string | null })
                                : { summary: typeof res === "string" ? res : "Refetched & re-analysed", diffPreview: null };
                            setRefetchStatus((prev) => ({ ...prev, [item.url]: parsed }));
                          })
                          .catch((err) => {
                            setRefetchStatus((prev) => ({
                              ...prev,
                              [item.url]: { summary: err instanceof Error ? err.message : String(err), diffPreview: null },
                            }));
                          })
                          .finally(() => setRefetchingUrl((cur) => (cur === item.url ? null : cur)));
                      }}
                    >
                      {refetchingUrl === item.url ? "Re-analysing…" : "Refetch & Re-analyse"}
                    </button>
                  ) : null}
                  {refetchStatus[item.url] ? (
                    <>
                      <span className="kind-badge">{refetchStatus[item.url].summary}</span>
                      {refetchStatus[item.url].diffPreview ? (
                        <button
                          type="button"
                          className="button button-compact button-secondary"
                          onClick={() => setActiveDiffUrl(item.url)}
                        >
                          View diff
                        </button>
                      ) : null}
                    </>
                  ) : null}
                  <EvidenceAnnotation sessionId={session.dbSessionId} evidenceId={`resource:${item.url}`} />
                  {onOpenCodeFlow && item.kind === "js" ? (
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => onOpenCodeFlow(item.url.split(/[#/]/).pop() ?? item.url)}
                    >
                      Code Flow →
                    </button>
                  ) : null}
                  <CopyButton value={item.url} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </>
    );
  }

  const resources = result?.resources ?? [];
  const groups = {
    image: resources.filter((item) => item.kind === "image"),
    script: resources.filter((item) => item.kind === "script"),
    style: resources.filter((item) => item.kind === "style"),
  };
  return (
    <>
      <p className="panel-note">
        {resources.length} resources: {groups.image.length} images, {groups.script.length} scripts,{" "}
        {groups.style.length} styles.
      </p>
      {Object.entries(groups).map(([kind, items]) =>
        items.length === 0 ? null : (
          <div key={kind}>
            <h2>{kind}</h2>
            <ul className="result-list">
              {items.slice(0, 100).map((item, index) => (
                <li key={`${item.url}-${index}`} className="resource-row">
                  <a href={item.url} target="_blank" rel="noreferrer">
                    {item.url}
                  </a>
                  <CopyButton value={item.url} />
                </li>
              ))}
            </ul>
          </div>
        ),
      )}
    </>
  );
}

interface EvidenceView {
  evidence: string | null;
  redacted: boolean;
  reveal: string | null;
}

/**
 * Evidence line with an on-demand reveal. The redacted text stays the default;
 * the raw value is only shown after an explicit click (Section 5.5).
 */
function FindingEvidence({ finding, onDecode }: { finding: EvidenceView; onDecode: (value: string) => void }) {
  const [shown, setShown] = useState(false);
  const canReveal = finding.redacted && finding.reveal !== null && finding.reveal !== "";

  if (!canReveal) {
    return (
      <p className="panel-note">
        Evidence: {finding.evidence ?? "none"}{" "}
        {finding.evidence ? <button type="button" className="button button-secondary button-compact" onClick={() => onDecode(finding.evidence!)}>Decode evidence</button> : null}
      </p>
    );
  }

  return (
    <p className="panel-note">
      Evidence: {shown ? <code className="reveal-value">{finding.reveal}</code> : finding.evidence}{" "}
      <button
        type="button"
        className="button button-secondary"
        aria-pressed={shown}
        onClick={() => setShown((value) => !value)}
      >
        {shown ? "Hide" : "Reveal"}
      </button>
      {shown ? <button type="button" className="button button-secondary button-compact" onClick={() => onDecode(finding.reveal!)}>Decode revealed value</button> : null}
    </p>
  );
}

function FindingsBody({
  session,
  result,
  crawl,
  onOpenCodeFlow,
  onRefetchResource,
  onSendToAi,
  onDecodeValue,
}: {
  session: SessionRecord;
  result: ScanResult | null;
  crawl: CrawlResult | null;
  onOpenCodeFlow?: (query: string) => void;
  onRefetchResource?: (url: string, maxResponseBytes: number) => Promise<unknown>;
  onSendToAi?: (item: AiContextItem) => void;
  onDecodeValue?: (value: string) => void;
}) {
  const evidenceIndex = useMemo(() => crawl ? buildEvidenceIndex(crawl) : [], [crawl]);
  const saved = readSavedView(`findings:${session.sessionId}`, { severityFilter: "all" as const, categoryFilter: "all", locationFilter: "", indicatorConfidence: "all" as const, showSourceComments: false });
  const [severityFilter, setSeverityFilter] = useState<"all" | "high" | "medium" | "low" | "info">(saved.severityFilter);
  const [categoryFilter, setCategoryFilter] = useState<string>(saved.categoryFilter);
  const [locationFilter, setLocationFilter] = useState<string>(saved.locationFilter);
  const [showSourceComments, setShowSourceComments] = useState<boolean>(saved.showSourceComments === true);
  const [statuses, setStatuses] = useState<Record<string, FindingStatus>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [noteSavedKey, setNoteSavedKey] = useState<string | null>(null);
  const [inspectContext, setInspectContext] = useState<{
    sourceUrl: string;
    line?: number | null;
    highlightText?: string | null;
  } | null>(null);
  const [customPattern, setCustomPattern] = useState("");
  const [customRules, setCustomRules] = useState<CustomRegexRule[]>([]);
  const [suppressPattern, setSuppressPattern] = useState("");
  const [suppressions, setSuppressions] = useState<SuppressionRule[]>([]);
  const [indicatorConfidence, setIndicatorConfidence] = useState<"all" | "observed" | "inferred">(saved.indicatorConfidence);
  const [whiteboxDir, setWhiteboxDir] = useState("");
  const [whiteboxResult, setWhiteboxResult] = useState<WhiteboxCorrelationResult | null>(null);
  const [whiteboxError, setWhiteboxError] = useState<string | null>(null);
  const [decoderSeed, setDecoderSeed] = useState<{ value: string; key: number } | null>(null);

  useEffect(() => writeSavedView(`findings:${session.sessionId}`, { severityFilter, categoryFilter, locationFilter, indicatorConfidence, showSourceComments }), [session.sessionId, severityFilter, categoryFilter, locationFilter, indicatorConfidence, showSourceComments]);

  const indicators: VulnerabilityIndicator[] = useMemo(() => {
    if (crawl?.indicators && crawl.indicators.length > 0) return crawl.indicators;
    if (crawl === null && result === null) return [];
    return analyseVulnerabilityIndicators({
      targetUrl: session.targetUrl,
      resources: (crawl?.resources ?? result?.resources ?? []).map((r) => ({ url: r.url, kind: r.kind })),
      bodies: crawl?.bodies ?? (result ? { [result.finalUrl]: result.html } : {}),
      endpoints: crawl?.endpoints,
      routes: crawl?.routes,
      headers: crawl?.responseHeaders,
      realtimeEvents: crawl?.realtimeEvents,
      graphqlOperations: crawl?.graphqlOperations,
    });
  }, [crawl, result, session.targetUrl]);

  const filteredIndicators = useMemo(
    () =>
      indicators.filter((ind) =>
        indicatorConfidence === "all" ? true : ind.confidence === indicatorConfidence,
      ),
    [indicators, indicatorConfidence],
  );

  const headerGrade = useMemo(
    () => (crawl?.responseHeaders ? gradeSecurityHeaders(crawl.responseHeaders) : null),
    [crawl],
  );
  const cspAnalysis = useMemo(() => {
    const hdr = crawl?.responseHeaders?.["content-security-policy"] ?? crawl?.responseHeaders?.["Content-Security-Policy"];
    return analyseCsp(hdr);
  }, [crawl]);

  const checklistItems = useMemo(() => {
    const techs = detectTechnologies({
      html: result?.html ?? "",
      headers: crawl?.responseHeaders,
      resources: (crawl?.resources ?? result?.resources ?? []).map((r) => ({ url: r.url })),
    });
    return buildFrameworkChecklists(techs.map((t) => t.name));
  }, [crawl, result]);

  const routeHeaderEntries = useMemo(
    () => Object.entries(crawl?.routeHeaders ?? {}).slice(0, 30),
    [crawl],
  );

  const slowestPages = useMemo(
    () =>
      [...(crawl?.pages ?? [])]
        .filter((p) => typeof p.durationMs === "number")
        .sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0))
        .slice(0, 8),
    [crawl],
  );

  const rawFindings: DiscoveredFinding[] =
    crawl !== null && crawl.findings.length > 0
      ? crawl.findings
      : analyseExposure({
          resources: (result?.resources ?? []).map((resource) => ({ url: resource.url, kind: resource.kind })),
          bodies: result === null ? new Map() : new Map([[result.finalUrl, result.html]]),
        });

  const baseFindings = useMemo(() => {
    const custom = evaluateCustomRules(crawl?.bodies, customRules);
    return applySuppressionRules([...rawFindings, ...custom], suppressions);
  }, [rawFindings, crawl, customRules, suppressions]);

  const categories = useMemo(
    () => [...new Set(baseFindings.map((f) => f.category))].sort(),
    [baseFindings],
  );

  const filtered = useMemo(
    () => {
      const q = locationFilter.trim().toLowerCase();
      return baseFindings.filter((f) => {
        if (!showSourceComments && f.category === "source-comment") return false;
        if (severityFilter !== "all" && f.severity !== severityFilter) return false;
        if (categoryFilter !== "all" && f.category !== categoryFilter) return false;
        if (q !== "" && !(f.sourceUrl ?? "").toLowerCase().includes(q) && !f.title.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      });
    },
    [baseFindings, severityFilter, categoryFilter, locationFilter, showSourceComments],
  );

  async function handleTriage(finding: DiscoveredFinding, nextStatus: FindingStatus): Promise<void> {
    const key = `${finding.title}|${finding.evidence ?? ""}`;
    setStatuses((prev) => ({ ...prev, [key]: nextStatus }));
    if (session.dbSessionId) {
      try {
        const db = await getDatabase();
        await updateFindingStatus(db, session.dbSessionId, finding.title, finding.evidence, nextStatus);
      } catch (err) {
        console.warn("Could not persist finding triage status.", err);
      }
    }
  }

  async function handleSaveNote(finding: DiscoveredFinding): Promise<void> {
    const key = `${finding.title}|${finding.evidence ?? ""}`;
    const value = notes[key] ?? finding.note ?? "";
    setNoteSavedKey(key);
    if (session.dbSessionId) {
      try {
        const db = await getDatabase();
        await updateFindingNote(db, session.dbSessionId, finding.title, finding.evidence, value);
      } catch (err) {
        console.warn("Could not persist finding note.", err);
      }
    }
    window.setTimeout(() => setNoteSavedKey((cur) => (cur === key ? null : cur)), 1500);
  }

  function handleExportSarif(): void {
    const baseInput = reportInputFromSession(session);
    const sarif = renderSarifReport({
      ...baseInput,
      artifacts: {
        routes: [],
        resources: [],
        technologies: [],
        reconstructions: [],
        findings: filtered.map((f) => ({
          category: f.category,
          severity: f.severity,
          title: f.title,
          evidence: f.evidence,
          redacted: f.redacted,
          sourceUrl: f.sourceUrl,
          line: f.line,
          column: f.column,
        })),
      },
    });
    downloadFile("mapper-findings.sarif.json", [sarif], "application/sarif+json;charset=utf-8");
  }

  return (
    <>
      <p className="panel-note">
        {result !== null ? `Status ${result.status}. ` : ""}
        {crawl !== null
          ? `${crawl.routes.length} routes, ${crawl.resources.length} resources, ${crawl.components.length} components. `
          : ""}
        {filtered.length} of {baseFindings.length} exposure findings.
      </p>

      <div className="endpoint-controls">
        <label>
          Severity{" "}
          <select
            aria-label="Filter findings by severity"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as "all" | "high" | "medium" | "low" | "info")}
          >
            <option value="all">All</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
            <option value="info">Info</option>
          </select>
        </label>
        <label>
          Category{" "}
          <select
            aria-label="Filter findings by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">All</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </label>
        <input
          type="search"
          className="endpoint-search"
          aria-label="Filter findings by file URL or title"
          placeholder="Filter by file URL or title…"
          value={locationFilter}
          onChange={(e) => setLocationFilter(e.target.value)}
        />
        <label className="checkbox-label">
          <input type="checkbox" checked={showSourceComments} onChange={(event) => setShowSourceComments(event.target.checked)} />
          Show source comments <span className="panel-note">(low confidence; hidden by default)</span>
        </label>
        <button type="button" className="button button-secondary" onClick={handleExportSarif}>
          Export SARIF
        </button>
      </div>

      {headerGrade !== null ? (
        <div className="overview-metric-box">
          <strong>
            Security Header Grade: <span className="grade-badge">{headerGrade.grade}</span> ({headerGrade.score}/100)
          </strong>
          <p className="panel-note">
            {headerGrade.checks.map((c) => `${c.header}: ${c.present ? "Present" : "Absent"}`).join(" · ")}
          </p>
          {cspAnalysis && cspAnalysis.weaknesses.length > 0 ? (
            <p className="panel-note">
              <strong>CSP weaknesses:</strong> {cspAnalysis.weaknesses.join("; ")}
            </p>
          ) : null}
        </div>
      ) : null}

      <EncodingDecoder seed={decoderSeed} />

      <details className="advanced-section">
        <summary>Custom regex rules ({customRules.length}) &amp; suppression rules ({suppressions.length})</summary>
        <div className="endpoint-controls">
          <input
            type="text"
            className="endpoint-search"
            aria-label="Custom regex pattern"
            placeholder="Add regex pattern (e.g. INTERNAL_KEY_\w+)"
            value={customPattern}
            onChange={(e) => setCustomPattern(e.target.value)}
          />
          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              if (customPattern.trim() === "") return;
              setCustomRules((prev) => [
                ...prev,
                { id: String(Date.now()), name: `Custom: ${customPattern.trim()}`, pattern: customPattern.trim(), severity: "medium" },
              ]);
              setCustomPattern("");
            }}
          >
            Add custom rule
          </button>
          <input
            type="text"
            className="endpoint-search"
            aria-label="Suppression pattern"
            placeholder="Suppress findings matching…"
            value={suppressPattern}
            onChange={(e) => setSuppressPattern(e.target.value)}
          />
          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              if (suppressPattern.trim() === "") return;
              setSuppressions((prev) => [...prev, { id: String(Date.now()), pattern: suppressPattern.trim() }]);
              setSuppressPattern("");
            }}
          >
            Suppress
          </button>
        </div>
      </details>

      {inspectContext !== null ? (
        <SourceContextDrawer
          sourceUrl={inspectContext.sourceUrl}
          body={crawl?.bodies?.[inspectContext.sourceUrl] ?? null}
          targetLine={inspectContext.line}
          highlightText={inspectContext.highlightText}
          onClose={() => setInspectContext(null)}
          onTraceCodeFlow={onOpenCodeFlow}
          onRefetchResource={onRefetchResource}
          onSendToAi={onSendToAi}
        />
      ) : null}

      {routeHeaderEntries.length > 0 ? (
        <details className="advanced-section">
          <summary>Per-Route Security Header Matrix ({routeHeaderEntries.length} routes)</summary>
          <div className="header-matrix-wrap">
            <table className="header-matrix-table">
              <thead>
                <tr>
                  <th>Route</th>
                  <th>CSP</th>
                  <th>HSTS</th>
                  <th>X-Frame-Options</th>
                  <th>X-Content-Type</th>
                  <th>Referrer-Policy</th>
                </tr>
              </thead>
              <tbody>
                {routeHeaderEntries.map(([rPath, hdrs]) => {
                  const flag = (k: string) => (hdrs[k] ? "✓" : "—");
                  return (
                    <tr key={rPath}>
                      <td><code>{rPath}</code></td>
                      <td>{flag("content-security-policy")}</td>
                      <td>{flag("strict-transport-security")}</td>
                      <td>{flag("x-frame-options")}</td>
                      <td>{flag("x-content-type-options")}</td>
                      <td>{flag("referrer-policy")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}

      {(crawl?.anomalies?.length ?? 0) > 0 || slowestPages.length > 0 ? (
        <details className="advanced-section">
          <summary>
            Response-Time &amp; Anomaly Outliers ({crawl?.anomalies?.length ?? 0} anomalies)
          </summary>
          {crawl?.anomalies && crawl.anomalies.length > 0 ? (
            <ul className="result-list">
              {crawl.anomalies.map((a, i) => (
                <li key={`anom-${i}`}>
                  <span className="severity-badge severity-medium">{a.kind}</span>{" "}
                  <strong className="cell-url">{a.url}</strong> — {a.detail}
                </li>
              ))}
            </ul>
          ) : null}
          {slowestPages.length > 0 ? (
            <p className="panel-note">
              Slowest pages: {slowestPages.map((p) => `${new URL(p.url).pathname || "/"} (${p.durationMs}ms)`).join(" · ")}
            </p>
          ) : null}
        </details>
      ) : null}

      {checklistItems.length > 0 ? (
        <details className="advanced-section">
          <summary>Framework-Specific Security Checklist ({checklistItems.length} checks)</summary>
          <ul className="result-list">
            {checklistItems.map((item) => (
              <li key={item.id}>
                <span className={`severity-badge severity-${item.severity}`}>{item.severity}</span>{" "}
                <span className="kind-badge">{item.framework}</span> <strong>{item.title}</strong>
                <p className="panel-note">{item.check}</p>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {filtered.length > 0 ? (
        <ul className="result-list">
          {filtered.map((finding, index) => {
            const key = `${finding.title}|${finding.evidence ?? ""}`;
            const currentStatus = statuses[key] ?? finding.status ?? "open";
            return (
              <li key={`${finding.category}-${index}`}>
                <span className={`severity-badge severity-${finding.severity}`}>{finding.severity}</span>{" "}
                <span className="kind-badge">{finding.category}</span>{" "}
                {typeof finding.confidenceScore === "number" ? (
                  <span className="kind-badge">confidence {finding.confidenceScore}%</span>
                ) : null}{" "}
                <strong>{finding.title}</strong>
                <span className="panel-note"> Evidence record: <code>{evidenceIndex.find((record) => record.kind === "finding" && record.title === finding.title)?.id ?? "not indexed"}</code></span>
                <div className="triage-row">
                  <label>
                    Status{" "}
                    <select
                      aria-label={`Triage status for ${finding.title}`}
                      value={currentStatus}
                      onChange={(e) => void handleTriage(finding, e.target.value as FindingStatus)}
                    >
                      <option value="open">Open</option>
                      <option value="verified">Verified</option>
                      <option value="false-positive">False positive</option>
                    </select>
                  </label>
                </div>
                <p className="panel-note">{finding.detail}</p>
                {finding.sourceUrl ? (
                  <p className="panel-note">
                    Location: <a className="cell-url" href={finding.sourceUrl} target="_blank" rel="noreferrer">{finding.sourceUrl}</a>
                    {finding.line !== null && finding.line !== undefined
                      ? ` · line ${finding.line}${finding.column ? `, col ${finding.column}` : ""}`
                      : ""}{" "}
                    <CopyButton label="Copy URL" value={finding.sourceUrl} />{" "}
                    {crawl?.bodies?.[finding.sourceUrl] ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() =>
                          setInspectContext({
                            sourceUrl: finding.sourceUrl!,
                            line: finding.line,
                            highlightText: finding.reveal ?? finding.evidence,
                          })
                        }
                      >
                        Inspect context
                      </button>
                    ) : null}{" "}
                    {onOpenCodeFlow ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => onOpenCodeFlow(finding.sourceUrl!.split(/[#/]/).pop() ?? finding.title)}
                      >
                        Trace in Code Flow →
                      </button>
                    ) : null}{" "}
                    {onSendToAi ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() =>
                          onSendToAi({
                            id: `finding:${finding.title}:${finding.sourceUrl ?? ""}`,
                            kind: "finding",
                            title: `[${finding.severity}] ${finding.title}`,
                            content: `Category: ${finding.category}\nDetail: ${finding.detail ?? ""}\nLocation: ${finding.sourceUrl ?? ""}${finding.line ? `:${finding.line}` : ""}\nEvidence: ${finding.evidence ?? ""}`,
                            findingRef: { title: finding.title, evidence: finding.evidence },
                          })
                        }
                      >
                        Send to AI
                      </button>
                    ) : null}{" "}
                    {onDecodeValue && (finding.reveal || finding.evidence) ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => onDecodeValue(finding.reveal ?? finding.evidence ?? "")}
                      >
                        Decode
                      </button>
                    ) : null}
                  </p>
                ) : null}
                <FindingEvidence finding={finding} onDecode={(value) => setDecoderSeed({ value, key: Date.now() })} />
                <EvidenceAnnotation sessionId={session.dbSessionId} evidenceId={`finding:${finding.category}:${finding.title}:${finding.sourceUrl ?? ""}`} />
                <div className="triage-note-row">
                  <input
                    type="text"
                    className="triage-note-input"
                    aria-label={`Analyst note for ${finding.title}`}
                    placeholder="Private triage or remediation note (saved locally & included in Markdown reports)…"
                    value={notes[key] ?? finding.note ?? ""}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [key]: e.target.value }))}
                  />
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => void handleSaveNote(finding)}
                  >
                    {noteSavedKey === key ? "Saved" : "Save note"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="panel-note">No matching exposure findings.</p>
      )}
      {result !== null && result.forms.length > 0 ? (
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

      <section style={{ marginTop: "1.5rem" }} aria-labelledby="vuln-indicators-title">
        <h2 id="vuln-indicators-title">Vulnerability &amp; Susceptibility Indicators ({filteredIndicators.length})</h2>
        <p className="panel-note">
          Passive static analysis over fetched client code, endpoints, and headers. <strong>Observed</strong> items are
          directly visible client-side patterns; <strong>inferred</strong> items are server-side surface leads requiring
          authorized verification.
        </p>
        <div className="view-toggle" role="group" aria-label="Filter indicators by confidence">
          {(["all", "observed", "inferred"] as const).map((c) => (
            <button
              key={c}
              type="button"
              className={`button ${indicatorConfidence === c ? "button-primary" : "button-secondary"}`}
              aria-pressed={indicatorConfidence === c}
              onClick={() => setIndicatorConfidence(c)}
            >
              {c}
            </button>
          ))}
        </div>
        {filteredIndicators.length === 0 ? (
          <p className="panel-note">No matching vulnerability indicators for this filter.</p>
        ) : (
          <ul className="result-list">
            {filteredIndicators.map((ind) => (
              <li key={ind.id}>
                <span className={`severity-badge severity-${ind.severity}`}>{ind.severity}</span>{" "}
                <span className={`confidence-badge confidence-${ind.confidence}`}>{ind.confidence}</span>{" "}
                <span className="kind-badge">{ind.cwe}</span> <strong>{ind.title}</strong>
                <p className="panel-note">{ind.detail}</p>
                {ind.sourceUrl ? (
                  <p className="panel-note">
                    Location: <span className="cell-url">{ind.sourceUrl}</span>
                    {ind.line ? ` · line ${ind.line}${ind.column ? `, col ${ind.column}` : ""}` : ""}{" "}
                    {crawl?.bodies?.[ind.sourceUrl] ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() =>
                          setInspectContext({
                            sourceUrl: ind.sourceUrl!,
                            line: ind.line,
                            highlightText: ind.evidence,
                          })
                        }
                      >
                        Inspect context
                      </button>
                    ) : null}{" "}
                    {onOpenCodeFlow ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() => onOpenCodeFlow(ind.sourceUrl!.split(/[#/]/).pop() ?? ind.title)}
                      >
                        Trace in Code Flow →
                      </button>
                    ) : null}{" "}
                    {onSendToAi ? (
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={() =>
                          onSendToAi({
                            id: `indicator:${ind.id}`,
                            kind: "indicator",
                            title: `[${ind.cwe}] ${ind.title}`,
                            content: `Severity: ${ind.severity} (${ind.confidence})\nDetail: ${ind.detail}\nLocation: ${ind.sourceUrl ?? ""}${ind.line ? `:${ind.line}` : ""}\nEvidence: ${ind.evidence}\nRemediation: ${ind.remediation}`,
                          })
                        }
                      >
                        Send to AI
                      </button>
                    ) : null}
                  </p>
                ) : null}
                <p className="panel-note">
                  Evidence: <code>{ind.evidence}</code>
                </p>
                <p className="panel-note">
                  <strong>Verify / Remediate:</strong> {ind.remediation}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="advanced-section">
        <summary>Optional Local White-Box Source Correlator (Desktop App)</summary>
        <p className="panel-note">
          Point Mapper at an authorized local backend repository (PHP, Node/TS, Python, C#, Go, Ruby) to correlate
          discovered frontend endpoints with backend route handlers and auth middleware.
        </p>
        <div className="endpoint-controls">
          <input
            type="text"
            className="endpoint-search"
            aria-label="Local backend repository path"
            placeholder="C:\path\to\backend-repo"
            value={whiteboxDir}
            onChange={(e) => setWhiteboxDir(e.target.value)}
          />
          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              const api = (
                window as unknown as {
                  electronAPI?: { selectDirectory?: () => Promise<string | null> };
                }
              ).electronAPI;
              if (!api?.selectDirectory) {
                setWhiteboxError("Native folder picker is available in the Electron desktop app.");
                return;
              }
              void api.selectDirectory().then((chosen) => {
                if (chosen) {
                  setWhiteboxDir(chosen);
                  setWhiteboxError(null);
                }
              });
            }}
          >
            Browse folder…
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => {
              if (whiteboxDir.trim() === "") return;
              const api = (
                window as unknown as {
                  electronAPI?: { whiteboxCorrelate?: (payload: unknown) => Promise<WhiteboxCorrelationResult> };
                }
              ).electronAPI;
              if (!api?.whiteboxCorrelate) {
                setWhiteboxError("Local white-box correlation is available in the Electron desktop app.");
                return;
              }
              setWhiteboxError(null);
              const endpoints = [
                ...(crawl?.endpoints ?? []).map((e) => e.url),
                ...(crawl?.routes ?? []).map((r) => r.path),
              ];
              void api
                .whiteboxCorrelate({ rootDir: whiteboxDir.trim(), endpoints })
                .then((res) => setWhiteboxResult(res))
                .catch((err) => setWhiteboxError(err instanceof Error ? err.message : String(err)));
            }}
          >
            Correlate local repo
          </button>
        </div>
        {whiteboxError ? <p className="panel-note">{whiteboxError}</p> : null}
        {whiteboxResult ? (
          <div>
            <p className="panel-note">
              Scanned {whiteboxResult.filesScanned} file(s) · {whiteboxResult.correlatedRoutes.length} route match(es) ·{" "}
              {whiteboxResult.staticFindings.length} backend static finding(s).
            </p>
            {whiteboxResult.correlatedRoutes.length > 0 ? (
              <ul className="result-list">
                {whiteboxResult.correlatedRoutes.slice(0, 40).map((m, i) => (
                  <li key={`wb-r-${i}`}>
                    <strong>{m.endpoint}</strong> → <code>{m.file}:{m.line}</code>{" "}
                    <span className={`severity-badge severity-${m.hasAuthGuard ? "info" : "medium"}`}>
                      {m.hasAuthGuard ? "auth guard seen" : "no auth guard near route"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {whiteboxResult.staticFindings.length > 0 ? (
              <ul className="result-list">
                {whiteboxResult.staticFindings.slice(0, 40).map((f, i) => (
                  <li key={`wb-f-${i}`}>
                    <span className={`severity-badge severity-${f.severity}`}>{f.severity}</span>{" "}
                    <span className="kind-badge">{f.cwe}</span> <strong>{f.title}</strong> —{" "}
                    <code>{f.file}:{f.line}</code>
                    <p className="panel-note">{f.remediation}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </details>
    </>
  );
}
