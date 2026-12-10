import test from "node:test";
import assert from "node:assert/strict";

import { detectTechnologies } from "../src/core/technology/detect.ts";

test("React fixture yields React with evidence", () => {
  const matches = detectTechnologies({ html: '<div id="root" data-reactroot=""></div>' });
  const react = matches.find((match) => match.name === "React");

  assert.ok(react !== undefined);
  assert.equal(react.category, "framework");
  assert.ok(react.evidence.includes("data-reactroot"));
});

test("Next.js fixture yields Next.js with evidence", () => {
  const matches = detectTechnologies({
    html: '<script id="__NEXT_DATA__" type="application/json">{}</script>',
    resources: [{ url: "https://example.com/_next/static/chunks/main.js" }],
  });
  const next = matches.find((match) => match.name === "Next.js");

  assert.ok(next !== undefined);
  assert.ok(next.evidence.includes("__NEXT_DATA__"));
  assert.ok(next.evidence.includes("/_next/static/"));
});

test("Vue fixture yields Vue with evidence", () => {
  const matches = detectTechnologies({ html: '<div data-v-1a2b3c4d class="app"></div>' });
  const vue = matches.find((match) => match.name === "Vue");

  assert.ok(vue !== undefined);
  assert.ok(vue.evidence.some((entry) => entry.includes("data-v-")));
});

test("Angular fixture yields Angular with evidence", () => {
  const matches = detectTechnologies({ html: '<app-root ng-version="17.0.0"></app-root>' });
  const angular = matches.find((match) => match.name === "Angular");

  assert.ok(angular !== undefined);
  assert.ok(angular.evidence.includes("ng-version"));
});

test("a meta generator names the framework", () => {
  const matches = detectTechnologies({
    html: '<meta name="generator" content="Next.js 14">',
  });
  const next = matches.find((match) => match.name === "Next.js");

  assert.ok(next !== undefined);
  assert.ok(next.evidence.some((entry) => entry.includes("generator")));
});

test("a CDN resource is reported as a CDN hint", () => {
  const matches = detectTechnologies({
    resources: [{ url: "https://cdn.jsdelivr.net/npm/vue@3/dist/vue.global.js" }],
  });

  assert.ok(matches.some((match) => match.name === "jsDelivr" && match.category === "cdn"));
  assert.ok(matches.some((match) => match.name === "Vue"));
});

test("unknown input yields no matches", () => {
  assert.deepEqual(detectTechnologies({ html: "<p>Nothing here</p>" }), []);
  assert.deepEqual(detectTechnologies({}), []);
});
