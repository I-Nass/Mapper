import type { RouteKind, RouteNode } from "../../core/structure/hierarchy.ts";

interface RouteTreeProps {
  nodes: readonly RouteNode[];
  selected: string | null;
  onSelect: (route: RouteNode) => void;
  level?: number;
}

export const KIND_LABELS: Record<RouteKind, string> = {
  view: "View",
  query: "Query",
  asset: "Asset",
  other: "Other",
};

export const SOURCE_LABELS: Record<RouteNode["source"], string> = {
  "html-link": "Link",
  "js-route": "JS",
  manifest: "Manifest",
  browser: "Browser",
  robots: "robots.txt",
  sitemap: "Sitemap",
};

function badge(confidence: RouteNode["confidence"]): string {
  return confidence.charAt(0).toUpperCase() + confidence.slice(1);
}

/** Accessible tree. The kind, source and confidence words are always visible. */
export function RouteTree({ nodes, selected, onSelect, level = 1 }: RouteTreeProps) {
  return (
    <ul role="tree" aria-label="Route tree" className="route-tree">
      {nodes.map((node) => {
        const expanded = node.children.length > 0;
        const source = node.matched ? SOURCE_LABELS[node.source] : null;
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
              // The segment is trimmed in the tree, so the full path is on hover
              // and in the accessible name.
              title={node.path}
              aria-label={`${node.path}, ${KIND_LABELS[node.kind]}${source === null ? "" : `, ${source}`}, ${node.confidence}${
                node.observed ? ", observed" : ", inferred"
              }`}
              onClick={() => onSelect(node)}
            >
              <span className="route-node-label">{node.segment === "/" ? "/" : node.segment}</span>
              <span className={`kind-badge kind-${node.kind}`}>{KIND_LABELS[node.kind]}</span>
              {source === null ? null : <span className={`source-badge source-${node.source}`}>{source}</span>}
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
