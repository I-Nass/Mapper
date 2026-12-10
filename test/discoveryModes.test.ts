/**
 * Discovery modes and duplicate detection (Section 5.1, Phase 4).
 *
 * These are the pure helpers behind the four crawl modes and URL de-duplication.
 * They carry no I/O, so they are checked directly here.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  CRAWL_MODES,
  DEFAULT_MODE,
  isRouteCandidate,
  presetOf,
  resolveCrawlMode,
  selectRouteCandidates,
} from "../src/core/discovery/modes.ts";
import { canonicalizeUrl } from "../src/core/discovery/url.ts";

test("canonicalizeUrl folds spelling differences into one key", () => {
  assert.equal(canonicalizeUrl("http://Example.com:80/a/?b=2&a=1#frag"), "http://example.com/a?a=1&b=2");
  assert.equal(canonicalizeUrl("https://example.com/app/"), "https://example.com/app");
  assert.equal(canonicalizeUrl("https://example.com"), "https://example.com/");
});

test("canonicalizeUrl keeps a non-default port and rejects other schemes", () => {
  assert.equal(canonicalizeUrl("https://example.com:8443/x"), "https://example.com:8443/x");
  assert.equal(canonicalizeUrl("https://example.com:443/x"), "https://example.com/x");
  assert.equal(canonicalizeUrl("ftp://example.com/x"), null);
  assert.equal(canonicalizeUrl("not a url"), null);
});

test("the four modes are ordered and the default is the first", () => {
  assert.deepEqual(
    CRAWL_MODES.map((mode) => mode.id),
    ["direct", "links", "js", "deep"],
  );
  assert.equal(DEFAULT_MODE, "direct");
  assert.equal(presetOf(DEFAULT_MODE).id, "direct");
});

test("resolveCrawlMode reads the preset depth and flags", () => {
  assert.deepEqual(resolveCrawlMode("direct"), { depth: 2, jsCrawl: false, renderCrawl: false });
  assert.deepEqual(resolveCrawlMode("links"), { depth: 5, jsCrawl: false, renderCrawl: false });
  assert.deepEqual(resolveCrawlMode("js"), { depth: 3, jsCrawl: true, renderCrawl: false });
  assert.deepEqual(resolveCrawlMode("deep"), { depth: 5, jsCrawl: true, renderCrawl: true });
});

test("resolveCrawlMode lets an explicit depth override the preset", () => {
  assert.deepEqual(resolveCrawlMode("js", 7), { depth: 7, jsCrawl: true, renderCrawl: false });
  assert.equal(resolveCrawlMode("deep", 0).depth, 0);
});

test("isRouteCandidate keeps page paths and drops assets and non-paths", () => {
  assert.equal(isRouteCandidate("/dashboard"), true);
  assert.equal(isRouteCandidate("/dashboard/users"), true);
  assert.equal(isRouteCandidate("/api/users?id=1"), true);

  assert.equal(isRouteCandidate("/app.js"), false);
  assert.equal(isRouteCandidate("/style.css?v=2"), false);
  assert.equal(isRouteCandidate("/logo.png"), false);
  assert.equal(isRouteCandidate("//evil.example.com/x"), false);
  assert.equal(isRouteCandidate("/a b"), false);
  assert.equal(isRouteCandidate("/*"), false);
  assert.equal(isRouteCandidate("dashboard"), false);
  assert.equal(isRouteCandidate("/"), false);
});

test("selectRouteCandidates keeps eligible values once, in order", () => {
  const values = ["/settings", "/app.js", "/users/profile", "/settings", "//cdn/x", "/about"];
  assert.deepEqual(selectRouteCandidates(values), ["/settings", "/users/profile", "/about"]);
});
