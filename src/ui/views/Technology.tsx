import { useMemo, useState } from "react";

import { auditAccessibility, extractSeoMetadata } from "../../core/exposure/posture.ts";
import { checkLibraryAdvisories, findUnversionedLibraryHints } from "../../core/technology/advisories.ts";
import { detectTechnologies } from "../../core/technology/detect.ts";
import { parseSignaturePack } from "../../core/technology/signaturePack.ts";
import type { Signature } from "../../core/technology/signatures.ts";
import type { CrawlResult } from "../../core/discovery/crawler.ts";
import type { TrackerMatch } from "../../core/discovery/parseJsAdvanced.ts";
import type { AiContextItem } from "../../core/ai/assistant.ts";
import type { ScanResult } from "../scanBrowser.ts";
import type { SessionView } from "../session.ts";
import { buildEvidenceIndex } from "../../core/evidence/index.ts";
import { SourceContextDrawer } from "../components/SourceContextDrawer.tsx";
import { EvidenceAnnotation } from "../components/EvidenceAnnotation.tsx";

interface TechnologyProps {
  session: SessionView | null;
  result: ScanResult | null;
  crawl?: CrawlResult | null;
  onOpenCodeFlow?: (query: string) => void;
  onRefetchResource?: (url: string, maxResponseBytes: number) => Promise<unknown>;
  onSendToAi?: (item: AiContextItem) => void;
}

export function Technology({ session, result, crawl = null, onOpenCodeFlow, onRefetchResource, onSendToAi }: TechnologyProps) {
  const [extraSignatures, setExtraSignatures] = useState<Signature[]>([]);
  const [packNote, setPackNote] = useState<string | null>(null);
  const [selectedTracker, setSelectedTracker] = useState<TrackerMatch | null>(null);

  const matches = useMemo(() => {
    if (result === null && crawl === null) {
      return [];
    }
    const seen = new Set<string>();
    const resources = [
      ...(result?.resources.map((resource) => ({ url: resource.url })) ?? []),
      ...(crawl?.resources.map((resource) => ({ url: resource.url })) ?? []),
    ].filter((resource) => {
      if (seen.has(resource.url)) return false;
      seen.add(resource.url);
      return true;
    });

    const bodies = crawl?.bodies ?? {};
    const jsParts: string[] = [];
    const cssParts: string[] = [];
    for (const resource of crawl?.resources ?? []) {
      const text = bodies[resource.url];
      if (typeof text !== "string") continue;
      if (resource.kind === "js") jsParts.push(text);
      if (resource.kind === "css") cssParts.push(text);
    }

    return detectTechnologies(
      {
        html: result?.html,
        js: jsParts.join("\n"),
        css: cssParts.join("\n"),
        headers: crawl?.responseHeaders,
        resources,
      },
      extraSignatures,
    );
  }, [result, crawl, extraSignatures]);
  const evidenceIndex = useMemo(() => crawl ? buildEvidenceIndex(crawl, matches.map((match) => ({ ...match, confidence: match.confidence as "observed" | "inferred" | "reconstructed" | "partial" | "unavailable" }))) : [], [crawl, matches]);

  const advisories = useMemo(
    () => checkLibraryAdvisories(crawl?.resources ?? result?.resources ?? [], crawl?.bodies ?? {}),
    [crawl, result],
  );
  const libraryHints = useMemo(() => findUnversionedLibraryHints(crawl?.resources ?? result?.resources ?? [], advisories), [crawl, result, advisories]);

  const primaryHtml = useMemo(() => {
    if (result?.html) return result.html;
    const bodies = crawl?.bodies ?? {};
    const firstHtml = (crawl?.resources ?? []).find((r) => r.kind === "html" && typeof bodies[r.url] === "string");
    return firstHtml ? (bodies[firstHtml.url] ?? "") : "";
  }, [result, crawl]);

  const a11yIssues = useMemo(() => auditAccessibility(primaryHtml), [primaryHtml]);
  const seo = useMemo(() => (primaryHtml ? extractSeoMetadata(primaryHtml) : null), [primaryHtml]);
  const trackers = crawl?.trackers ?? [];
  const hasData = result !== null || (crawl !== null && crawl.resources.length > 0);

  if (session === null) {
    return (
      <section className="panel" aria-labelledby="technology-title">
        <h1 id="technology-title">Technology</h1>
        <p className="panel-note">Start a session to identify frontend technologies.</p>
      </section>
    );
  }

  return (
    <section className="panel panel-wide" aria-labelledby="technology-title">
      <h1 id="technology-title">Technology, Libraries &amp; Metadata</h1>
      <p className="panel-note">
        A match needs a signature. A file name alone does not declare a framework. Every match lists its evidence.
      </p>

      <div className="endpoint-controls">
        <label className="button button-secondary">
          Load custom signature pack (.json)
          <input
            type="file"
            accept=".json"
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void file.text().then((raw) => {
                try {
                  const sigs = parseSignaturePack(raw);
                  setExtraSignatures(sigs);
                  setPackNote(`Loaded ${sigs.length} custom signature(s).`);
                } catch (err) {
                  setPackNote(err instanceof Error ? err.message : String(err));
                }
              });
            }}
          />
        </label>
        {packNote ? <span className="panel-note">{packNote}</span> : null}
        {onSendToAi && matches.length > 0 ? (
          <button
            type="button"
            className="button button-secondary"
            onClick={() =>
              onSendToAi({
                id: `tech:${session.sessionId}`,
                kind: "technology",
                title: `Stack (${matches.length} detected)`,
                content: `Target: ${session.targetUrl}\nDetected technologies:\n${matches.map((m) => `- ${m.name} (${m.category}): ${(m.evidence ?? []).join(", ")}`).join("\n")}`,
              })
            }
          >
            Send Stack to AI
          </button>
        ) : null}
      </div>

      {!hasData ? (
        <p className="empty-state">No scan data yet. Start a scan on the New scan tab.</p>
      ) : (
        <>
          <h2>Frameworks &amp; Integrations ({matches.length})</h2>
          {matches.length === 0 ? (
            <p className="empty-state">No technology signature matched.</p>
          ) : (
            <ul className="result-list technology-list">
              {matches.map((match) => (
                <li key={match.name}>
                  <strong>{match.name}</strong>{" "}
                  <span className={`confidence-badge confidence-${match.confidence}`}>{match.confidence}</span>
                  <p className="panel-note">{match.category}. Evidence: {match.evidence.join(", ")}. Evidence record: <code>{evidenceIndex.find((entry) => entry.id === `technology:${match.name}`)?.id ?? "not indexed"}</code>.</p>
                  <EvidenceAnnotation sessionId={session?.dbSessionId} evidenceId={`technology:${match.name}`} />
                </li>
              ))}
            </ul>
          )}

          <h2>Library Versions &amp; Advisories ({advisories.length})</h2>
          {advisories.length === 0 ? (
            <p className="panel-note">No versioned library patterns matched in captured resources. This is not evidence that no vulnerable dependencies exist.</p>
          ) : (
            <ul className="result-list">
              {advisories.map((adv) => (
                <li key={`${adv.library}-${adv.version}`}>
                  <span className={`severity-badge severity-${adv.severity}`}>{adv.severity}</span>{" "}
                  <strong>
                    {adv.library} {adv.version}
                  </strong>
                  <p className="panel-note">
                    {adv.advisory ?? "No known outdated advisory in offline list."} ·{" "}
                    <span className="cell-url">{adv.sourceUrl}</span>
                  </p>
                </li>
              ))}
            </ul>
          )}
          <p className="panel-note">Offline advisory rules: small built-in rule set; results are not a complete dependency or CVE audit.</p>
          <h3>Library resource hints without a version ({libraryHints.length})</h3>
          {libraryHints.length === 0 ? <p className="panel-note">No unversioned library names were recognized in resource paths.</p> : (
            <ul className="result-list">
              {libraryHints.map((hint) => <li key={`${hint.library}:${hint.sourceUrl}`}><strong>{hint.library}</strong><p className="panel-note">Resource-name hint only; version not identified · <span className="cell-url">{hint.sourceUrl}</span></p></li>)}
            </ul>
          )}

          <h2>Third-Party Trackers &amp; SaaS ({trackers.length})</h2>
          {trackers.length === 0 ? (
            <p className="panel-note">No third-party tracker or SaaS SDK signatures matched.</p>
          ) : (
            <ul className="result-list">
              {trackers.map((t) => (
                <li key={t.name}>
                  <span className="kind-badge">{t.category}</span> <strong>{t.name}</strong>
                  <p className="panel-note">
                    Signature: {t.evidence} · {t.confidence ?? "inferred"} evidence{t.line ? ` · line ${t.line}` : ""} · <span className="cell-url">{t.sourceUrl}</span>
                  </p>
                  {t.matchedText ? <p className="panel-note">Matched text: <code>{t.matchedText}</code></p> : null}
                  {t.context ? <details><summary>Detection context</summary><pre className="encoding-decoder-output">{t.context}</pre></details> : null}
                  <p className="panel-note">Evidence record: <code>{evidenceIndex.find((entry) => entry.id === `tracker:${t.name}:${t.sourceUrl}`)?.id ?? "not indexed"}</code></p>
                  <button type="button" className="button button-secondary" onClick={() => setSelectedTracker(t)}>Inspect source and trace</button>
                </li>
              ))}
            </ul>
          )}

          {selectedTracker ? (
            <SourceContextDrawer
              sourceUrl={selectedTracker.sourceUrl}
              body={crawl?.bodies?.[selectedTracker.sourceUrl] ?? null}
              targetLine={selectedTracker.line ?? null}
              highlightText={selectedTracker.matchedText ?? selectedTracker.evidence}
              onClose={() => setSelectedTracker(null)}
              onTraceCodeFlow={onOpenCodeFlow}
              onRefetchResource={onRefetchResource}
            />
          ) : null}

          <h2>Accessibility &amp; SEO Audit</h2>
          {a11yIssues.length === 0 ? (
            <p className="panel-note">No passive WCAG issues detected on the primary HTML document.</p>
          ) : (
            <ul className="result-list">
              {a11yIssues.map((issue, idx) => (
                <li key={`${issue.rule}-${idx}`}>
                  <span className={`severity-badge severity-${issue.severity}`}>{issue.severity}</span>{" "}
                  <strong>{issue.rule}</strong>: {issue.detail}
                </li>
              ))}
            </ul>
          )}
          {seo !== null ? (
            <div className="overview-metric-box">
              <p className="panel-note">
                <strong>SEO:</strong> Title: {seo.title ?? "—"} · Canonical: {seo.canonical ?? "—"} · OpenGraph tags:{" "}
                {Object.keys(seo.openGraph).length} · Twitter tags: {Object.keys(seo.twitter).length} · JSON-LD blocks:{" "}
                {seo.jsonLdCount}
              </p>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
