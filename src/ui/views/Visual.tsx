import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { AiContextItem } from "../../core/ai/assistant.ts";
import { parseHtml } from "../../core/scan/parseHtml.ts";
import { associateCss } from "../../core/visual/cssAssociate.ts";
import { extractCssFromJs } from "../../core/visual/cssInJs.ts";
import {
  analyseOfflinePostureChecks,
  buildOfflineSandboxHtml,
} from "../../core/visual/offlineClone.ts";
import { scoreArc } from "../../core/visual/arc.ts";
import { buildReconBundle, type ReconMode } from "../../core/visual/bundle.ts";
import type { Device } from "../../core/visual/reconstruct.ts";
import type { RouteEvidence } from "../../core/visual/routeEvidence.ts";
import type { CrawlResult } from "../../core/discovery/crawler.ts";
import type { SessionView } from "../session.ts";
import { evidenceFromCrawl, fetchRouteEvidence, resolveVisualRouteUrl } from "../routeEvidence.ts";
import { CopyButton } from "../components/CopyButton.tsx";
import { ReconstructionPreview, type ReconRenderStatus, type RuntimeEvidenceEvent } from "../components/ReconstructionPreview.tsx";
import { readSavedView, writeSavedView } from "../savedViews.ts";
import { downloadFile } from "../download.ts";

interface VisualProps {
  session: SessionView | null;
  crawl?: CrawlResult | null;
  route: string | null;
  onSendToAi?: (item: AiContextItem) => void;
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

export function Visual({ session, crawl = null, route, onSendToAi }: VisualProps) {
  const saved = readSavedView(`visual:${session?.sessionId ?? "global"}`, { device: "desktop" as Device, customSize: false, viewportWidth: 1280, viewportHeight: 800, mode: "inert" as ReconMode });
  const [device, setDevice] = useState<Device>(saved.device);
  const [customSize, setCustomSize] = useState(saved.customSize);
  const [viewportWidth, setViewportWidth] = useState(saved.viewportWidth);
  const [viewportHeight, setViewportHeight] = useState(saved.viewportHeight);
  const [mode, setMode] = useState<ReconMode>(saved.mode);
  const [consent, setConsent] = useState(false);
  const [sideBySide, setSideBySide] = useState(true);
  const [showDomDiff, setShowDomDiff] = useState(false);
  const [forceSynthesis, setForceSynthesis] = useState(false);
  const [renderStatus, setRenderStatus] = useState<ReconRenderStatus | null>(null);
  const [runtimeEvidence, setRuntimeEvidence] = useState<RuntimeEvidenceEvent[]>([]);
  const [evidence, setEvidence] = useState<RouteEvidence | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [showVisualDiff, setShowVisualDiff] = useState(false);
  const [offlineCloneOpen, setOfflineCloneOpen] = useState(false);
  const [offlineFullScreen, setOfflineFullScreen] = useState(false);
  const [siteClone, setSiteClone] = useState<{
    cloneId: string;
    clonedRoutes: string[];
    assetCount: number;
    totalBytes: number;
    usedPlaywright: boolean;
    usedElectronRender?: boolean;
    spaShellDetected?: boolean;
  } | null>(null);
  const [cloningSite, setCloningSite] = useState(false);
  const [cloneError, setCloneError] = useState<string | null>(null);
  const [cloneActiveRoute, setCloneActiveRoute] = useState<string>("/");
  const [cloneMode, setCloneMode] = useState<"browse" | "inspect">("browse");
  const [cloneBanner, setCloneBanner] = useState<string | null>(null);
  const [inspectedElement, setInspectedElement] = useState<{
    tag: string;
    id: string;
    className: string;
    text: string;
    html: string;
    styles?: string;
  } | null>(null);
  const siteCloneRef = useRef<string | null>(null);
  const cloneModeRef = useRef<"browse" | "inspect">("browse");
  cloneModeRef.current = cloneMode;

  useEffect(() => {
    siteCloneRef.current = siteClone?.cloneId ?? null;
  }, [siteClone]);

  // Offload temporary site clone automatically when session changes, and reset state cleanly.
  useEffect(() => {
    return () => {
      if (siteCloneRef.current) {
        const api = (window as unknown as { electronAPI?: { cleanupSiteClone?: (id: string) => Promise<boolean> } }).electronAPI;
        void api?.cleanupSiteClone?.(siteCloneRef.current);
        siteCloneRef.current = null;
      }
      setSiteClone(null);
      setCloneBanner(null);
      setCloneError(null);
      setPreviewNetworkLock(false);
    };
  }, [session?.sessionId]);

  // Keep Electron preview network lock strictly scoped to when the Offline Sandbox clone is open.
  useEffect(() => {
    const locked = offlineCloneOpen && siteClone !== null;
    setPreviewNetworkLock(locked);
    return () => {
      if (locked) setPreviewNetworkLock(false);
    };
  }, [offlineCloneOpen, siteClone]);

  const syncCloneFrameMode = useCallback((nextMode: "browse" | "inspect") => {
    const frame = document.querySelector('iframe[data-mapper-clone-frame="1"]') as HTMLIFrameElement | null;
    frame?.contentWindow?.postMessage({ type: "mapper:clone-set-mode", mode: nextMode }, "*");
  }, []);

  useEffect(() => {
    if (!offlineCloneOpen) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        tag?: string;
        id?: string;
        className?: string;
        text?: string;
        html?: string;
        styles?: string;
        path?: string;
        href?: string;
      } | null;
      if (!data) return;
      if (data.type === "mapper:clone-ready") {
        syncCloneFrameMode(cloneModeRef.current);
      } else if (data.type === "mapper:offline-inspect" && typeof data.tag === "string") {
        setInspectedElement({
          tag: data.tag,
          id: data.id ?? "",
          className: data.className ?? "",
          text: data.text ?? "",
          html: data.html ?? "",
          styles: data.styles ?? "",
        });
      } else if (data.type === "mapper:clone-navigated" && data.path) {
        setCloneActiveRoute(data.path);
        setCloneBanner(null);
      } else if (data.type === "mapper:clone-missing-route" && data.path) {
        setCloneBanner(`Route "${data.path}" was not included in this temporary clone.`);
      } else if (data.type === "mapper:clone-external-link" && data.href) {
        setCloneBanner(`Blocked external link inside offline sandbox: ${data.href}`);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [offlineCloneOpen, syncCloneFrameMode]);

  async function handleStartFullSiteClone(): Promise<void> {
    if (!session) return;
    const api = (
      window as unknown as {
        electronAPI?: {
          cloneSite?: (payload: unknown) => Promise<{
            cloneId: string;
            clonedRoutes: string[];
            assetCount: number;
            totalBytes: number;
            usedPlaywright: boolean;
            usedElectronRender?: boolean;
            spaShellDetected?: boolean;
            targetRoute: string;
          }>;
          cleanupSiteClone?: (id: string) => Promise<boolean>;
        };
      }
    ).electronAPI;
    if (!api?.cloneSite) {
      setCloneError("Full-site temporary cloning runs in the Electron desktop app; showing single-page offline clone below.");
      return;
    }
    setCloningSite(true);
    setCloneError(null);
    setCloneBanner(null);
    try {
      if (siteClone) await api.cleanupSiteClone?.(siteClone.cloneId);
      const manifest = await api.cloneSite({
        startUrl: session.targetUrl,
        targetRoute: route ?? "/",
        routes: (crawl?.routes ?? []).map((r) => r.path),
        localScope: session.localScopeEnabled,
        localScopeReason: session.localScopeReason,
        maxPages: 12,
      });
      setSiteClone({
        cloneId: manifest.cloneId,
        clonedRoutes: manifest.clonedRoutes,
        assetCount: manifest.assetCount,
        totalBytes: manifest.totalBytes,
        usedPlaywright: manifest.usedPlaywright,
        usedElectronRender: manifest.usedElectronRender,
        spaShellDetected: manifest.spaShellDetected,
      });
      setCloneActiveRoute(manifest.targetRoute || route || "/");
      setCloneMode("browse");
      if (manifest.spaShellDetected && !manifest.usedPlaywright && !manifest.usedElectronRender) {
        setCloneBanner("Client-rendered SPA shell detected without Chromium hydration; some dynamic content may be blank.");
      }
    } catch (err) {
      setCloneError(err instanceof Error ? err.message : String(err));
    } finally {
      setCloningSite(false);
    }
  }

  async function handleClearSiteClone(): Promise<void> {
    if (!siteClone) return;
    const api = (window as unknown as { electronAPI?: { cleanupSiteClone?: (id: string) => Promise<boolean> } }).electronAPI;
    await api?.cleanupSiteClone?.(siteClone.cloneId);
    setSiteClone(null);
    setCloneBanner(null);
    setPreviewNetworkLock(false);
  }

  useEffect(() => {
    if (session) writeSavedView(`visual:${session.sessionId}`, { device, customSize, viewportWidth, viewportHeight, mode });
  }, [session, device, customSize, viewportWidth, viewportHeight, mode]);

  useEffect(() => {
    setRuntimeEvidence([]);
    setRenderStatus(null);
  }, [route, mode, consent]);

  const addRuntimeEvidence = useCallback((event: RuntimeEvidenceEvent) => {
    setRuntimeEvidence((previous) => previous.length >= 100 ? previous : [...previous, event]);
  }, []);

  const routeUrl = useMemo(
    () => resolveVisualRouteUrl(route, session?.targetUrl),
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

    if (refreshTick === 0) {
      const held = evidenceFromCrawl(crawl, route);
      if (held !== null) {
        setEvidence(held);
        setLoading(false);
        return;
      }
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
  }, [route, routeUrl, crawl, session, refreshTick]);

  const extractedCssInJs = useMemo(() => {
    if (!evidence || evidence.error !== null || evidence.css.trim() !== "") return "";
    return extractCssFromJs(evidence.scripts);
  }, [evidence]);

  const effectiveCss = evidence ? (evidence.css.trim() !== "" ? evidence.css : extractedCssInJs) : "";

  const offlineCloneDoc = useMemo(() => {
    if (!offlineCloneOpen || !evidence || evidence.error !== null) return null;
    return buildOfflineSandboxHtml({
      title: evidence.title ?? route ?? "Offline Snapshot",
      baseUrl: evidence.finalUrl,
      html: evidence.html,
      css: effectiveCss,
      enableInspector: true,
    });
  }, [offlineCloneOpen, evidence, route, effectiveCss]);

  const offlinePostureChecks = useMemo(() => {
    if (!evidence || evidence.error !== null) return [];
    const routeHdrs = (route ? crawl?.routeHeaders?.[route] : undefined) ?? crawl?.responseHeaders;
    return analyseOfflinePostureChecks({
      url: evidence.finalUrl,
      html: evidence.html,
      headers: routeHdrs,
    });
  }, [evidence, route, crawl]);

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
        css: effectiveCss,
        scripts: evidence.scripts,
        media: evidence.media,
      },
      mode,
      device,
    );
  }, [route, evidence, effectiveCss, mode, device]);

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
      hasCss: effectiveCss.trim() !== "",
      assets: evidence.resources.filter((resource) => resource.kind === "image").length,
      observed: evidence.status > 0,
      routeKnown: true,
    });
  }, [route, evidence, effectiveCss]);

  // Execute mode is the only mode that may reach the network. Lock it while it shows.
  const executing = mode === "execute" && consent;
  useEffect(() => {
    setPreviewNetworkLock(executing);
    return () => setPreviewNetworkLock(false);
  }, [executing]);

  // A new route starts the execute consent and synthesis state over.
  useEffect(() => {
    setConsent(false);
    setForceSynthesis(false);
    setRenderStatus(null);
  }, [route, mode]);

  const parsedForms = useMemo(
    () => (evidence && evidence.html ? parseHtml(evidence.html, evidence.finalUrl).forms : []),
    [evidence],
  );

  const pageComponents = useMemo(() => {
    const linkedResources = new Set(
      (crawl?.relationships ?? [])
        .filter((rel) => route !== null && rel.fromRef === route && rel.kind === "route->resource")
        .map((rel) => rel.toRef),
    );
    const allComps = crawl?.components ?? [];
    const scoped =
      linkedResources.size > 0
        ? allComps.filter((c) => c.sourceResourceUrl !== null && linkedResources.has(c.sourceResourceUrl))
        : allComps;
    const pool = scoped.length > 0 ? scoped : allComps;

    const isUiLike = (name: string): boolean =>
      /^[A-Z]/.test(name) || /(?:Component|Header|Footer|Nav|Menu|Modal|Form|Button|Card|Section|Dialog|Layout|Panel|Sidebar|Page)$/i.test(name);

    const uiComponents = pool.filter((c) => c.origin !== "js-identifier" || isUiLike(c.name)).slice(0, 40);
    const otherIdentifiers = pool.filter((c) => c.origin === "js-identifier" && !isUiLike(c.name)).slice(0, 40);

    const names = [...new Set(pool.map((c) => c.name))].slice(0, 60);
    const matched = associateCss(names, effectiveCss);
    return {
      forms: parsedForms,
      scopedToRoute: scoped.length > 0 && linkedResources.size > 0,
      uiComponents,
      otherIdentifiers,
      cssMatches: new Map(matched.map((m) => [m.component, m.selectors])),
      links: evidence?.links ?? [],
      media: evidence?.media ?? [],
    };
  }, [crawl, route, evidence, effectiveCss, parsedForms]);

  const forcedComponentBundle = useMemo(() => {
    if (route === null || evidence === null || evidence.error !== null) return null;
    if (!(forceSynthesis || (mode === "execute" && consent && renderStatus?.empty === true))) return null;

    const formsHtml = parsedForms
      .map(
        (f, i) =>
          `<form class="mapper-synth-form" onsubmit="return false"><fieldset><legend>Form ${i + 1}: ${f.method.toUpperCase()} ${f.action}</legend>${(
            f.fields.length > 0 ? f.fields : ["input"]
          )
            .map(
              (field) =>
                `<label style="display:block;margin:6px 0">${field}<input type="text" placeholder="${field}" readonly style="display:block;width:100%;padding:6px;margin-top:2px;border:1px solid #cbd5e1;border-radius:4px"/></label>`,
            )
            .join("")}<button type="button" disabled style="margin-top:6px;padding:6px 12px">Submit (${f.method.toUpperCase()})</button></fieldset></form>`,
      )
      .join("");

    const navHtml = evidence.links
      .slice(0, 12)
      .map((l) => `<a href="${l}" style="margin-right:10px">${l}</a>`)
      .join("");

    const compHtml = (crawl?.components ?? [])
      .slice(0, 20)
      .map((c) => `<span style="display:inline-block;padding:4px 8px;margin:3px;border:1px solid #94a3b8;border-radius:4px">${c.name}</span>`)
      .join("");

    const synthHtml = `<header><h1>${evidence.title ?? route}</h1></header><nav style="margin:8px 0">${navHtml}</nav><main>${
      formsHtml || "<p>No HTML forms detected on this route.</p>"
    }<section style="margin-top:12px"><h2>Detected Components</h2><div>${compHtml || "None"}</div></section></main>`;

    return buildReconBundle(
      route,
      {
        title: `${evidence.title ?? route} (Forced Component Synthesis)`,
        html: synthHtml,
        links: evidence.links,
        forms: parsedForms.length,
        resources: evidence.resources.map((r) => ({ url: r.url, kind: r.kind })),
        observed: evidence.status > 0,
        base: evidence.finalUrl,
        css: effectiveCss,
        scripts: [],
        media: evidence.media,
      },
      "css",
      device,
    );
  }, [route, evidence, effectiveCss, forceSynthesis, mode, consent, renderStatus, crawl, device, parsedForms]);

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
        Route: <code>{route ?? "not selected"}</code>
        {routeUrl !== null ? (
          <>
            {" "}
            · Full URL:{" "}
            <a className="cell-url" href={routeUrl} target="_blank" rel="noreferrer">
              {routeUrl}
            </a>{" "}
            <CopyButton label="Copy URL" value={routeUrl} />{" "}
            <button
              type="button"
              className="button button-secondary"
              disabled={loading}
              onClick={() => setRefreshTick((t) => t + 1)}
            >
              {loading ? "Refreshing…" : "Refresh & Re-check"}
            </button>
          </>
        ) : null}
        {extractedCssInJs !== "" ? (
          <>
            {" "}
            <span className="kind-badge">CSS-in-JS extracted</span>
          </>
        ) : null}
      </p>
      <p className="panel-note">
        Mapper shows only evidence-backed sections. A missing section stays a placeholder.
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
                className={`button ${!offlineCloneOpen && mode === entry.id ? "button-primary" : "button-secondary"}`}
                aria-pressed={!offlineCloneOpen && mode === entry.id}
                onClick={() => {
                  setOfflineCloneOpen(false);
                  setMode(entry.id);
                }}
              >
                {entry.label}
              </button>
            ))}
            <button
              type="button"
              className={`button ${offlineCloneOpen ? "button-primary" : "button-secondary"}`}
              aria-pressed={offlineCloneOpen}
              onClick={() => {
                setOfflineCloneOpen((v) => !v);
                setInspectedElement(null);
              }}
            >
              Offline Sandbox Clone &amp; Inspector
            </button>
          </div>
          <p className="panel-note">
            {offlineCloneOpen
              ? "Self-contained offline DOM + CSS snapshot inside a network-locked sandbox. Click any UI element inside the frame to inspect its HTML and classes."
              : MODES.find((entry) => entry.id === mode)?.note}
          </p>

          {offlineCloneOpen ? (
            <section
              className={`overview-metric-box ${offlineFullScreen ? "offline-sandbox-fullscreen" : ""}`}
              aria-label="Offline sandbox clone"
            >
              <div className="visual-pane-header" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
                <strong>
                  {siteClone
                    ? `Temp Full-Site Clone (${siteClone.clonedRoutes.length} pages · ${siteClone.assetCount} assets · ${Math.round(siteClone.totalBytes / 1024)} KB${siteClone.usedElectronRender ? " · Chromium" : siteClone.usedPlaywright ? " · Playwright" : ""})`
                    : `Offline Sandbox Snapshot — ${route}`}
                </strong>
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={cloningSite}
                    onClick={() => void handleStartFullSiteClone()}
                  >
                    {cloningSite ? "Cloning site…" : siteClone ? "Re-clone full site" : "Clone Full Site (Temp)"}
                  </button>
                  {siteClone ? (
                    <>
                      <select
                        aria-label="Navigate cloned route"
                        value={cloneActiveRoute}
                        onChange={(e) => {
                          setCloneActiveRoute(e.target.value);
                          setCloneBanner(null);
                        }}
                      >
                        {siteClone.clonedRoutes.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className={`button ${cloneMode === "inspect" ? "button-primary" : "button-secondary"}`}
                        onClick={() => {
                          const next = cloneMode === "browse" ? "inspect" : "browse";
                          setCloneMode(next);
                          syncCloneFrameMode(next);
                        }}
                      >
                        {cloneMode === "inspect" ? "Mode: Inspect" : "Mode: Browse"}
                      </button>
                      <button type="button" className="button button-secondary" onClick={() => void handleClearSiteClone()}>
                        Offload temp clone
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setOfflineFullScreen((v) => !v)}
                  >
                    {offlineFullScreen ? "Exit full screen" : "Fit to screen"}
                  </button>
                  {offlineCloneDoc ? (
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() =>
                        downloadFile(
                          `mapper-offline-clone-${(route ?? "page").replace(/[^a-z0-9]+/gi, "_")}.html`,
                          [offlineCloneDoc],
                          "text/html;charset=utf-8",
                        )
                      }
                    >
                      Download Offline HTML
                    </button>
                  ) : null}
                  {onSendToAi ? (
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() =>
                        onSendToAi({
                          id: `visual:${route ?? "page"}`,
                          kind: "visual",
                          title: `Offline Sandbox ${route ?? "/"}`,
                          content: [
                            `Route: ${route ?? "/"} (${evidence?.finalUrl ?? ""})`,
                            inspectedElement ? `Inspected element: <${inspectedElement.tag}> ${inspectedElement.html}` : "",
                            offlinePostureChecks.length > 0
                              ? `Posture checks:\n${offlinePostureChecks.map((c) => `- [${c.status}] ${c.title}: ${c.detail}`).join("\n")}`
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
              </div>
              {cloneError ? <p className="blocked-message" role="alert">{cloneError}</p> : null}
              {cloneBanner ? <p className="scope-banner" role="status">{cloneBanner}</p> : null}
              {siteClone ? (
                <iframe
                  data-mapper-clone-frame="1"
                  title={`Temporary offline clone of ${cloneActiveRoute}`}
                  sandbox="allow-scripts allow-same-origin"
                  src={`mapper-clone://${siteClone.cloneId}${cloneActiveRoute.startsWith("/") ? cloneActiveRoute : `/${cloneActiveRoute}`}`}
                  onLoad={() => syncCloneFrameMode(cloneModeRef.current)}
                  style={{
                    width: "100%",
                    height: offlineFullScreen ? "70vh" : "520px",
                    border: "1px solid var(--line)",
                    borderRadius: "8px",
                    background: "#fff",
                  }}
                />
              ) : offlineCloneDoc ? (
                <iframe
                  title={`Offline sandbox clone of ${route}`}
                  sandbox="allow-scripts"
                  srcDoc={offlineCloneDoc}
                  style={{
                    width: "100%",
                    height: offlineFullScreen ? "70vh" : "520px",
                    border: "1px solid var(--line)",
                    borderRadius: "8px",
                    background: "#fff",
                  }}
                />
              ) : (
                <div className="scope-banner" role="status">
                  <strong>No single-page snapshot available for {route ?? "this route"}</strong>
                  <p>
                    {loading
                      ? "Loading route evidence…"
                      : evidence?.error
                        ? `Direct route fetch failed (${evidence.error}). Click "Clone Full Site (Temp)" above to capture the site with Chromium.`
                        : "Select a route or click \"Clone Full Site (Temp)\" above to capture pages into a temporary offline sandbox."}
                  </p>
                </div>
              )}
              {inspectedElement ? (
                <div className="overview-metric-box" style={{ marginTop: "0.65rem" }}>
                  <strong>
                    Inspected UI Element: <code>&lt;{inspectedElement.tag}&gt;</code>
                    {inspectedElement.id ? ` #${inspectedElement.id}` : ""}
                    {inspectedElement.className ? ` .${inspectedElement.className.split(/\s+/).join(".")}` : ""}
                  </strong>
                  {inspectedElement.text ? <p className="panel-note">Text: {inspectedElement.text}</p> : null}
                  {inspectedElement.styles ? <p className="panel-note">Computed: <code>{inspectedElement.styles}</code></p> : null}
                  <pre className="code-preview">{inspectedElement.html}</pre>
                </div>
              ) : (
                <p className="panel-note" style={{ marginTop: "0.5rem" }}>
                  Tip: Click any element inside the offline sandbox frame above to inspect its tag, classes, and HTML.
                </p>
              )}
              {offlinePostureChecks.length > 0 ? (
                <div style={{ marginTop: "0.75rem" }}>
                  <strong>Defensive Posture Verification (Captured Headers &amp; DOM)</strong>
                  <ul className="result-list">
                    {offlinePostureChecks.map((chk) => (
                      <li key={chk.id}>
                        <span
                          className={`severity-badge severity-${
                            chk.status === "verified-risk" ? "medium" : chk.status === "protected" ? "info" : "low"
                          }`}
                        >
                          {chk.status}
                        </span>{" "}
                        <strong>{chk.title}</strong> — {chk.detail}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          ) : null}

          {(() => {
            const activeBundle = forcedComponentBundle ?? bundle ?? offlineSynthesis!;
            return (
              <>
                <p className="panel-note">
                  Classification: <strong>{activeBundle.classification}</strong>. Scripts found: {activeBundle.scriptCount}. Media
                  referenced: {evidence?.media.length ?? 0}.
                </p>

                <section className="visual-evidence-panel" aria-label="Evidence separation for selected route">
                  <div className="visual-evidence-column">
                    <h2>Captured evidence</h2>
                    <ul className="result-list">
                      <li>HTML: {evidence?.status ? `HTTP ${evidence.status} · ${evidence.html.length} characters` : "not captured"}</li>
                      <li>CSS: {evidence?.resources.filter((resource) => resource.kind === "css").length ?? 0} stylesheet reference(s) · {effectiveCss.length} characters available</li>
                      <li>Scripts: {evidence?.scripts.length ?? 0} reference(s) · {activeBundle.scriptCount} available to reconstruction</li>
                      <li>Assets: {evidence?.media.length ?? 0} media reference(s)</li>
                      <li>Playwright screenshot: {screenshotBase64 ? "captured" : "not available for this route"}</li>
                    </ul>
                    <p className="panel-note">The screenshot is a browser capture when available. The preview below is a sanitized reconstruction.</p>
                  </div>
                  <div className="visual-evidence-column">
                    <h2>Reconstructed content</h2>
                    <p>{activeBundle.classification}. Mapper rebuilds this preview from the listed evidence; it is not a pixel-identical live page.</p>
                    <p className="panel-note">Route components and forms below are extracted or inferred from accessible HTML, CSS, and JavaScript.</p>
                  </div>
                  <div className="visual-evidence-column visual-evidence-missing">
                    <h2>Missing evidence</h2>
                    {activeBundle.missing.length > 0 || evidence?.error ? <ul className="result-list">{activeBundle.missing.map((item) => <li key={item}>{item}</li>)}{evidence?.error ? <li>{evidence.error}</li> : null}</ul> : <p>No missing evidence was reported for this reconstruction. Dynamic states and protected content may still be absent.</p>}
                  </div>
                </section>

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
                    <button
                      type="button"
                      className="button button-secondary"
                      aria-pressed={showVisualDiff}
                      onClick={() => setShowVisualDiff((v) => !v)}
                    >
                      {showVisualDiff ? "Hide visual regression diff" : "Static vs. rendered visual diff"}
                    </button>
                  </div>
                ) : null}

                {showVisualDiff && staticHtml !== null && evidence !== null ? (
                  <div className="visual-compare">
                    <div className="visual-pane">
                      <strong>Static HTML reconstruction</strong>
                      <ReconstructionPreview
                        document={buildReconBundle(
                          route,
                          {
                            title: `${evidence.title ?? route} (Static)`,
                            html: staticHtml,
                            links: [],
                            forms: 0,
                            resources: evidence.resources.map((r) => ({ url: r.url, kind: r.kind })),
                            observed: true,
                            base: evidence.finalUrl,
                            css: effectiveCss,
                            scripts: [],
                            media: [],
                          },
                          "css",
                          device,
                        ).document}
                        mode="css"
                        title={`Static reconstruction of ${route}`}
                      />
                    </div>
                    <div className="visual-pane">
                      <strong>Rendered / active reconstruction</strong>
                      <ReconstructionPreview
                        document={activeBundle.document}
                        mode={forcedComponentBundle ? "css" : mode === "execute" && !consent ? "css" : activeBundle.mode}
                        title={`Active reconstruction of ${route}`}
                      />
                    </div>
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

                {mode === "execute" && consent ? (
                  <div className="form-actions">
                    <button
                      type="button"
                      className="button button-secondary"
                      aria-pressed={forceSynthesis}
                      onClick={() => setForceSynthesis((v) => !v)}
                    >
                      {forceSynthesis ? "Show raw script execution" : "Force component & form synthesis"}
                    </button>
                  </div>
                ) : null}

                {renderStatus?.empty && mode === "execute" && consent ? (
                  <div className="scope-banner" role="status">
                    <strong>Live JavaScript did not mount visible content</strong>
                    <p>
                      Showing forced component &amp; form synthesis from parsed HTML forms, links, CSS, and JS identifiers.
                      {renderStatus.errors.length > 0 ? ` Runtime notes: ${renderStatus.errors.join("; ")}` : ""}
                    </p>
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
                      mode={forcedComponentBundle ? "css" : mode === "execute" && !consent ? "css" : activeBundle.mode}
                      title={`Reconstruction of ${route}`}
                      onRenderStatus={setRenderStatus}
                      onRuntimeEvidence={addRuntimeEvidence}
                    />
                  </div>

                  {mode === "execute" && consent ? (
                    <section className="visual-evidence-panel" aria-label="Isolated runtime evidence">
                      <div className="visual-evidence-column">
                        <h2>Isolated runtime evidence ({runtimeEvidence.length})</h2>
                        <p className="panel-note">Shim-reported behavior inside the sandbox; page code can influence its own reports. Fetch, XHR, beacon, and WebSocket APIs are mocked, while links and form submissions are blocked. The Electron desktop shell also applies a network lock. Attempted targets omit query values, storage values are never recorded, and this temporary evidence is not part of the scan.</p>
                        {runtimeEvidence.length > 0 ? <button type="button" className="button button-secondary" onClick={() => downloadFile("mapper-runtime-trace.json", [JSON.stringify({ route, collectedAt: new Date().toISOString(), boundary: "isolated preview; mocked operations; not authoritative browser telemetry", events: runtimeEvidence }, null, 2)], "application/json;charset=utf-8")}>Export trace JSON</button> : null}
                        {runtimeEvidence.length === 0 ? <p className="panel-note">No runtime events observed yet.</p> : (
                          <ul className="result-list">
                            {runtimeEvidence.map((event, index) => <li key={`${event.time}:${index}`}><span className="kind-badge">{event.kind}</span> <code>{JSON.stringify(event.detail)}</code><p className="panel-note">{event.time}</p></li>)}
                          </ul>
                        )}
                      </div>
                    </section>
                  ) : null}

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

          <section className="page-components-panel" aria-labelledby="page-components-title">
            <h2 id="page-components-title">Components on This Page</h2>
            <p className="panel-note">
              Forms, UI/JS components, and navigation elements extracted for <code>{route}</code>.
            </p>
            <div className="page-components-grid">
              <div className="page-component-card">
                <h3>Forms &amp; Inputs ({pageComponents.forms.length})</h3>
                {pageComponents.forms.length === 0 ? (
                  <p className="panel-note">No forms observed on this route.</p>
                ) : (
                  <ul className="result-list">
                    {pageComponents.forms.map((form, i) => (
                      <li key={i}>
                        <span className="method-badge">{form.method.toUpperCase()}</span>{" "}
                        <strong className="cell-url">{form.action}</strong>
                        <p className="panel-note">Fields: {form.fields.join(", ") || "none"}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="page-component-card">
                <h3>
                  UI &amp; Functions ({pageComponents.uiComponents.length})
                  {pageComponents.scopedToRoute ? <span className="kind-badge"> route-scoped</span> : null}
                </h3>
                {pageComponents.uiComponents.length === 0 ? (
                  <p className="panel-note">No UI components matched for this route.</p>
                ) : (
                  <ul className="result-list">
                    {pageComponents.uiComponents.map((comp, i) => {
                      const selectors = pageComponents.cssMatches.get(comp.name) ?? [];
                      return (
                        <li key={`${comp.name}-${i}`}>
                          <strong>{comp.name}</strong>{" "}
                          <span className={`confidence-badge confidence-${comp.confidence}`}>{comp.confidence}</span>{" "}
                          <span className="kind-badge">{comp.origin}</span>
                          {selectors.length > 0 ? (
                            <p className="panel-note">CSS: {selectors.slice(0, 3).join(", ")}</p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {pageComponents.otherIdentifiers.length > 0 ? (
                  <details className="advanced-section" style={{ marginTop: "0.6rem" }}>
                    <summary>Other JS identifiers ({pageComponents.otherIdentifiers.length})</summary>
                    <ul className="result-list">
                      {pageComponents.otherIdentifiers.map((comp, i) => (
                        <li key={`other-${comp.name}-${i}`}>
                          <code>{comp.name}</code>{" "}
                          <span className="kind-badge">{comp.origin}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>

              <div className="page-component-card">
                <h3>Navigation &amp; Media ({pageComponents.links.length} links, {pageComponents.media.length} media)</h3>
                {pageComponents.links.length === 0 && pageComponents.media.length === 0 ? (
                  <p className="panel-note">No links or media observed.</p>
                ) : (
                  <ul className="result-list">
                    {pageComponents.links.slice(0, 20).map((link, i) => (
                      <li key={`lnk-${i}`} className="cell-url">
                        Link: {link}
                      </li>
                    ))}
                    {pageComponents.media.slice(0, 15).map((m, i) => (
                      <li key={`med-${i}`} className="cell-url">
                        Media: {m}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </section>
  );
}
