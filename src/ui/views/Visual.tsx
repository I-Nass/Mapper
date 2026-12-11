import { useEffect, useMemo, useState } from "react";

import { scoreArc } from "../../core/visual/arc.ts";
import { buildReconBundle, type ReconMode } from "../../core/visual/bundle.ts";
import type { Device } from "../../core/visual/reconstruct.ts";
import type { RouteEvidence } from "../../core/visual/routeEvidence.ts";
import type { CrawlResult } from "../../core/discovery/crawler.ts";
import type { SessionView } from "../session.ts";
import { evidenceFromCrawl, fetchRouteEvidence } from "../routeEvidence.ts";
import { ReconstructionPreview } from "../components/ReconstructionPreview.tsx";

interface VisualProps {
  session: SessionView | null;
  crawl?: CrawlResult | null;
  route: string | null;
}

const MODES: ReadonlyArray<{ id: ReconMode; label: string; note: string }> = [
  { id: "inert", label: "Inert JS", note: "JavaScript shown as text. Nothing runs." },
  { id: "css", label: "Apply CSS", note: "Found stylesheets applied. No code runs." },
  { id: "execute", label: "Attempt to execute", note: "Runs the found JavaScript in a locked frame." },
];

/** Turn a route path into the absolute URL Mapper fetches. */
function absolute(ref: string, base: string): string {
  try {
    return new URL(ref, base).toString();
  } catch {
    return ref;
  }
}

function setPreviewNetworkLock(on: boolean): void {
  const api = (
    window as unknown as {
      electronAPI?: { setPreviewNetworkLock?: (value: boolean) => Promise<boolean> };
    }
  ).electronAPI;
  void api?.setPreviewNetworkLock?.(on);
}

export function Visual({ session, crawl = null, route }: VisualProps) {
  const [device, setDevice] = useState<Device>("desktop");
  const [customSize, setCustomSize] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(1280);
  const [viewportHeight, setViewportHeight] = useState(800);
  const [mode, setMode] = useState<ReconMode>("inert");
  const [consent, setConsent] = useState(false);
  const [sideBySide, setSideBySide] = useState(true);
  const [showDomDiff, setShowDomDiff] = useState(false);
  const [evidence, setEvidence] = useState<RouteEvidence | null>(null);
  const [loading, setLoading] = useState(false);

  const routeUrl = useMemo(
    () => (session === null || route === null ? null : absolute(route, session.targetUrl)),
    [session, route],
  );

  // Prefer the body the crawl already holds. Otherwise fetch the route on
  // demand, so a route that was never crawled (or a session reloaded from the
  // database) still gets real evidence instead of an empty page.
  useEffect(() => {
    if (route === null || routeUrl === null || session === null) {
      setEvidence(null);
      setLoading(false);
      return;
    }

    const held = evidenceFromCrawl(crawl, route);
    if (held !== null) {
      setEvidence(held);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setEvidence(null);
    setLoading(true);
    void (async () => {
      const fetched = await fetchRouteEvidence({
        url: routeUrl,
        localScope: session.localScopeEnabled,
        localScopeReason: session.localScopeReason,
      });
      if (!cancelled) {
        setEvidence(fetched);
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [route, routeUrl, crawl, session]);

  const bundle = useMemo(() => {
    if (route === null || evidence === null || evidence.error !== null) {
      return null;
    }
    return buildReconBundle(
      route,
      {
        title: evidence.title,
        html: evidence.html,
        links: evidence.links,
        forms: evidence.forms,
        resources: evidence.resources.map((resource) => ({ url: resource.url, kind: resource.kind })),
        observed: evidence.status > 0,
        base: evidence.finalUrl,
        css: evidence.css,
        scripts: evidence.scripts,
        media: evidence.media,
      },
      mode,
      device,
    );
  }, [route, evidence, mode, device]);

  // Offline wireframe synthesis for unavailable / unauthenticated routes using
  // JS/CSS bundle evidence from the crawl when direct fetch failed.
  const offlineSynthesis = useMemo(() => {
    if (route === null || crawl === null) return null;
    if (evidence !== null && evidence.error === null) return null;
    const cssParts: string[] = [];
    const bodies = crawl.bodies ?? {};
    for (const r of crawl.resources) {
      if (r.kind === "css" && typeof bodies[r.url] === "string") {
        cssParts.push(bodies[r.url] as string);
      }
    }
    const compNames = crawl.components.slice(0, 16).map((c) => c.name);
    const synthHtml = `<header><h1>${route}</h1></header><nav>${crawl.routes
      .slice(0, 8)
      .map((r) => `<a href="${r.path}">${r.path}</a>`)
      .join(" ")}</nav><main><section><h2>Inferred Components</h2><ul>${compNames
      .map((n) => `<li>${n}</li>`)
      .join("")}</ul></section></main>`;
    return buildReconBundle(
      route,
      {
        title: `${route} (Offline synthesis)`,
        html: synthHtml,
        links: crawl.routes.slice(0, 8).map((r) => r.path),
        forms: 0,
        resources: crawl.resources.map((r) => ({ url: r.url, kind: r.kind })),
        observed: false,
        base: session?.targetUrl ?? "https://example.com",
        css: cssParts.join("\n"),
        scripts: [],
        media: [],
      },
      mode === "execute" ? "css" : mode,
      device,
    );
  }, [route, crawl, evidence, session, mode, device]);

  const staticHtml = route !== null ? (crawl?.staticBodies?.[route] ?? null) : null;
  const domDiffSummary = useMemo(() => {
    if (staticHtml === null || evidence === null || evidence.html === "") return null;
    const staticLen = staticHtml.length;
    const dynamicLen = evidence.html.length;
    const delta = dynamicLen - staticLen;
    return {
      staticLen,
      dynamicLen,
      delta,
      staticSnippet: staticHtml.slice(0, 1200),
      dynamicSnippet: evidence.html.slice(0, 1200),
    };
  }, [staticHtml, evidence]);

  const arc = useMemo(() => {
    if (route === null || evidence === null || evidence.error !== null) {
      return null;
    }
    return scoreArc({
      hasHtml: evidence.html.trim() !== "",
      textLines: evidence.links.length,
      hasCss: evidence.css.trim() !== "",
      assets: evidence.resources.filter((resource) => resource.kind === "image").length,
      observed: evidence.status > 0,
      routeKnown: true,
    });
  }, [route, evidence]);

  // Execute mode is the only mode that may reach the network. Lock it while it shows.
  const executing = mode === "execute" && consent;
  useEffect(() => {
    setPreviewNetworkLock(executing);
    return () => setPreviewNetworkLock(false);
  }, [executing]);

  // A new route starts the execute consent over.
  useEffect(() => {
    setConsent(false);
  }, [route]);

  if (session === null) {
    return (
      <section className="panel" aria-labelledby="visual-title">
        <h1 id="visual-title">Visual Reconstruction</h1>
        <p className="panel-note">Start a session and select a route in Structure.</p>
      </section>
    );
  }

  const failed = evidence !== null && evidence.error !== null;
  const ready = route !== null && bundle !== null;
  const screenshotBase64 =
    route !== null ? (crawl?.screenshots?.[route] ?? crawl?.screenshots?.[evidence?.finalUrl ?? ""] ?? null) : null;

  return (
    <section className="panel panel-wide" aria-labelledby="visual-title">
      <h1 id="visual-title">Visual Reconstruction</h1>
      <p className="panel-note">
        Route {route ?? "not selected"}. Mapper shows only evidence-backed sections. A missing section stays a placeholder.
      </p>

      {route === null ? (
        <p className="empty-state">Select a route in the Structure view to open its reconstruction.</p>
      ) : loading ? (
        <p className="panel-note">Fetching this route through the guard…</p>
      ) : failed && offlineSynthesis === null ? (
        <div className="blocked-message" role="note">
          <strong>Mapper could not fetch this route</strong>
          <p>{evidence?.error}</p>
        </div>
      ) : !ready && offlineSynthesis === null ? (
        <p className="empty-state">No evidence was returned for this route.</p>
      ) : (
        <>
          {failed && offlineSynthesis !== null ? (
            <div className="scope-banner" role="note">
              <strong>Offline wireframe synthesis</strong>
              <p>
                Direct fetch failed ({evidence?.error}). Showing an inferred wireframe built from crawled CSS and JS component evidence.
              </p>
            </div>
          ) : null}

          <div className="view-toggle" role="group" aria-label="Preview device">
            {(["desktop", "tablet", "mobile"] as const).map((entry) => (
              <button
                key={entry}
                type="button"
                className={`button ${!customSize && device === entry ? "button-primary" : "button-secondary"}`}
                onClick={() => {
                  setCustomSize(false);
                  setDevice(entry);
                  setViewportWidth(entry === "desktop" ? 1280 : entry === "tablet" ? 768 : 390);
                  setViewportHeight(entry === "desktop" ? 800 : entry === "tablet" ? 1024 : 844);
                }}
              >
                {entry}
              </button>
            ))}
            <button
              type="button"
              className={`button ${customSize ? "button-primary" : "button-secondary"}`}
              onClick={() => setCustomSize((v) => !v)}
            >
              Custom ({viewportWidth}×{viewportHeight})
            </button>
          </div>

          {customSize ? (
            <div className="auth-cookie-row">
              <div>
                <label htmlFor="vp-width">Width (px)</label>
                <input
                  id="vp-width"
                  type="number"
                  min={240}
                  max={2560}
                  value={viewportWidth}
                  onChange={(e) => setViewportWidth(Math.max(240, Math.min(2560, Number(e.target.value) || 1280)))}
                />
              </div>
              <div>
                <label htmlFor="vp-height">Height (px)</label>
                <input
                  id="vp-height"
                  type="number"
                  min={240}
                  max={2560}
                  value={viewportHeight}
                  onChange={(e) => setViewportHeight(Math.max(240, Math.min(2560, Number(e.target.value) || 800)))}
                />
              </div>
            </div>
          ) : null}

          <div className="view-toggle" role="group" aria-label="Reconstruction mode">
            {MODES.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`button ${mode === entry.id ? "button-primary" : "button-secondary"}`}
                aria-pressed={mode === entry.id}
                onClick={() => setMode(entry.id)}
              >
                {entry.label}
              </button>
            ))}
          </div>
          <p className="panel-note">{MODES.find((entry) => entry.id === mode)?.note}</p>

          {(() => {
            const activeBundle = bundle ?? offlineSynthesis!;
            return (
              <>
                <p className="panel-note">
                  Classification: <strong>{activeBundle.classification}</strong>. Scripts found: {activeBundle.scriptCount}. Media
                  referenced: {evidence?.media.length ?? 0}.
                </p>

                {activeBundle.missing.length > 0 ? (
                  <div className="blocked-message" role="note">
                    <strong>Missing evidence</strong>
                    <p>{activeBundle.missing.join(", ")}.</p>
                  </div>
                ) : null}

                {domDiffSummary !== null ? (
                  <div className="form-actions">
                    <button
                      type="button"
                      className="button button-secondary"
                      aria-pressed={showDomDiff}
                      onClick={() => setShowDomDiff((v) => !v)}
                    >
                      {showDomDiff ? "Hide static vs. Playwright DOM diff" : "Show static vs. Playwright DOM diff"}
                    </button>
                  </div>
                ) : null}

                {showDomDiff && domDiffSummary !== null ? (
                  <div className="visual-compare">
                    <div className="visual-pane">
                      <strong>Static HTML ({domDiffSummary.staticLen} chars)</strong>
                      <pre className="code-preview">{domDiffSummary.staticSnippet}</pre>
                    </div>
                    <div className="visual-pane">
                      <strong>
                        Playwright DOM ({domDiffSummary.dynamicLen} chars,{" "}
                        {domDiffSummary.delta >= 0 ? `+${domDiffSummary.delta}` : domDiffSummary.delta})
                      </strong>
                      <pre className="code-preview">{domDiffSummary.dynamicSnippet}</pre>
                    </div>
                  </div>
                ) : null}

                {mode === "execute" ? (
                  <div className="blocked-message" role="note">
                    <strong>This runs third-party code</strong>
                    <p>
                      Mapper bundles the site's own JavaScript and runs it in a frame with no network access and a
                      throwaway origin. It may fail or show nothing. Only continue for a target you are authorised to test.
                    </p>
                    <label className="consent">
                      <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                      I understand and want to attempt execution.
                    </label>
                  </div>
                ) : null}

                <div
                  className={screenshotBase64 !== null && sideBySide ? "visual-compare" : undefined}
                  style={customSize ? { maxWidth: `${viewportWidth}px` } : undefined}
                >
                  <div className="visual-pane">
                    {screenshotBase64 !== null ? (
                      <div className="visual-pane-header">
                        <strong>Sanitized reconstruction</strong>
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => setSideBySide((v) => !v)}
                        >
                          {sideBySide ? "Stack view" : "Side-by-side"}
                        </button>
                      </div>
                    ) : null}
                    <ReconstructionPreview
                      document={activeBundle.document}
                      mode={mode === "execute" && !consent ? "css" : activeBundle.mode}
                      title={`Reconstruction of ${route}`}
                    />
                  </div>

                  {screenshotBase64 !== null ? (
                    <div className="visual-pane">
                      <div className="visual-pane-header">
                        <strong>Headless browser screenshot (Playwright)</strong>
                        <button
                          type="button"
                          className="button button-secondary"
                          onClick={() => {
                            const bytes = Uint8Array.from(atob(screenshotBase64), (c) => c.charCodeAt(0));
                            const blob = new Blob([bytes], { type: "image/png" });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement("a");
                            a.href = url;
                            a.download = `mapper-screenshot-${route.replace(/[^a-z0-9]+/gi, "_")}.png`;
                            a.click();
                            URL.revokeObjectURL(url);
                          }}
                        >
                          Download PNG
                        </button>
                      </div>
                      <img
                        className="visual-screenshot"
                        src={`data:image/png;base64,${screenshotBase64}`}
                        alt={`Playwright screenshot of ${route}`}
                      />
                    </div>
                  ) : null}
                </div>
              </>
            );
          })()}

          {arc !== null ? (
            <section className="arc-panel" aria-labelledby="arc-title">
              <h2 id="arc-title">ARC confidence</h2>
              <dl className="arc-grid">
                <div><dt>Structural</dt><dd>{Math.round(arc.structural * 100)}%</dd></div>
                <div><dt>Visual</dt><dd>{Math.round(arc.visual * 100)}%</dd></div>
                <div><dt>Resource</dt><dd>{Math.round(arc.resource * 100)}%</dd></div>
                <div><dt>Route</dt><dd>{Math.round(arc.route * 100)}%</dd></div>
              </dl>
              <p className="panel-note">Overall: {arc.overall}.</p>
              <ul className="result-list">
                {arc.rationale.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </section>
  );
}
