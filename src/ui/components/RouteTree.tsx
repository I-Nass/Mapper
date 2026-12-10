import type { RouteNode } from "../../core/structure/hierarchy.ts";

interface RouteTreeProps {
  nodes: readonly RouteNode[];
  selected: string | null;
  onSelect: (route: RouteNode) => void;
  level?: number;
}

function badge(confidence: RouteNode["confidence"]): string {
  return confidence.charAt(0).toUpperCase() + confidence.slice(1);
}

/** Accessible tree. The confidence word is always visible. */
export function RouteTree({ nodes, selected, onSelect, level = 1 }: RouteTreeProps) {
  return (
    <ul role="tree" aria-label="Route tree" className="route-tree">
      {nodes.map((node) => {
        const expanded = node.children.length > 0;
        return (
          <li
            key={node.path}
            role="treeitem"
            aria-level={level}
            aria-expanded={expanded ? true : undefined}
            aria-selected={selected === node.path}
            className="route-tree-item"
          >
            <button
              type="button"
              className={`route-node ${selected === node.path ? "route-node-selected" : ""}`}
              onClick={() => onSelect(node)}
            >
              <span className="route-node-label">{node.segment === "/" ? "/" : node.segment}</span>
              <span className={`confidence-badge confidence-${node.confidence}`}>{badge(node.confidence)}</span>
              {node.observed ? <span className="visually-hidden">Observed route</span> : null}
            </button>
            {expanded ? <RouteTree nodes={node.children} selected={selected} onSelect={onSelect} level={level + 1} /> : null}
          </li>
        );
      })}
    </ul>
  );
}
