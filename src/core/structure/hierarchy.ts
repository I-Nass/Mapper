/**
 * Route hierarchy (Section 5.1, Phase 3).
 *
 * Pure functions. The same RouteNode objects feed the tree, the 2D graph and
 * the optional 3D view. An inferred node never becomes observed.
 */

import type { DiscoveredRoute, RouteConfidence } from "../discovery/crawler.ts";

export type Confidence = RouteConfidence;

/**
 * A best-effort label for a path. The JavaScript heuristic records any quoted
 * "/"-string, so a tree of inferred routes holds assets, query variants and
 * stray fragments next to real pages. The kind separates them by the text of
 * the path alone. It is a heuristic, not an observation about the site.
 */
export type RouteKind = "view" | "query" | "asset" | "other";

/** How a route was discovered. A bare path prefix has no source of its own. */
export type RouteSource = "html-link" | "js-route" | "manifest" | "browser" | "robots" | "sitemap";

export interface RouteNode {
  path: string;
  segment: string;
  depth: number;
  observed: boolean;
  confidence: Confidence;
  source: RouteSource;
  kind: RouteKind;
  /** True once a discovered route has merged here. False for a bare path prefix. */
  matched: boolean;
  children: RouteNode[];
}

export interface GraphNode {
  id: string;
  path: string;
  label: string;
  depth: number;
  observed: boolean;
  confidence: Confidence;
  source: RouteSource;
  kind: RouteKind;
}

export interface GraphEdge {
  from: string;
  to: string;
}

const CONFIDENCE_RANK: Record<Confidence, number> = {
  observed: 5,
  reconstructed: 4,
  partial: 3,
  inferred: 2,
  unavailable: 1,
};

function normalisePath(value: string): string {
  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "/") {
    return "/";
  }
  const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return path.replace(/\/+$/, "") || "/";
}

function segmentsOf(path: string): string[] {
  return path.split("/").filter((segment) => segment !== "");
}

/** File extensions that mark a path as a static asset rather than a page. */
const ASSET_EXTENSIONS = new Set([
  "js", "mjs", "cjs", "map",
  "css", "scss", "sass", "less",
  "png", "jpg", "jpeg", "gif", "svg", "webp", "avif", "ico", "bmp",
  "woff", "woff2", "ttf", "otf", "eot",
  "mp4", "webm", "ogg", "ogv", "mp3", "wav", "m4a",
  "json", "xml", "txt", "pdf", "wasm", "webmanifest", "csv",
]);

export function classifyPath(path: string): RouteKind {
  const trimmed = path.trim();
  if (trimmed === "" || trimmed === "/") {
    return "view";
  }
  const withoutQuery = trimmed.split("?")[0]?.split("#")[0] ?? trimmed;
  const last = segmentsOf(withoutQuery).pop() ?? "";
  const dot = last.lastIndexOf(".");
  if (dot > 0 && ASSET_EXTENSIONS.has(last.slice(dot + 1).toLowerCase())) {
    return "asset";
  }
  if (trimmed.includes("?")) {
    return "query";
  }
  if (last.startsWith("_") || /^[0-9]+$/.test(last)) {
    return "other";
  }
  return "view";
}

function createNode(path: string, segment: string, depth: number): RouteNode {
  return {
    path,
    segment,
    depth,
    observed: false,
    confidence: "inferred",
    source: "html-link",
    kind: classifyPath(path),
    matched: false,
    children: [],
  };
}

function mergeNode(node: RouteNode, route: DiscoveredRoute): void {
  node.observed = node.observed || route.observed;
  // A bare prefix starts as html-link. Once a real route merges here, its own
  // source takes over, so a JS-derived node never keeps the link placeholder.
  if (!node.matched || CONFIDENCE_RANK[route.confidence] >= CONFIDENCE_RANK[node.confidence]) {
    node.source = route.source;
  }
  if (CONFIDENCE_RANK[route.confidence] > CONFIDENCE_RANK[node.confidence]) {
    node.confidence = route.confidence;
  }
  node.matched = true;
}

export function buildRouteTree(routes: DiscoveredRoute[]): RouteNode {
  const root = createNode("/", "/", 0);

  for (const route of routes) {
    const path = normalisePath(route.path);
    const segments = segmentsOf(path);
    let current = root;

    if (segments.length === 0) {
      mergeNode(current, route);
      continue;
    }

    let currentPath = "";
    for (const [index, segment] of segments.entries()) {
      currentPath += `/${segment}`;
      let child = current.children.find((entry) => entry.segment === segment);
      if (child === undefined) {
        child = createNode(currentPath, segment, index + 1);
        current.children.push(child);
      }
      current = child;
    }

    mergeNode(current, route);
  }

  const sort = (node: RouteNode): void => {
    node.children.sort((left, right) => left.segment.localeCompare(right.segment));
    for (const child of node.children) {
      sort(child);
    }
  };
  sort(root);

  return root;
}

export function toGraph(tree: RouteNode): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];

  const walk = (node: RouteNode): void => {
    nodes.push({
      id: node.path,
      path: node.path,
      label: node.segment,
      depth: node.depth,
      observed: node.observed,
      confidence: node.confidence,
      source: node.source,
      kind: node.kind,
    });
    for (const child of node.children) {
      edges.push({ from: node.path, to: child.path });
      walk(child);
    }
  };

  walk(tree);
  return { nodes, edges };
}

/** Every node in depth-first order. Useful for a list or a detail pane. */
export function flattenTree(tree: RouteNode): RouteNode[] {
  const result: RouteNode[] = [];
  const walk = (node: RouteNode): void => {
    result.push(node);
    for (const child of node.children) {
      walk(child);
    }
  };
  walk(tree);
  return result;
}
