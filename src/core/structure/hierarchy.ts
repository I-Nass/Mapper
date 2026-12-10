/**
 * Route hierarchy (Section 5.1, Phase 3).
 *
 * Pure functions. The same RouteNode objects feed the tree, the 2D graph and
 * the optional 3D view. An inferred node never becomes observed.
 */

import type { DiscoveredRoute, RouteConfidence } from "../discovery/crawler.ts";

export type Confidence = RouteConfidence;

export interface RouteNode {
  path: string;
  segment: string;
  depth: number;
  observed: boolean;
  confidence: Confidence;
  source: "html-link" | "js-route" | "manifest" | "browser";
  children: RouteNode[];
}

export interface GraphNode {
  id: string;
  path: string;
  label: string;
  depth: number;
  observed: boolean;
  confidence: Confidence;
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

function createNode(path: string, segment: string, depth: number): RouteNode {
  return {
    path,
    segment,
    depth,
    observed: false,
    confidence: "inferred",
    source: "html-link",
    children: [],
  };
}

function mergeNode(node: RouteNode, route: DiscoveredRoute): void {
  node.observed = node.observed || route.observed;
  if (CONFIDENCE_RANK[route.confidence] > CONFIDENCE_RANK[node.confidence]) {
    node.confidence = route.confidence;
  }
  if (route.observed) {
    node.source = route.source;
  }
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
