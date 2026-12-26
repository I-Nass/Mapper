import test from "node:test";
import assert from "node:assert/strict";

import { detectSourceLanguage, formatSource } from "../src/core/analysis/formatSource.ts";

test("detects and formats JSON while preserving invalid JSON as a clear error", () => {
  assert.equal(detectSourceLanguage("https://example.test/data.json", "{\"a\":1}"), "json");
  assert.equal(formatSource("{\"a\":1}", "auto"), '{\n  "a": 1\n}');
  assert.throws(() => formatSource("{bad", "json"), /not valid JSON/);
});

test("formats CSS and HTML as readable text", () => {
  assert.match(formatSource(".a{color:red;}", "css"), /\.a\s*\{/);
  assert.match(formatSource("<main><h1>Hello</h1></main>", "html"), /\n  <h1>/);
});
