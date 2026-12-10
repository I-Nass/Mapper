import { useMemo, useState } from "react";

import { scoreArc } from "../../core/visual/arc.ts";
import { reconstructRoute, type Device } from "../../core/visual/reconstruct.ts";
import type { ScanResult } from "../scanBrowser.ts";
import type { SessionView } from "../session.ts";
import { ReconstructionPreview } from "../components/ReconstructionPreview.tsx";

interface VisualProps {
  session: SessionView | null;
  result: ScanResult | null;
  route: string | null;
}

function inlineCss(html: string): string {
  const parts: string[] = [];
  for (const match of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    parts.push(match[1]);
  }
  return parts.join("\n");
}

export function Visual({ session, result, route }: VisualProps) {
  const [device, setDevice] = useState<Device>("desktop");

  const reconstruction = useMemo(() => {
    if (result === null || route === null) {
      return null;
    }
    const css = inlineCss(result.html);
    return reconstructRoute(
      route,
      {
        title: result.title,
        html: result.html,
        links: result.links.map((link) => link.text || link.href),
        forms: result.forms.length,
        resources: result.resources.map((resource) => ({ url: resource.url, kind: resource.kind })),
        observed: result.error === null,
      },
      css,
      device,
    );
  }, [result, route, device]);

  const arc = useMemo(() => {
    if (result === null || route === null) {
      return null;
    }
    return scoreArc({
      hasHtml: result.html !== "",
      textLines: result.links.length,
      hasCss: inlineCss(result.html) !== "",
      assets: result.resources.filter((resource) => resource.kind === "image").length,
      observed: result.error === null,
      routeKnown: true,
    });
  }, [result, route]);

  if (session === null) {
    return (
      <section className="panel" aria-labelledby="visual-title">
        <h1 id="visual-title">Visual Reconstruction</h1>
        <p className="panel-note">Start a session and select a route in Structure.</p>
      </section>
    );
  }

  return (
    <section className="panel panel-wide" aria-labelledby="visual-title">
      <h1 id="visual-title">Visual Reconstruction</h1>
      <p className="panel-note">
        Route {route ?? "not selected"}. Mapper shows only evidence-backed sections. A missing section stays a placeholder.
      </p>

      {result === null || route === null || reconstruction === null ? (
        <p className="empty-state">Select a route in the Structure view to open its reconstruction.</p>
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

          <p className="panel-note">
            Classification: <strong>{reconstruction.classification}</strong>. Assets: {reconstruction.assets.length}.
          </p>

          {reconstruction.missing.length > 0 ? (
            <div className="blocked-message" role="note">
              <strong>Missing evidence</strong>
              <p>{reconstruction.missing.join(", ")}.</p>
            </div>
          ) : null}

          <ReconstructionPreview html={reconstruction.html} title={`Reconstruction of ${route}`} />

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
