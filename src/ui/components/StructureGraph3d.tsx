import { useMemo } from "react";

import type { GraphNode } from "../../core/structure/hierarchy.ts";
import { layout3d } from "../../core/structure/graph3d.ts";
import { contentBounds } from "../../core/structure/viewport.ts";
import { GraphViewportControls } from "./GraphViewportControls.tsx";
import { useGraphViewport } from "./useGraphViewport.ts";

interface StructureGraph3dProps {
  nodes: readonly GraphNode[];
  selected: string | null;
  /** Ids that match the search, or null when no search is active. */
  matches: ReadonlySet<string> | null;
  /** Bump this to ask the view to fit again, for example when entering focus mode. */
  fitSignal?: number;
  onSelect: (node: GraphNode) => void;
}

const BOX_WIDTH = 110;
const BOX_HEIGHT = 34;
const LAYOUT_WIDTH = 720;

/**
 * Optional CSS-3D view. It carries the same options as the 2D graph: zoom out
 * to the whole map, drag to pan, Fit, and a search that dims what does not
 * match. The 2D tree is always the accessible fallback.
 */
export function StructureGraph3d({
  nodes,
  selected,
  matches,
  fitSignal = 0,
  onSelect,
}: StructureGraph3dProps) {
  const positions = useMemo(
    () => layout3d(nodes, { width: LAYOUT_WIDTH, depthGap: 120, padding: 60, nodeWidth: BOX_WIDTH, nodeGap: 24 }),
    [nodes],
  );
  const byId = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const bounds = useMemo(
    () => contentBounds(positions.map((position) => ({ x: position.x, y: position.y })), BOX_WIDTH, BOX_HEIGHT),
    [positions],
  );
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
        className={`graph-viewport graph-viewport-3d ${viewport.dragging ? "is-dragging" : ""}`}
        role="group"
        aria-label="3D route view. Drag the background to pan, scroll to zoom, use the tree for the accessible view."
        tabIndex={0}
        onDoubleClick={viewport.fit}
        {...viewport.handlers}
      >
        <div
          className="structure-3d-camera"
          style={{ transform: `translate(${viewport.pan.x}px, ${viewport.pan.y}px) scale(${viewport.zoom})` }}
        >
          <div className="structure-3d-stage">
            {positions.map((position) => {
              const node = byId.get(position.id);
              if (node === undefined) {
                return null;
              }
              const dim = matches !== null && !matches.has(node.id);
              return (
                <button
                  key={node.id}
                  type="button"
                  data-graph-node
                  className={`structure-3d-node kind-${node.kind} ${
                    selected === node.path ? "structure-3d-node-selected" : ""
                  } ${dim ? "graph-dim" : ""}`}
                  style={{
                    transform: `translate3d(${position.x}px, ${position.y}px, ${position.z}px) scale(${position.scale})`,
                  }}
                  title={node.path}
                  aria-label={`${node.path}, ${node.kind}, ${node.confidence}${node.observed ? ", observed" : ", inferred"}`}
                  onClick={() => {
                    if (viewport.consumeDrag()) {
                      return;
                    }
                    onSelect(node);
                  }}
                >
                  {node.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <p className="panel-note graph-help">
        Depth runs away from you. Drag the background to pan, scroll to zoom out to the whole map.
      </p>
    </div>
  );
}
