import test from "node:test";
import assert from "node:assert/strict";

import { buildRouteTree, classifyPath, flattenTree, toGraph } from "../src/core/structure/hierarchy.ts";
import { layoutLayers } from "../src/core/structure/graph.ts";
import { identifyComponents } from "../src/core/structure/components.ts";
import type { DiscoveredRoute } from "../src/core/discovery/crawler.ts";

const route = (
  path: string,
  overrides: Partial<DiscoveredRoute> = {},
): DiscoveredRoute => ({
  path,
  depth: 1,
  parentPath: "/",
  observed: true,
  source: "html-link",
  confidence: "observed",
  ...overrides,
});

test("the route tree groups /user/profile under /user under /", () => {
  const tree = buildRouteTree([route("/"), route("/user"), route("/user/profile")]);

  assert.equal(tree.path, "/");
  assert.equal(tree.children.length, 1);
  const user = tree.children[0];
  assert.equal(user.path, "/user");
  assert.equal(user.depth, 1);
  const profile = user.children[0];
  assert.equal(profile.path, "/user/profile");
  assert.equal(profile.depth, 2);
});

test("an inferred node keeps observed false and its confidence word", () => {
  const tree = buildRouteTree([
    route("/", { observed: true }),
    route("/settings", { observed: false, source: "js-route", confidence: "inferred" }),
  ]);
  const settings = tree.children.find((node) => node.segment === "settings");

  assert.ok(settings !== undefined);
  assert.equal(settings.observed, false);
  assert.equal(settings.confidence, "inferred");
});

test("observed evidence wins when two routes share a path", () => {
  const tree = buildRouteTree([
    route("/admin", { observed: false, source: "js-route", confidence: "inferred" }),
    route("/admin", { observed: true, confidence: "observed" }),
  ]);
  const admin = tree.children.find((node) => node.segment === "admin");

  assert.ok(admin !== undefined);
  assert.equal(admin.observed, true);
  assert.equal(admin.confidence, "observed");
});

test("toGraph uses the same nodes and parent edges", () => {
  const tree = buildRouteTree([route("/"), route("/user"), route("/user/profile")]);
  const graph = toGraph(tree);
  const paths = graph.nodes.map((node) => node.path);

  assert.deepEqual(paths, ["/", "/user", "/user/profile"]);
  assert.deepEqual(graph.edges, [
    { from: "/", to: "/user" },
    { from: "/user", to: "/user/profile" },
  ]);
});

test("layoutLayers gives one row for each depth", () => {
  const graph = toGraph(buildRouteTree(["/", "/user", "/user/profile", "/about"].map((path) => route(path))));
  const positions = layoutLayers(graph.nodes, graph.edges, { width: 600, layerHeight: 100, padding: 20 });

  assert.equal(positions.length, graph.nodes.length);
  for (const position of positions) {
    assert.equal(position.y, 20 + position.depth * 100);
  }
  assert.notEqual(
    positions.find((position) => position.id === "/user")?.y,
    positions.find((position) => position.id === "/user/profile")?.y,
  );
});

test("a crowded layer widens the layout so nodes never overlap", () => {
  const many = Array.from({ length: 60 }, (_, index) => `/page-${index}`);
  const graph = toGraph(buildRouteTree(many.map((path) => route(path))));
  const positions = layoutLayers(graph.nodes, graph.edges, {
    width: 720,
    layerHeight: 100,
    padding: 50,
    nodeWidth: 92,
    nodeGap: 20,
  });
  const layer = positions
    .filter((position) => position.depth === 1)
    .map((position) => position.x)
    .sort((left, right) => left - right);

  assert.equal(layer.length, 60);
  for (let index = 1; index < layer.length; index += 1) {
    assert.ok(layer[index] - layer[index - 1] >= 92);
  }
});

test("flattenTree returns every node once in depth-first order", () => {
  const tree = buildRouteTree([route("/"), route("/b"), route("/a"), route("/a/child")]);
  assert.deepEqual(
    flattenTree(tree).map((node) => node.path),
    ["/", "/a", "/a/child", "/b"],
  );
});

test("classifyPath separates views, query variants, assets and fragments", () => {
  assert.equal(classifyPath("/"), "view");
  assert.equal(classifyPath("/login"), "view");
  assert.equal(classifyPath("/cases?status=open"), "query");
  assert.equal(classifyPath("/_vercel/insights/script.js"), "asset");
  assert.equal(classifyPath("/Brand-removebg.png"), "asset");
  assert.equal(classifyPath("/10"), "other");
  assert.equal(classifyPath("/_next"), "other");
});

test("a JS-derived node keeps its source while a bare prefix has none", () => {
  const tree = buildRouteTree(["/team/settings"].map((path) => route(path, { observed: false, source: "js-route", confidence: "inferred" })));
  const team = tree.children.find((node) => node.segment === "team");
  const settings = team?.children.find((node) => node.segment === "settings");

  assert.ok(team !== undefined);
  assert.equal(team.matched, false);
  assert.ok(settings !== undefined);
  assert.equal(settings.matched, true);
  assert.equal(settings.source, "js-route");
});

test("identifyComponents reads HTML classes, CSS classes and JS identifiers", () => {
  const components = identifyComponents({
    html: '<div class="card wide"></div>',
    css: ".panel { color: red; }",
    js: "function UserCard() {}",
    sourceResourceUrl: "https://example.com/app.js",
  });

  assert.ok(components.some((entry) => entry.name === "card" && entry.origin === "css-class"));
  assert.ok(components.some((entry) => entry.name === "panel" && entry.origin === "css-class"));
  assert.ok(components.some((entry) => entry.name === "UserCard" && entry.origin === "js-identifier"));
});
