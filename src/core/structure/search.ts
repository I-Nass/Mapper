/**
 * Search and filtering for the structure views (Section 5.1, Phase 4).
 *
 * A site can hold thousands of routes, so a viewer needs to find one. The
 * search matches the path text and can also narrow by kind, source and
 * confidence. It never hides a node on its own: the graph dims what does not
 * match, so the shape of the map is still visible ("classify and show all").
 */

import type { Confidence, GraphNode, RouteKind, RouteSource } from "./hierarchy.ts";

export interface StructureSearch {
  text: string;
  kinds: RouteKind[];
  sources: RouteSource[];
  confidences: Confidence[];
}

export const EMPTY_SEARCH: StructureSearch = {
  text: "",
  kinds: [],
  sources: [],
  confidences: [],
};

export function isSearchActive(search: StructureSearch): boolean {
  return (
    search.text.trim() !== "" ||
    search.kinds.length > 0 ||
    search.sources.length > 0 ||
    search.confidences.length > 0
  );
}

export function matchesNode(node: GraphNode, search: StructureSearch): boolean {
  const text = search.text.trim().toLowerCase();
  if (text !== "" && !node.path.toLowerCase().includes(text) && !node.label.toLowerCase().includes(text)) {
    return false;
  }
  if (search.kinds.length > 0 && !search.kinds.includes(node.kind)) {
    return false;
  }
  if (search.sources.length > 0 && !search.sources.includes(node.source)) {
    return false;
  }
  if (search.confidences.length > 0 && !search.confidences.includes(node.confidence)) {
    return false;
  }
  return true;
}

/** The ids of every node that matches. Empty when the search is not active. */
export function matchingIds(nodes: readonly GraphNode[], search: StructureSearch): Set<string> {
  const ids = new Set<string>();
  if (!isSearchActive(search)) {
    return ids;
  }
  for (const node of nodes) {
    if (matchesNode(node, search)) {
      ids.add(node.id);
    }
  }
  return ids;
}
