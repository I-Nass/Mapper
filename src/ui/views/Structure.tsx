import { useMemo, useState } from "react";

import type { CrawlResult } from "../../core/discovery/crawler.ts";
import { RENDERING_LABELS } from "../../core/rendering/classify.ts";
import type { GraphNode, RouteNode } from "../../core/structure/hierarchy.ts";
import { buildRouteTree, classifyPath, flattenTree, toGraph } from "../../core/structure/hierarchy.ts";
import type { SessionView } from "../session.ts";
import { KIND_LABELS, RouteTree, SOURCE_LABELS } from "../components/RouteTree.tsx";
import { StructureGraph } from "../components/StructureGraph.tsx";
import { StructureGraph3d } from "../components/StructureGraph3d.tsx";

interface StructureProps {
  session: SessionView | null;
  crawl: CrawlResult | null;
  scanning: boolean;
  onSelect: (route: string) => void;
}

export function Structure({ session, crawl, scanning, onSelect }: StructureProps) {
  const [view, setView] = useState<"tree" | "graph" | "3d">("tree");
  const [selected, setSelected] = useState<string | null>(null);
  const [hideAssets, setHideAssets] = useState(false);

  const routes = useMemo(() => {
    const all = crawl?.routes ?? [];
    return hideAssets ? all.filter((entry) => classifyPath(entry.path) !== "asset") : all;
  }, [crawl, hideAssets]);

  const tree = useMemo(() => (crawl === null ? null : buildRouteTree(routes)), [crawl, routes]);
  const graph = useMemo(() => (tree === null ? null : toGraph(tree)), [tree]);
  const chosen = useMemo(() => {
    if (tree === null || selected === null) {
      return null;
    }
    return flattenTree(tree).find((node) => node.path === selected) ?? null;
  }, [tree, selected]);

  const selectedRendering =
    chosen === null ? null : (crawl?.rendering?.routes[chosen.path] ?? null);

  function handleSelect(node: RouteNode | GraphNode): void {
    setSelected(node.path);
    onSelect(node.path);
  }

  if (session === null) {
    return (
      <section className="panel" aria-labelledby="structure-title">
        <h1 id="structure-title">Structure</h1>
        <p className="panel-note">Start a session on the New scan tab to build the route tree.</p>
      </section>
    );
  }

  return (
    <section className="panel panel-wide" aria-labelledby="structure-title">
      <h1 id="structure-title">Structure</h1>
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

      {!scanning && tree !== null && graph !== null ? (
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
            <button type="button" className={`button ${view === "tree" ? "button-primary" : "button-secondary"}`} onClick={() => setView("tree")}>
              Tree
            </button>
            <button type="button" className={`button ${view === "graph" ? "button-primary" : "button-secondary"}`} onClick={() => setView("graph")}>
              Graph
            </button>
            <button type="button" className={`button ${view === "3d" ? "button-primary" : "button-secondary"}`} onClick={() => setView("3d")}>
              3D view
            </button>
          </div>

          <label className="structure-filter">
            <input type="checkbox" checked={hideAssets} onChange={(event) => setHideAssets(event.target.checked)} />
            Hide asset paths (images, scripts, styles)
          </label>

          <div className="structure-layout">
            <div className="structure-main">
              {view === "tree" ? <RouteTree nodes={[tree]} selected={selected} onSelect={handleSelect} /> : null}
              {view === "graph" ? (
                <StructureGraph nodes={graph.nodes} edges={graph.edges} selected={selected} onSelect={handleSelect} />
              ) : null}
              {view === "3d" ? <StructureGraph3d nodes={graph.nodes} selected={selected} onSelect={handleSelect} /> : null}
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
                  </p>
                  <p>{chosen.observed ? "Observed directly." : "Inferred from evidence. Mapper does not claim it was visited."}</p>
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
