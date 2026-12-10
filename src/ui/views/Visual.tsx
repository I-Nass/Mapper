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
  const [mode, setMode] = useState<ReconMode>("inert");
  const [consent, setConsent] = useState(false);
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
      ) : failed ? (
        <div className="blocked-message" role="note">
          <strong>Mapper could not fetch this route</strong>
          <p>{evidence?.error}</p>
        </div>
      ) : !ready ? (
        <p className="empty-state">No evidence was returned for this route.</p>
      ) : (
        <>
          <div className="view-toggle" role="group" aria-label="Preview device">
            {(["desktop", "tablet", "mobile"] as const).map((entry) => (
              <button
                key={entry}
                type="button"
                className={`button ${device === entry ? "button-primary" : "button-secondary"}`}
                onClick={() => setDevice(entry)}
              >
                {entry}
              </button>
            ))}
          </div>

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

          <p className="panel-note">
            Classification: <strong>{bundle.classification}</strong>. Scripts found: {bundle.scriptCount}. Media
            referenced: {evidence?.media.length ?? 0}.
          </p>

          {bundle.missing.length > 0 ? (
            <div className="blocked-message" role="note">
              <strong>Missing evidence</strong>
              <p>{bundle.missing.join(", ")}.</p>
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

          <ReconstructionPreview
            document={bundle.document}
            mode={mode === "execute" && !consent ? "css" : bundle.mode}
            title={`Reconstruction of ${route}`}
          />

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
