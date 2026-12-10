import { useMemo, useState } from "react";

import type { DiscoveredRoute } from "../../core/discovery/crawler.ts";
import type { GraphNode, RouteNode } from "../../core/structure/hierarchy.ts";
import { buildRouteTree, flattenTree, toGraph } from "../../core/structure/hierarchy.ts";
import type { ScanResult } from "../scanBrowser.ts";
import type { SessionView } from "../session.ts";
import { RouteTree } from "../components/RouteTree.tsx";
import { StructureGraph } from "../components/StructureGraph.tsx";
import { StructureGraph3d } from "../components/StructureGraph3d.tsx";

interface StructureProps {
  session: SessionView | null;
  result: ScanResult | null;
  scanning: boolean;
  onSelect: (route: string) => void;
}

function pathOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.pathname || "/";
  } catch {
    return null;
  }
}

function routesFromScan(result: ScanResult): DiscoveredRoute[] {
  const rootPath = pathOf(result.finalUrl) ?? "/";
  const routes: DiscoveredRoute[] = [
    {
      path: rootPath,
      depth: 0,
      parentPath: null,
      observed: true,
      source: "html-link",
      confidence: "observed",
    },
  ];

  const seen = new Set([rootPath]);
  for (const link of result.links) {
    const path = pathOf(link.href);
    if (path === null || path === rootPath || seen.has(path)) {
      continue;
    }
    seen.add(path);
    routes.push({
      path,
      depth: 1,
      parentPath: rootPath,
      observed: true,
      source: "html-link",
      confidence: "observed",
    });
  }

  return routes;
}

export function Structure({ session, result, scanning, onSelect }: StructureProps) {
  const [view, setView] = useState<"tree" | "graph" | "3d">("tree");
  const [selected, setSelected] = useState<string | null>(null);

  const tree = useMemo(() => (result === null ? null : buildRouteTree(routesFromScan(result))), [result]);
  const graph = useMemo(() => (tree === null ? null : toGraph(tree)), [tree]);
  const chosen = useMemo(() => {
    if (tree === null || selected === null) {
      return null;
    }
    return flattenTree(tree).find((node) => node.path === selected) ?? null;
  }, [tree, selected]);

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
        Target {session.targetUrl}. A confidence word marks every route, so colour is not the only signal.
      </p>

      {scanning ? <p className="panel-note">Scanning the target…</p> : null}
      {!scanning && result === null ? (
        <p className="empty-state">No route data yet. Start a scan on the New scan tab.</p>
      ) : null}
      {!scanning && result !== null && result.error !== null ? (
        <p className="panel-note">Scan failed: {result.error}</p>
      ) : null}

      {!scanning && tree !== null && graph !== null ? (
        <>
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

          <div className="structure-layout">
            <div className="structure-main">
              {view === "tree" ? <RouteTree nodes={tree.children} selected={selected} onSelect={handleSelect} /> : null}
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
                  <p className="route-detail-path">{chosen.path}</p>
                  <p>
                    Confidence: <strong>{chosen.confidence}</strong>
                  </p>
                  <p>{chosen.observed ? "Observed directly." : "Inferred from evidence. Mapper does not claim it was visited."}</p>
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
