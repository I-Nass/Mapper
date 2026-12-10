/**
 * Graph layout (Section 5.1, Phase 3).
 *
 * A simple layered layout. It is deterministic, so a test can check it and the
 * 3D view can use the same positions.
 */

import type { GraphEdge, GraphNode } from "./hierarchy.ts";

export interface NodePosition {
  id: string;
  x: number;
  y: number;
  depth: number;
}

export interface LayoutOptions {
  /** Minimum width. The layout widens past this when a layer is crowded. */
  width?: number;
  layerHeight?: number;
  padding?: number;
  /** Horizontal size of one node box, used to keep a crowded layer readable. */
  nodeWidth?: number;
  /** Horizontal gap between node boxes in the same layer. */
  nodeGap?: number;
}

export function layoutLayers(
  nodes: readonly GraphNode[],
  _edges: readonly GraphEdge[] = [],
  options: LayoutOptions = {},
): NodePosition[] {
  const width = options.width ?? 720;
  const layerHeight = options.layerHeight ?? 110;
  const padding = options.padding ?? 40;
  const nodeWidth = options.nodeWidth ?? 92;
  const nodeGap = options.nodeGap ?? 18;

  const layers = new Map<number, GraphNode[]>();
  for (const node of nodes) {
    const layer = layers.get(node.depth) ?? [];
    layer.push(node);
    layers.set(node.depth, layer);
  }

  // A large site can put thousands of routes on one depth. Widen the canvas so
  // those nodes never overlap; a viewer then zooms out to see the whole map.
  const busiest = [...layers.values()].reduce((most, layer) => Math.max(most, layer.length), 0);
  const contentWidth = Math.max(width, padding * 2 + Math.max(0, busiest - 1) * (nodeWidth + nodeGap));

  const positions: NodePosition[] = [];
  for (const [depth, layer] of [...layers.entries()].sort((left, right) => left[0] - right[0])) {
    layer.sort((left, right) => left.path.localeCompare(right.path));
    const step = layer.length === 1 ? 0 : (contentWidth - padding * 2) / (layer.length - 1);
    for (const [index, node] of layer.entries()) {
      positions.push({
        id: node.id,
        x: layer.length === 1 ? contentWidth / 2 : padding + step * index,
        y: padding + depth * layerHeight,
        depth,
      });
    }
  }

  return positions;
}
