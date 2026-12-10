import { useMemo } from "react";

import type { GraphEdge, GraphNode } from "../../core/structure/hierarchy.ts";
import { layoutLayers } from "../../core/structure/graph.ts";
import { contentBounds } from "../../core/structure/viewport.ts";
import { GraphViewportControls } from "./GraphViewportControls.tsx";
import { useGraphViewport } from "./useGraphViewport.ts";

interface StructureGraphProps {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  selected: string | null;
  /** Ids that match the search, or null when no search is active. */
  matches: ReadonlySet<string> | null;
  /** Bump this to ask the view to fit again, for example when entering focus mode. */
  fitSignal?: number;
  onSelect: (node: GraphNode) => void;
}

const BOX_WIDTH = 92;
const BOX_HEIGHT = 32;
const LAYOUT_WIDTH = 720;

/**
 * The 2D route graph. Nodes are placed by depth, coloured by kind and drawn
 * dashed when they are only inferred. A large site widens the canvas, so the
 * viewer can zoom out to the whole map, drag to pan and the search dims what
 * does not match without ever hiding it.
 */
export function StructureGraph({
  nodes,
  edges,
  selected,
  matches,
  fitSignal = 0,
  onSelect,
}: StructureGraphProps) {
  const positions = useMemo(
    () =>
      layoutLayers(nodes, edges, {
        width: LAYOUT_WIDTH,
        layerHeight: 104,
        padding: 60,
        nodeWidth: BOX_WIDTH,
        nodeGap: 20,
      }),
    [nodes, edges],
  );
  const byId = useMemo(() => new Map(positions.map((position) => [position.id, position])), [positions]);
  const bounds = useMemo(() => contentBounds(positions, BOX_WIDTH, BOX_HEIGHT), [positions]);
  const viewport = useGraphViewport(bounds, { fitSignal });
  const matched = matches === null ? 0 : matches.size;
  const summary = `${nodes.length} node${nodes.length === 1 ? "" : "s"}${
    matches === null ? "" : `, ${matched} matching`
  }`;

  return (
    <div className="graph-frame">
      <GraphViewportControls zoom={viewport.zoom} onZoom={viewport.setZoom} onFit={viewport.fit} summary={summary} />
      <div
        ref={viewport.ref}
        className={`graph-viewport ${viewport.dragging ? "is-dragging" : ""}`}
        role="group"
        aria-label="Route graph. Drag the background to pan, scroll to zoom, use the tree for the accessible view."
        aria-describedby="graph-help"
        tabIndex={0}
        onDoubleClick={viewport.fit}
        {...viewport.handlers}
      >
        <svg className="structure-graph" width={viewport.size.width} height={viewport.size.height}>
          <g transform={`translate(${viewport.pan.x} ${viewport.pan.y}) scale(${viewport.zoom})`}>
            {edges.map((edge) => {
              const from = byId.get(edge.from);
              const to = byId.get(edge.to);
              if (from === undefined || to === undefined) {
                return null;
              }
              const dim = matches !== null && (!matches.has(edge.from) || !matches.has(edge.to));
              return (
                <line
                  key={`${edge.from}-${edge.to}`}
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                  className={`structure-edge ${dim ? "graph-dim" : ""}`}
                />
              );
            })}
            {nodes.map((node) => {
              const position = byId.get(node.id);
              if (position === undefined) {
                return null;
              }
              const active = selected === node.path;
              const dim = matches !== null && !matches.has(node.id);
              return (
                <g
                  key={node.id}
                  data-graph-node
                  className={`structure-node kind-${node.kind} ${active ? "structure-node-selected" : ""} ${
                    dim ? "graph-dim" : ""
                  } ${node.observed ? "" : "structure-node-inferred"}`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${node.path}, ${node.kind}, ${node.confidence}${node.observed ? ", observed" : ", inferred"}`}
                  onClick={() => {
                    if (viewport.consumeDrag()) {
                      return;
                    }
                    onSelect(node);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect(node);
                    }
                  }}
                >
                  <title>{node.path}</title>
                  <rect
                    x={position.x - BOX_WIDTH / 2}
                    y={position.y - BOX_HEIGHT / 2}
                    width={BOX_WIDTH}
                    height={BOX_HEIGHT}
                    rx={8}
                  />
                  <text x={position.x} y={position.y + 4} textAnchor="middle">
                    {node.label.length > 14 ? `${node.label.slice(0, 13)}…` : node.label}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
      </div>
      <p id="graph-help" className="panel-note graph-help">
        Drag the background to pan. Scroll to zoom, or use the slider to zoom out to the whole map. Double-click to fit.
      </p>
    </div>
  );
}
