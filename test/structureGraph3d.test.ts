import test from "node:test";
import assert from "node:assert/strict";

import type { GraphNode } from "../src/core/structure/hierarchy.ts";
import { layout3d } from "../src/core/structure/graph3d.ts";

const nodes: GraphNode[] = [
  { id: "/", path: "/", label: "/", depth: 0, observed: true, confidence: "observed", source: "html-link", kind: "view" },
  { id: "/a", path: "/a", label: "a", depth: 1, observed: true, confidence: "observed", source: "html-link", kind: "view" },
  { id: "/a/b", path: "/a/b", label: "b", depth: 2, observed: false, confidence: "inferred", source: "js-route", kind: "view" },
];

test("layout3d places each depth on its own layer", () => {
  const positions = layout3d(nodes, { width: 600, depthGap: 100, padding: 20 });

  assert.equal(positions.length, nodes.length);
  assert.deepEqual(positions.map((position) => position.y), [0, 100, 200]);
  assert.deepEqual(positions.map((position) => position.id), ["/", "/a", "/a/b"]);
});

test("layout3d scales deeper nodes down but never below one half", () => {
  const positions = layout3d(nodes);
  for (const position of positions) {
    assert.ok(position.scale >= 0.5 && position.scale <= 1);
  }
  assert.ok((positions[2].scale ?? 1) < (positions[0].scale ?? 1));
});
