import { useEffect, useMemo, useState } from "react";

import type { CrawlResult } from "../../core/discovery/crawler.ts";
import { isInternalNoiseRoute } from "../../core/discovery/modes.ts";
import { traceCodeFlow } from "../../core/analysis/codeFlow.ts";
import { analyseDeadRoutesAndCss } from "../../core/visual/cssInJs.ts";
import { RENDERING_LABELS } from "../../core/rendering/classify.ts";
import type {
  Confidence,
  GraphNode,
  RouteKind,
  RouteNode,
  RouteSource,
} from "../../core/structure/hierarchy.ts";
import { analyseCsp, extractExternalOrigins } from "../../core/exposure/posture.ts";
import { buildRouteTree, classifyPath, flattenTree, toGraph } from "../../core/structure/hierarchy.ts";
import { layoutLayers } from "../../core/structure/graph.ts";
import { exportGraphSvg, exportTreeJson, exportTreeMermaid } from "../../core/structure/export.ts";
import type { StructureSearch } from "../../core/structure/search.ts";
import { EMPTY_SEARCH, isSearchActive, matchingIds } from "../../core/structure/search.ts";
import { downloadFile } from "../download.ts";
import type { SessionView } from "../session.ts";
import { KIND_LABELS, RouteTree, SOURCE_LABELS } from "../components/RouteTree.tsx";
import { StructureGraph } from "../components/StructureGraph.tsx";
import { StructureGraph3d } from "../components/StructureGraph3d.tsx";

interface StructureProps {
  session: SessionView | null;
  crawl: CrawlResult | null;
  scanning: boolean;
  onSelect: (route: string) => void;
  codeFlowRequest?: { query: string; nonce: number } | null;
}

const KINDS: RouteKind[] = ["view", "query", "asset", "other"];
const SOURCES: RouteSource[] = ["html-link", "js-route", "manifest", "browser", "robots", "sitemap"];
const CONFIDENCES: Confidence[] = ["observed", "reconstructed", "partial", "inferred", "unavailable"];

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];
}

function SearchChip({
  label,
  active,
  className,
  onClick,
}: {
  label: string;
  active: boolean;
  className: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`chip ${className} ${active ? "chip-on" : ""}`}
      aria-pressed={active}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

export function Structure({ session, crawl, scanning, onSelect, codeFlowRequest = null }: StructureProps) {
  const [view, setView] = useState<"tree" | "graph" | "3d" | "origins" | "codeflow">("tree");
  const [groupBy, setGroupBy] = useState<"hierarchy" | "confidence" | "source">("hierarchy");
  const [selected, setSelected] = useState<string | null>(null);
  const [hideAssets, setHideAssets] = useState(false);
  const [hideInternals, setHideInternals] = useState(true);
  const [flowFilter, setFlowFilter] = useState("");

  useEffect(() => {
    if (codeFlowRequest !== null) {
      setView("codeflow");
      setFlowFilter(codeFlowRequest.query);
    }
  }, [codeFlowRequest]);
  const [focus, setFocus] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [search, setSearch] = useState<StructureSearch>(EMPTY_SEARCH);
  const [depthLimit, setDepthLimit] = useState<number | null>(null);

  const noiseCount = useMemo(
    () => (crawl?.routes ?? []).filter((entry) => isInternalNoiseRoute(entry.path)).length,
    [crawl],
  );

  const routes = useMemo(() => {
    let all = crawl?.routes ?? [];
    if (hideAssets) all = all.filter((entry) => classifyPath(entry.path) !== "asset");
    if (hideInternals) all = all.filter((entry) => !isInternalNoiseRoute(entry.path));
    return all;
  }, [crawl, hideAssets, hideInternals]);

  const codeFlow = useMemo(
    () => (view === "codeflow" && crawl?.bodies ? traceCodeFlow(crawl.bodies, flowFilter) : null),
    [view, crawl, flowFilter],
  );

  const deadReport = useMemo(
    () =>
      crawl
        ? analyseDeadRoutesAndCss({
            routes: crawl.routes,
            pages: crawl.pages,
            bodies: crawl.bodies ?? {},
          })
        : null,
    [crawl],
  );

  const tree = useMemo(() => (crawl === null ? null : buildRouteTree(routes)), [crawl, routes]);
  const graph = useMemo(() => (tree === null ? null : toGraph(tree)), [tree]);

  const depthMax = useMemo(
    () => (graph === null ? 0 : graph.nodes.reduce((most, node) => Math.max(most, node.depth), 0)),
    [graph],
  );
  const effectiveDepth = Math.min(depthLimit ?? depthMax, depthMax);

  // The graph and 3D views honour the depth limit; a hidden node takes its edges with it.
  const visible = useMemo(() => {
    if (graph === null) {
      return null;
    }
    const nodes = graph.nodes.filter((node) => node.depth <= effectiveDepth);
    const ids = new Set(nodes.map((node) => node.id));
    const edges = graph.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to));
    return { nodes, edges };
  }, [graph, effectiveDepth]);

  const searchActive = isSearchActive(search);
  const matches = useMemo(() => {
    if (!searchActive || visible === null) {
      return null;
    }
    return matchingIds(visible.nodes, search);
  }, [searchActive, visible, search]);

  const chosen = useMemo(() => {
    if (tree === null || selected === null) {
      return null;
    }
    return flattenTree(tree).find((node) => node.path === selected) ?? null;
  }, [tree, selected]);

  const externalOrigins = useMemo(
    () =>
      crawl === null || session === null
        ? []
        : extractExternalOrigins(session.targetUrl, crawl.resources, crawl.responseHeaders),
    [crawl, session],
  );
  const cspTrust = useMemo(() => {
    const hdr = crawl?.responseHeaders?.["content-security-policy"] ?? crawl?.responseHeaders?.["Content-Security-Policy"];
    return analyseCsp(hdr);
  }, [crawl]);
  const selectedRendering =
    chosen === null ? null : (crawl?.rendering?.routes[chosen.path] ?? null);

  const selectedStatus = useMemo(() => {
    if (chosen === null || crawl === null) return null;
    const match = crawl.pages.find((p) => {
      try {
        return new URL(p.url).pathname === chosen.path;
      } catch {
        return p.url === chosen.path;
      }
    });
    return match?.status ?? null;
  }, [chosen, crawl]);

  const selectedRelationships = useMemo(() => {
    if (chosen === null || crawl === null) return { incoming: [], outgoing: [] };
    return {
      incoming: crawl.relationships.filter((r) => r.toRef === chosen.path),
      outgoing: crawl.relationships.filter((r) => r.fromRef === chosen.path),
    };
  }, [chosen, crawl]);

  const groupedTreeNodes = useMemo(() => {
    if (tree === null || groupBy === "hierarchy") return null;
    const flat = flattenTree(tree);
    const groups = new Map<string, RouteNode[]>();
    for (const node of flat) {
      const key = groupBy === "confidence" ? node.confidence : SOURCE_LABELS[node.source] ?? node.source;
      const list = groups.get(key) ?? [];
      list.push(node);
      groups.set(key, list);
    }
    return [...groups.entries()];
  }, [tree, groupBy]);

  useEffect(() => {
    if (!focus) {
      return;
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setFocus(false);
        setFitSignal((value) => value + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focus]);

  function handleSelect(node: RouteNode | GraphNode): void {
    setSelected(node.path);
    onSelect(node.path);
  }

  function toggleFocus(): void {
    setFocus((value) => !value);
    setFitSignal((value) => value + 1);
  }

  function changeView(next: "tree" | "graph" | "3d"): void {
    setView(next);
    setFitSignal((value) => value + 1);
  }

  if (session === null) {
    return (
      <section className="panel" aria-labelledby="structure-title">
        <h1 id="structure-title">Structure</h1>
        <p className="panel-note">Start a session on the New scan tab to build the route tree.</p>
      </section>
    );
  }

  const graphView = view === "graph" || view === "3d";

  return (
    <section
      className={`panel panel-wide ${focus && graphView ? "panel-focus" : ""}`}
      aria-labelledby="structure-title"
    >
      <div className="structure-head">
        <h1 id="structure-title">Structure</h1>
        {graphView ? (
          <button type="button" className="button button-secondary" onClick={toggleFocus} aria-pressed={focus}>
            {focus ? "Exit full screen (Esc)" : "Full screen"}
          </button>
        ) : null}
      </div>

      <p className="panel-note">
        Target {session.targetUrl}. A kind, a source and a confidence word mark every route, so colour is not the only
        signal. Hover a node for its full path.
      </p>

      {scanning ? <p className="panel-note">Crawling the target…</p> : null}
      {!scanning && crawl === null ? (
        <p className="empty-state">No route data yet. Start a scan on the New scan tab.</p>
      ) : null}
      {!scanning && crawl !== null && crawl.errors.length > 0 ? (
        <p className="panel-note">
          {crawl.errors.length} URL{crawl.errors.length === 1 ? "" : "s"} were blocked or unreachable and are left out of the map.
        </p>
      ) : null}

      {!scanning && tree !== null && graph !== null && visible !== null ? (
        <>
          <p className="panel-note">
            {crawl?.pages.length ?? 0} page{crawl?.pages.length === 1 ? "" : "s"} fetched, {crawl?.routes.length ?? 0} routes
            discovered.
          </p>

          {crawl?.rendering !== undefined ? (
            <p className="panel-note">
              Rendering estimate: <strong>{RENDERING_LABELS[crawl.rendering.summary.model]}</strong>
              {crawl.rendering.summary.mixed ? " (routes differ)" : ""}. Estimated from the server response, so it is not an
              observed fact and individual routes may differ.
            </p>
          ) : null}

          <div className="view-toggle" role="group" aria-label="Structure view">
            <button type="button" className={`button ${view === "tree" ? "button-primary" : "button-secondary"}`} onClick={() => changeView("tree")}>
              Tree
            </button>
            <button type="button" className={`button ${view === "graph" ? "button-primary" : "button-secondary"}`} onClick={() => changeView("graph")}>
              Graph
            </button>
            <button type="button" className={`button ${view === "3d" ? "button-primary" : "button-secondary"}`} onClick={() => changeView("3d")}>
              3D view
            </button>
            <button type="button" className={`button ${view === "origins" ? "button-primary" : "button-secondary"}`} onClick={() => setView("origins")}>
              External origins ({externalOrigins.length})
            </button>
            <button type="button" className={`button ${view === "codeflow" ? "button-primary" : "button-secondary"}`} onClick={() => setView("codeflow")}>
              Code Flow
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => downloadFile("mapper-structure.mmd", [exportTreeMermaid(tree)], "text/plain")}
            >
              Export Mermaid
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => downloadFile("mapper-structure.json", [exportTreeJson(tree)], "application/json")}
            >
              Export JSON
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() =>
                downloadFile(
                  "mapper-structure.svg",
                  [exportGraphSvg(visible, layoutLayers(visible.nodes, visible.edges))],
                  "image/svg+xml",
                )
              }
            >
              Export SVG
            </button>
          </div>

          <div className="structure-options">
            <label className="structure-filter">
              <input type="checkbox" checked={hideAssets} onChange={(event) => setHideAssets(event.target.checked)} />
              Hide asset paths (images, scripts, styles)
            </label>
            <label className="structure-filter">
              <input type="checkbox" checked={hideInternals} onChange={(event) => setHideInternals(event.target.checked)} />
              Hide dev/framework internals{noiseCount > 0 ? ` (${noiseCount})` : ""}
            </label>
            {deadReport && (deadReport.deadRoutes.length > 0 || deadReport.unusedCssClasses.length > 0) ? (
              <span className="kind-badge">
                {deadReport.deadRoutes.length} unobserved/dead · {deadReport.unusedCssClasses.length} unused CSS classes
              </span>
            ) : null}

            {view === "tree" ? (
              <label className="structure-filter">
                Group tree by{" "}
                <select
                  aria-label="Group tree by"
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value as "hierarchy" | "confidence" | "source")}
                >
                  <option value="hierarchy">Hierarchy</option>
                  <option value="confidence">Confidence</option>
                  <option value="source">Discovery source</option>
                </select>
              </label>
            ) : null}

            {graphView ? (
              <label className="structure-depth">
                Depth limit
                <input
                  type="range"
                  min={0}
                  max={depthMax}
                  step={1}
                  value={effectiveDepth}
                  onChange={(event) => setDepthLimit(Number(event.target.value))}
                  aria-label="Maximum depth to draw"
                />
                <span>{effectiveDepth >= depthMax ? "all levels" : `${effectiveDepth} of ${depthMax}`}</span>
              </label>
            ) : null}
          </div>

          {graphView ? (
            <div className="structure-search">
              <label className="structure-search-text">
                <span className="visually-hidden">Search routes</span>
                <input
                  type="search"
                  value={search.text}
                  placeholder="Search a path, for example /admin"
                  onChange={(event) => setSearch({ ...search, text: event.target.value })}
                />
              </label>
              <div className="structure-filters" role="group" aria-label="Filter by kind">
                {KINDS.map((kind) => (
                  <SearchChip
                    key={kind}
                    label={KIND_LABELS[kind]}
                    className={`kind-${kind}`}
                    active={search.kinds.includes(kind)}
                    onClick={() => setSearch({ ...search, kinds: toggle(search.kinds, kind) })}
                  />
                ))}
              </div>
              <div className="structure-filters" role="group" aria-label="Filter by source">
                {SOURCES.map((source) => (
                  <SearchChip
                    key={source}
                    label={SOURCE_LABELS[source]}
                    className={`source-${source}`}
                    active={search.sources.includes(source)}
                    onClick={() => setSearch({ ...search, sources: toggle(search.sources, source) })}
                  />
                ))}
              </div>
              <div className="structure-filters" role="group" aria-label="Filter by confidence">
                {CONFIDENCES.map((confidence) => (
                  <SearchChip
                    key={confidence}
                    label={confidence}
                    className={`confidence-${confidence}`}
                    active={search.confidences.includes(confidence)}
                    onClick={() => setSearch({ ...search, confidences: toggle(search.confidences, confidence) })}
                  />
                ))}
              </div>
              <p className="panel-note structure-match-note" aria-live="polite">
                {searchActive
                  ? `${matches?.size ?? 0} of ${visible.nodes.length} routes match. Matching nodes stay bright; the rest dim but are never hidden.`
                  : "Type or pick a filter to find a route. Nothing is hidden by a search."}
              </p>
              <div className="structure-legend" role="group" aria-label="Legend">
                <span className="legend-item"><span className="legend-swatch kind-view" aria-hidden="true" />View</span>
                <span className="legend-item"><span className="legend-swatch kind-query" aria-hidden="true" />Query</span>
                <span className="legend-item"><span className="legend-swatch kind-asset" aria-hidden="true" />Asset</span>
                <span className="legend-item"><span className="legend-swatch kind-other" aria-hidden="true" />Other</span>
                <span className="legend-item">Dashed border = inferred, not observed.</span>
              </div>
            </div>
          ) : null}

          <div className="structure-layout">
            <div className="structure-main">
              {view === "tree" && groupBy === "hierarchy" ? (
                <RouteTree nodes={[tree]} selected={selected} onSelect={handleSelect} />
              ) : null}
              {view === "tree" && groupBy !== "hierarchy" && groupedTreeNodes !== null ? (
                <div className="grouped-routes">
                  {groupedTreeNodes.map(([groupName, groupNodes]) => (
                    <div key={groupName} className="route-group">
                      <h3>
                        {groupName} ({groupNodes.length})
                      </h3>
                      <ul className="result-list">
                        {groupNodes.map((node) => (
                          <li key={`${groupName}-${node.path}`}>
                            <button
                              type="button"
                              className={`link-button ${selected === node.path ? "route-selected" : ""}`}
                              onClick={() => handleSelect(node)}
                            >
                              {node.path}
                            </button>{" "}
                            <span className={`confidence-badge confidence-${node.confidence}`}>{node.confidence}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : null}
              {view === "graph" ? (
                <StructureGraph
                  nodes={visible.nodes}
                  edges={visible.edges}
                  selected={selected}
                  matches={matches}
                  fitSignal={fitSignal}
                  onSelect={handleSelect}
                />
              ) : null}
              {view === "3d" ? (
                <StructureGraph3d
                  nodes={visible.nodes}
                  selected={selected}
                  matches={matches}
                  fitSignal={fitSignal}
                  onSelect={handleSelect}
                />
              ) : null}
              {view === "origins" ? (
                <>
                  {cspTrust ? (
                    <div className="overview-metric-box" style={{ marginBottom: "0.75rem" }}>
                      <strong>CSP &amp; Cross-Origin Trust Directives</strong>
                      <p className="panel-note">
                        {Object.entries(cspTrust.directives)
                          .filter(([k]) => ["script-src", "connect-src", "frame-ancestors", "img-src"].includes(k))
                          .map(([k, v]) => `${k}: ${v.join(" ") || "(none)"}`)
                          .join(" · ") || "No script/connect/frame-ancestors directives."}
                      </p>
                    </div>
                  ) : null}
                  {externalOrigins.length === 0 ? (
                    <p className="empty-state">No external origins or sibling subdomains observed.</p>
                  ) : (
                    <ul className="result-list">
                      {externalOrigins.map((origin) => (
                        <li key={origin.origin}>
                          <span className="kind-badge">{origin.kind}</span> <strong>{origin.origin}</strong>
                          <p className="panel-note">Sources: {origin.sources.join(", ")}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : null}
              {view === "codeflow" ? (
                <div>
                  <div className="endpoint-controls">
                    <input
                      type="search"
                      className="endpoint-search"
                      aria-label="Filter functions or variables"
                      placeholder="Filter function, variable, or behavior (e.g. calls-api)…"
                      value={flowFilter}
                      onChange={(e) => setFlowFilter(e.target.value)}
                    />
                    <span className="panel-note">
                      {codeFlow
                        ? `${codeFlow.functions.length} of ${codeFlow.totalFunctions} functions · ${codeFlow.sharedVariables.length} shared state links`
                        : "No JS bodies retained in memory for Code Flow analysis."}
                    </span>
                  </div>
                  {codeFlow && codeFlow.sharedVariables.length > 0 ? (
                    <details className="advanced-section" open>
                      <summary>Shared State &amp; Variable Lineage ({codeFlow.sharedVariables.length})</summary>
                      <ul className="result-list">
                        {codeFlow.sharedVariables.slice(0, 25).map((link) => (
                          <li key={link.variable}>
                            <code>{link.variable}</code>{" "}
                            <span className="panel-note">
                              written by <strong>{link.writers.join(", ")}</strong> → read by{" "}
                              <strong>{link.readers.join(", ")}</strong>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                  {codeFlow && codeFlow.functions.length > 0 ? (
                    <div className="codeflow-grid">
                      {codeFlow.functions.slice(0, 60).map((fn) => (
                        <article key={fn.id} className="codeflow-card">
                          <h3>
                            <code>{fn.name}()</code>
                            {fn.exported ? <span className="kind-badge">export</span> : null}
                            <span className="panel-note">:{fn.line}</span>
                          </h3>
                          {fn.behaviors.length > 0 ? (
                            <div>
                              {fn.behaviors.map((b) => (
                                <span key={b} className="behavior-pill">
                                  {b}
                                </span>
                              ))}
                            </div>
                          ) : null}
                          {fn.calls.length > 0 ? (
                            <p className="panel-note">Calls → {fn.calls.join(", ")}</p>
                          ) : null}
                          {fn.calledBy.length > 0 ? (
                            <p className="panel-note">Called by ← {fn.calledBy.join(", ")}</p>
                          ) : null}
                          {fn.writes.length > 0 ? (
                            <p className="panel-note">Writes: {fn.writes.slice(0, 6).join(", ")}</p>
                          ) : null}
                          {fn.reads.length > 0 ? (
                            <p className="panel-note">Reads: {fn.reads.slice(0, 6).join(", ")}</p>
                          ) : null}
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className="empty-state">No JS functions extracted for this filter.</p>
                  )}
                </div>
              ) : null}
            </div>

            <aside className="structure-detail" aria-label="Selected route">
              <h2>Selected route</h2>
              {chosen === null ? (
                <p className="panel-note">Select a node to open its reconstruction.</p>
              ) : (
                <>
                  <p className="route-detail-path" title={chosen.path}>
                    {chosen.path}
                  </p>
                  <p>
                    Kind: <span className={`kind-badge kind-${chosen.kind}`}>{KIND_LABELS[chosen.kind]}</span>
                  </p>
                  {chosen.matched ? (
                    <p>
                      Source: <span className={`source-badge source-${chosen.source}`}>{SOURCE_LABELS[chosen.source]}</span>
                    </p>
                  ) : (
                    <p className="panel-note">A path prefix from a deeper route, not a discovered route itself.</p>
                  )}
                  <p>
                    Confidence: <strong>{chosen.confidence}</strong>
                    {selectedStatus !== null ? ` · HTTP ${selectedStatus}` : ""}
                  </p>
                  <p>{chosen.observed ? "Observed directly." : "Inferred from evidence. Mapper does not claim it was visited."}</p>
                  {selectedRelationships.outgoing.length > 0 || selectedRelationships.incoming.length > 0 ? (
                    <div className="rendering-note">
                      <p>
                        Relationships: {selectedRelationships.incoming.length} incoming ·{" "}
                        {selectedRelationships.outgoing.length} outgoing
                      </p>
                      <ul className="result-list">
                        {selectedRelationships.outgoing.slice(0, 8).map((rel, idx) => (
                          <li key={`out-${idx}`}>
                            → {rel.toRef} ({rel.kind})
                          </li>
                        ))}
                        {selectedRelationships.incoming.slice(0, 8).map((rel, idx) => (
                          <li key={`in-${idx}`}>
                            ← {rel.fromRef} ({rel.kind})
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {selectedRendering === null ? (
                    <p className="panel-note">Rendering: not estimated for this route (it was not fetched).</p>
                  ) : (
                    <div className="rendering-note">
                      <p>
                        Rendering: <strong>{RENDERING_LABELS[selectedRendering.model]}</strong>{" "}
                        ({selectedRendering.confidence})
                      </p>
                      <ul className="result-list">
                        {selectedRendering.evidence.map((line, index) => (
                          <li key={index}>{line}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <button type="button" className="button button-secondary" onClick={() => handleSelect(chosen)}>
                    Open reconstruction
                  </button>
                </>
              )}
            </aside>
          </div>
        </>
      ) : null}
    </section>
  );
}
