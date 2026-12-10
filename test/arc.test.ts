import test from "node:test";
import assert from "node:assert/strict";

import { scoreArc } from "../src/core/visual/arc.ts";

test("ARC numbers rise with more evidence", () => {
  const low = scoreArc({ routeKnown: true, jsRouteOnly: true });
  const high = scoreArc({
    routeKnown: true,
    observed: true,
    hasHtml: true,
    textLines: 3,
    hasCss: true,
    assets: 4,
  });

  assert.ok(high.structural >= low.structural);
  assert.ok(high.visual >= low.visual);
  assert.ok(high.resource >= low.resource);
  assert.ok(high.route >= low.route);
});

test("full evidence is observed and weak evidence is inferred", () => {
  const full = scoreArc({
    routeKnown: true,
    observed: true,
    hasHtml: true,
    hasCss: true,
    assets: 4,
  });
  const weak = scoreArc({ routeKnown: true, jsRouteOnly: true, textLines: 1 });

  assert.equal(full.overall, "observed");
  assert.equal(weak.overall, "inferred");
});

test("no evidence is unavailable", () => {
  const score = scoreArc({});
  assert.equal(score.overall, "unavailable");
  assert.equal(score.structural, 0.2);
});
