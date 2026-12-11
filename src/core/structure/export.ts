import type { GraphEdge, GraphNode, RouteNode } from "./hierarchy.ts";
import type { NodePosition } from "./graph.ts";

function mermaidId(path: string, index: number): string {
  const safe = path.replace(/[^a-zA-Z0-9]/g, "_").replace(/^_+|_+$/g, "");
  return `n_${index}_${safe || "root"}`;
}

function escapeMermaid(label: string): string {
  return label.replace(/"/g, "'");
}

/** Export the route tree as a Mermaid flowchart (TD). */
export function exportTreeMermaid(root: RouteNode): string {
  const lines: string[] = ["flowchart TD"];
  let counter = 0;

  function visit(node: RouteNode, parentId: string | null): void {
    const id = mermaidId(node.path, counter++);
    const label = `${node.path} (${node.confidence})`;
    lines.push(`  ${id}["${escapeMermaid(label)}"]`);
    if (parentId !== null) {
      lines.push(`  ${parentId} --> ${id}`);
    }
    for (const child of node.children) {
      visit(child, id);
    }
  }

  visit(root, null);
  return lines.join("\n");
}

/** Export the route tree as formatted JSON. */
export function exportTreeJson(root: RouteNode): string {
  return JSON.stringify(root, null, 2);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Export the 2D graph layout as a standalone SVG diagram. */
export function exportGraphSvg(
  graph: { nodes: readonly GraphNode[]; edges: readonly GraphEdge[] },
  positions: readonly NodePosition[],
): string {
  const boxWidth = 170;
  const boxHeight = 38;
  const maxX = positions.reduce((m, p) => Math.max(m, p.x + boxWidth / 2 + 40), 400);
  const maxY = positions.reduce((m, p) => Math.max(m, p.y + boxHeight + 40), 240);
  const width = Math.ceil(maxX);
  const height = Math.ceil(maxY);
  const byId = new Map(positions.map((p) => [p.id, p]));
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));

  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="100%" height="100%" fill="#f6f8fb"/>`,
  ];

  for (const edge of graph.edges) {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to) continue;
    lines.push(
      `<line x1="${from.x}" y1="${from.y + boxHeight / 2}" x2="${to.x}" y2="${to.y - boxHeight / 2}" stroke="#94a3b8" stroke-width="1.5"/>`,
    );
  }

  for (const pos of positions) {
    const node = nodeById.get(pos.id);
    const label = node ? `${node.label} (${node.confidence})` : pos.id;
    const x = pos.x - boxWidth / 2;
    const y = pos.y - boxHeight / 2;
    lines.push(
      `<rect x="${x}" y="${y}" width="${boxWidth}" height="${boxHeight}" rx="6" fill="#ffffff" stroke="#477daf" stroke-width="1.5"/>`,
      `<text x="${pos.x}" y="${pos.y + 4}" font-family="sans-serif" font-size="11" text-anchor="middle" fill="#1b2430">${escapeXml(label)}</text>`,
    );
  }

  lines.push("</svg>");
  return lines.join("\n");
}
