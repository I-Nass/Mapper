import type { GraphNode } from "../../core/structure/hierarchy.ts";
import { layout3d } from "../../core/structure/graph3d.ts";

interface StructureGraph3dProps {
  nodes: readonly GraphNode[];
  selected: string | null;
  onSelect: (node: GraphNode) => void;
}

/** Optional CSS-3D view. The 2D tree is always the accessible fallback. */
export function StructureGraph3d({ nodes, selected, onSelect }: StructureGraph3dProps) {
  const positions = layout3d(nodes, { width: 720, depthGap: 90, padding: 60 });
  const byId = new Map(nodes.map((node) => [node.id, node]));

  return (
    <div className="structure-3d" role="group" aria-label="3D route view">
      <p className="panel-note">3D view. Use the tree for the accessible view.</p>
      <div className="structure-3d-stage">
        {positions.map((position) => {
          const node = byId.get(position.id);
          if (node === undefined) {
            return null;
          }
          return (
            <button
              key={node.id}
              type="button"
              className={`structure-3d-node ${selected === node.path ? "structure-3d-node-selected" : ""}`}
              style={{
                transform: `translate3d(${position.x}px, ${position.y}px, ${position.z}px) scale(${position.scale})`,
              }}
              onClick={() => onSelect(node)}
            >
              {node.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
