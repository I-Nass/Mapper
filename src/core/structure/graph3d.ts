/**
 * Optional 3D layout (Phase 6).
 *
 * Pure math. The 2D tree stays the accessible fallback.
 */

import type { GraphNode } from "./hierarchy.ts";
import { layoutLayers } from "./graph.ts";

export interface Node3d {
  id: string;
  x: number;
  y: number;
  z: number;
  scale: number;
}

export interface Layout3dOptions {
  width?: number;
  depthGap?: number;
  padding?: number;
  nodeWidth?: number;
  nodeGap?: number;
}

export function layout3d(nodes: readonly GraphNode[], options: Layout3dOptions = {}): Node3d[] {
  const width = options.width ?? 720;
  const depthGap = options.depthGap ?? 120;
  const padding = options.padding ?? 40;
  const nodeWidth = options.nodeWidth ?? 92;
  const nodeGap = options.nodeGap ?? 18;
  const flat = layoutLayers(nodes, [], { width, layerHeight: depthGap, padding, nodeWidth, nodeGap });

  return flat.map((position) => ({
    id: position.id,
    x: position.x,
    y: position.depth * depthGap,
    z: position.depth * -depthGap,
    scale: Math.max(0.5, 1 - position.depth * 0.08),
  }));
}
