import type { GraphEdge, GraphNode } from "../../core/structure/hierarchy.ts";
import { layoutLayers } from "../../core/structure/graph.ts";

interface StructureGraphProps {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  selected: string | null;
  onSelect: (node: GraphNode) => void;
}

export function StructureGraph({ nodes, edges, selected, onSelect }: StructureGraphProps) {
  const positions = layoutLayers(nodes, edges, { width: 720, layerHeight: 100, padding: 50 });
  const byId = new Map(positions.map((position) => [position.id, position]));
  const height = Math.max(220, ...positions.map((position) => position.y + 70));

  return (
    <svg className="structure-graph" viewBox={`0 0 720 ${height}`} role="group" aria-label="Route graph">
      {edges.map((edge) => {
        const from = byId.get(edge.from);
        const to = byId.get(edge.to);
        if (from === undefined || to === undefined) {
          return null;
        }
        return (
          <line
            key={`${edge.from}-${edge.to}`}
            x1={from.x}
            y1={from.y}
            x2={to.x}
            y2={to.y}
            className="structure-edge"
          />
        );
      })}
      {nodes.map((node) => {
        const position = byId.get(node.id);
        if (position === undefined) {
          return null;
        }
        const active = selected === node.path;
        return (
          <g
            key={node.id}
            className={`structure-node ${active ? "structure-node-selected" : ""}`}
            role="button"
            tabIndex={0}
            aria-label={`${node.path}, ${node.confidence}${node.observed ? ", observed" : ", inferred"}`}
            onClick={() => onSelect(node)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect(node);
              }
            }}
          >
            <rect x={position.x - 46} y={position.y - 16} width={92} height={32} rx={8} />
            <text x={position.x} y={position.y + 4} textAnchor="middle">
              {node.label.length > 14 ? `${node.label.slice(0, 13)}…` : node.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
