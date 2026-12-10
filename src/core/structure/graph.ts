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
  width?: number;
  layerHeight?: number;
  padding?: number;
}

export function layoutLayers(
  nodes: readonly GraphNode[],
  _edges: readonly GraphEdge[] = [],
  options: LayoutOptions = {},
): NodePosition[] {
  const width = options.width ?? 720;
  const layerHeight = options.layerHeight ?? 110;
  const padding = options.padding ?? 40;

  const layers = new Map<number, GraphNode[]>();
  for (const node of nodes) {
    const layer = layers.get(node.depth) ?? [];
    layer.push(node);
    layers.set(node.depth, layer);
  }

  const positions: NodePosition[] = [];
  for (const [depth, layer] of [...layers.entries()].sort((left, right) => left[0] - right[0])) {
    layer.sort((left, right) => left.path.localeCompare(right.path));
    const step = layer.length === 1 ? 0 : (width - padding * 2) / (layer.length - 1);
    for (const [index, node] of layer.entries()) {
      positions.push({
        id: node.id,
        x: layer.length === 1 ? width / 2 : padding + step * index,
        y: padding + depth * layerHeight,
        depth,
      });
    }
  }

  return positions;
}
