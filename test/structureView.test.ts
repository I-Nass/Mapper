/**
 * Phase 4 graph options (Section 5.1-E).
 *
 * The tests cover the zoom and pan maths and the search filters behind the
 * graph and 3D views, so a viewer on a site with thousands of routes can find
 * and frame what it needs.
 */

import assert from "node:assert/strict";
import test from "node:test";

import type { GraphNode } from "../src/core/structure/hierarchy.ts";
import { EMPTY_SEARCH, isSearchActive, matchesNode, matchingIds } from "../src/core/structure/search.ts";
import type { ContentBounds } from "../src/core/structure/viewport.ts";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  centrePan,
  clampZoom,
  contentBounds,
  fitZoom,
  sliderToZoom,
  zoomAboutPoint,
  zoomToSlider,
} from "../src/core/structure/viewport.ts";

function node(path: string, overrides: Partial<GraphNode> = {}): GraphNode {
  const segments = path.split("/").filter((segment) => segment !== "");
  return {
    id: path,
    path,
    label: segments.length === 0 ? "/" : (segments[segments.length - 1] ?? ""),
    depth: segments.length,
    observed: true,
    confidence: "observed",
    source: "html-link",
    kind: "view",
    ...overrides,
  };
}

const sample: GraphNode[] = [
  node("/", { depth: 0, label: "/" }),
  node("/admin"),
  node("/admin/users", { source: "js-route", observed: false, confidence: "inferred" }),
  node("/logo.png", { kind: "asset", source: "js-route", observed: false, confidence: "inferred" }),
  node("/search?q=1", { kind: "query" }),
];

test("clampZoom keeps the zoom inside the allowed range", () => {
  assert.equal(clampZoom(0), MIN_ZOOM);
  assert.equal(clampZoom(999), MAX_ZOOM);
  assert.equal(clampZoom(Number.NaN), 1);
  assert.equal(clampZoom(1), 1);
});

test("contentBounds wraps every node box", () => {
  const bounds = contentBounds(
    [
      { x: 100, y: 50 },
      { x: 300, y: 150 },
    ],
    20,
    10,
  );
  assert.deepEqual(bounds, { minX: 90, minY: 45, maxX: 310, maxY: 155, width: 220, height: 110 });
});

test("fitZoom shrinks a wide map and never magnifies a small one", () => {
  const wide: ContentBounds = { minX: 0, minY: 0, maxX: 10000, maxY: 400, width: 10000, height: 400 };
  const zoom = fitZoom(wide, { width: 800, height: 600 });
  assert.ok(zoom < 0.1);
  assert.ok(zoom >= MIN_ZOOM);

  const small: ContentBounds = { minX: 0, minY: 0, maxX: 100, maxY: 100, width: 100, height: 100 };
  assert.equal(fitZoom(small, { width: 800, height: 600 }), 1);
});

test("centrePan puts the middle of the content in the middle of the view", () => {
  const bounds: ContentBounds = { minX: 0, minY: 0, maxX: 200, maxY: 100, width: 200, height: 100 };
  assert.deepEqual(centrePan(bounds, { width: 400, height: 300 }, 2), { x: 0, y: 50 });
});

test("zoomAboutPoint keeps the point under the cursor still", () => {
  const pan = { x: 10, y: 20 };
  const point = { x: 100, y: 100 };
  const next = zoomAboutPoint(pan, point, 2);
  const layoutX = point.x - pan.x;
  const layoutY = point.y - pan.y;
  assert.equal(next.x + layoutX * 2, point.x);
  assert.equal(next.y + layoutY * 2, point.y);
});

test("the zoom slider round-trips and reaches both ends", () => {
  assert.equal(sliderToZoom(0), MIN_ZOOM);
  assert.equal(sliderToZoom(100), MAX_ZOOM);
  assert.equal(zoomToSlider(MIN_ZOOM), 0);
  assert.equal(zoomToSlider(MAX_ZOOM), 100);
  assert.equal(zoomToSlider(sliderToZoom(50)), 50);
});

test("an empty search is inactive and matches nothing", () => {
  assert.equal(isSearchActive(EMPTY_SEARCH), false);
  assert.equal(matchingIds(sample, EMPTY_SEARCH).size, 0);
});

test("the text matches the path or the label, ignoring case", () => {
  const match = matchingIds(sample, { ...EMPTY_SEARCH, text: "ADMIN" });
  assert.deepEqual([...match].sort(), ["/admin", "/admin/users"]);
});

test("filters narrow the map by kind, source and confidence", () => {
  assert.deepEqual([...matchingIds(sample, { ...EMPTY_SEARCH, kinds: ["asset"] })], ["/logo.png"]);
  assert.deepEqual([...matchingIds(sample, { ...EMPTY_SEARCH, sources: ["js-route"] })], [
    "/admin/users",
    "/logo.png",
  ]);
  assert.deepEqual([...matchingIds(sample, { ...EMPTY_SEARCH, confidences: ["inferred"] })], [
    "/admin/users",
    "/logo.png",
  ]);
});

test("a search is active as soon as any filter is set", () => {
  assert.equal(isSearchActive({ ...EMPTY_SEARCH, kinds: ["view"] }), true);
  assert.equal(isSearchActive({ ...EMPTY_SEARCH, text: "   " }), false);
});

test("matchesNode combines the text with the filters", () => {
  const admin = node("/admin");
  assert.equal(matchesNode(admin, { text: "admin", kinds: ["view"], sources: [], confidences: [] }), true);
  assert.equal(matchesNode(admin, { text: "admin", kinds: ["asset"], sources: [], confidences: [] }), false);
  assert.equal(matchesNode(admin, { text: "/other", kinds: ["view"], sources: [], confidences: [] }), false);
});
