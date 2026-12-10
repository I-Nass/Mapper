import test from "node:test";
import assert from "node:assert/strict";

import { parseCss } from "../src/core/discovery/parseCss.ts";

test("parseCss reads selectors, classes, ids, variables, fonts and media queries", () => {
  const css = `
    :root { --brand: #477DAF; --space: 8px; }
    body { font-family: "Inter", Arial, sans-serif; background: url("/bg.png"); }
    .card, .panel { color: var(--brand); }
    #main { padding: var(--space); }
    @media (min-width: 600px) { .card { display: grid; } }
  `;

  const result = parseCss(css);

  assert.ok(result.selectors.includes(".card"));
  assert.ok(result.selectors.includes("#main"));
  assert.deepEqual(result.classes.sort(), ["card", "panel"]);
  assert.deepEqual(result.ids, ["main"]);
  assert.equal(result.variables["--brand"], "#477DAF");
  assert.equal(result.variables["--space"], "8px");
  assert.ok(result.fontFamilies.includes("Inter"));
  assert.ok(result.fontFamilies.includes("Arial"));
  assert.ok(result.mediaQueries.includes("(min-width: 600px)"));
  assert.ok(result.urls.includes("/bg.png"));
});
