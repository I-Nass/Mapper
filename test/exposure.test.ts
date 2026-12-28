import test from "node:test";
import assert from "node:assert/strict";

import { analyseExposure } from "../src/core/exposure/detect.ts";
import { redact } from "../src/core/exposure/redact.ts";

test("a sourceMappingURL comment yields a source-map finding", () => {
  const findings = analyseExposure({
    resources: [{ url: "https://example.com/app.js", kind: "js" }],
    bodies: new Map([["https://example.com/app.js", "//# sourceMappingURL=app.js.map"]]),
  });

  assert.ok(findings.some((finding) => finding.category === "source-map-exposure"));
});

test("a secret-like token is redacted and keeps a stable fingerprint", () => {
  const secret = 'AKIA' + "ABCDEFGHIJKLMNOP";
  const findings = analyseExposure({
    resources: [{ url: "https://example.com/app.js", kind: "js" }],
    bodies: new Map([["https://example.com/app.js", `const key = "${secret}";`]]),
  });
  const finding = findings.find((entry) => entry.category === "secret-like");

  assert.ok(finding !== undefined);
  assert.equal(finding.redacted, true);
  assert.ok(!finding.evidence.includes(secret));
  assert.match(finding.evidence, /^\[redacted:[a-f0-9]{8}\]$/);
  assert.equal(finding.reveal, secret);
  assert.equal(redact(secret), redact(secret));
});

test("an HTML comment with internal wording is reported", () => {
  const findings = analyseExposure({
    resources: [{ url: "https://example.com/", kind: "html" }],
    bodies: new Map([["https://example.com/", "<!-- TODO: remove internal staging endpoint -->"]]),
  });

  assert.ok(findings.some((finding) => finding.category === "source-comment" && typeof finding.confidenceScore === "number" && finding.confidenceScore <= 30));
});

test("JavaScript source comments with internal clues are low confidence findings", () => {
  const findings = analyseExposure({ resources: [{ url: "https://example.test/app.js", kind: "js" }], bodies: new Map([["https://example.test/app.js", "// TODO: remove before deploy; admin bypass is temporary\nconst ready = true;"]]) });
  assert.ok(findings.some((finding) => finding.category === "source-comment" && finding.confidenceScore === 25));
});

test("clean input yields no findings", () => {
  const findings = analyseExposure({
    resources: [{ url: "https://example.com/app.js", kind: "js" }],
    bodies: new Map([["https://example.com/app.js", "const x = 1;"]]),
  });

  assert.deepEqual(findings, []);
});
