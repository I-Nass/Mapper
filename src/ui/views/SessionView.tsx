import { useState } from "react";

import { analyseExposure } from "../../core/exposure/detect.ts";
import type { CrawlResult } from "../../core/discovery/crawler.ts";
import { buildUrlList } from "../../core/report/urlList.ts";
import { CopyButton } from "../components/CopyButton.tsx";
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
  crawl?: CrawlResult | null;
  scanning?: boolean;
}

/** A session view. The chip stays visible on every view (Section 25.5). */
export function SessionView({ session, view, result = null, crawl = null, scanning = false }: SessionPanelProps) {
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
      {scanning ? <p className="panel-note">Crawling the target…</p> : null}
      {!scanning && failure !== null ? <p className="panel-note">Scan failed: {failure}</p> : null}
      {!scanning && hasData ? renderView(view, session, result, crawl) : null}
      {!scanning && !hasData ? (
        <p className="empty-state">No data yet. Start a scan on the New scan tab.</p>
      ) : null}
    </section>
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
function FindingEvidence({ finding }: { finding: EvidenceView }) {
  const [shown, setShown] = useState(false);
  const canReveal = finding.redacted && finding.reveal !== null && finding.reveal !== "";

  if (!canReveal) {
    return <p className="panel-note">Evidence: {finding.evidence ?? "none"}</p>;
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
    </p>
  );
}

function renderView(
  view: keyof typeof TITLES,
  session: SessionView,
  result: ScanResult | null,
  crawl: CrawlResult | null,
) {
  if (view === "structure") {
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

  if (view === "resources") {
    if (crawl !== null && crawl.resources.length > 0) {
      const kinds = ["html", "css", "js", "image", "font", "manifest", "sourcemap", "other"] as const;
      const groups = kinds
        .map((kind) => ({ kind, items: crawl.resources.filter((resource) => resource.kind === kind) }))
        .filter((group) => group.items.length > 0);
      const urlList = buildUrlList({ baseUrl: session.targetUrl, routes: crawl.routes, resources: crawl.resources });
      return (
        <>
          <p className="panel-note">
            {crawl.resources.length} resources across the crawl
            {crawl.duplicates ? `, ${crawl.duplicates} duplicate page${crawl.duplicates === 1 ? "" : "s"} skipped` : ""}.
          </p>
          <div className="form-actions resource-actions">
            <CopyButton label="Copy all URLs" value={urlList} />
          </div>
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

  const findings =
    crawl !== null && crawl.findings.length > 0
      ? crawl.findings
      : analyseExposure({
          resources: (result?.resources ?? []).map((resource) => ({ url: resource.url, kind: resource.kind })),
          bodies: result === null ? new Map() : new Map([[result.finalUrl, result.html]]),
        });

  return (
    <>
      <p className="panel-note">
        {result !== null ? `Status ${result.status}. ` : ""}
        {crawl !== null
          ? `${crawl.routes.length} routes, ${crawl.resources.length} resources, ${crawl.components.length} components. `
          : ""}
        {findings.length} exposure findings.
      </p>
      {findings.length > 0 ? (
        <ul className="result-list">
          {findings.map((finding, index) => (
            <li key={`${finding.category}-${index}`}>
              <strong>{finding.title}</strong>{" "}
              <span className={`confidence-badge confidence-${finding.severity}`}>{finding.severity}</span>
              <p className="panel-note">{finding.detail}</p>
              <FindingEvidence finding={finding} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="panel-note">No exposure finding in the fetched pages.</p>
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
    </>
  );
}
