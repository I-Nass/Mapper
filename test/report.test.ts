/**
 * Phase 5 reporting tests (Section 25.7).
 *
 * The tests cover the scope section, the banner, the JSON object, the CSV
 * column, the PDF file and the comparison of two sessions.
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  CSV_HEADER,
  SCOPE_BANNER_TEXT,
  buildJsonReport,
  compareScope,
  escapeCsvCell,
  pdfPageCount,
  renderCsvReport,
  renderHtmlReport,
  renderJsonReport,
  renderMarkdownReport,
  renderPdfReport,
  type ReportInput,
} from "../src/core/report/index.ts";

const GENERATED = new Date("2026-12-09T15:00:00.000Z");

function localReport(): ReportInput {
  return {
    target: {
      url: "http://192.168.1.10:8080/",
      domain: "192.168.1.10",
      authorizationReference: "Owner approval, ticket 12",
    },
    session: {
      sessionId: "session-1",
      type: "unauthenticated",
      status: "complete",
      startedAt: "2026-12-09T14:00:00.000Z",
    },
    scope: {
      enabled: true,
      reason: "Home lab server, owner authorized.",
      enabledAt: "2026-12-09T13:59:00.000Z",
      policyVersion: "1.0",
    },
    decisions: [
      {
        url: "http://192.168.1.10:8080/",
        host: "192.168.1.10",
        decision: "allowed",
        reason: "allowed-local-scope",
        addressClass: "private",
        addresses: ["192.168.1.10"],
      },
      {
        url: "http://169.254.169.254/latest/meta-data",
        host: "169.254.169.254",
        decision: "blocked",
        reason: "blocked-cloud-metadata",
        addressClass: "cloud-metadata",
      },
    ],
  };
}

function publicReport(): ReportInput {
  return {
    target: { url: "https://example.com/", domain: "example.com" },
    session: { sessionId: "session-2", status: "complete", startedAt: "2026-12-09T14:30:00.000Z" },
    scope: { enabled: false, policyVersion: "1.0" },
    decisions: [
      {
        url: "https://example.com/",
        host: "example.com",
        decision: "allowed",
        reason: "allowed-pending-dns",
        addressClass: "public",
        addresses: ["93.184.216.34"],
      },
    ],
  };
}

test("a local report shows the switch, the reason, the time and the blocked code", () => {
  const html = renderHtmlReport(localReport(), GENERATED);

  assert.ok(html.includes("Local scope was enabled for this assessment."));
  assert.ok(html.includes(SCOPE_BANNER_TEXT.replace("Local scope was enabled for this assessment. ", "")));
  assert.ok(html.includes("Home lab server, owner authorized."));
  assert.ok(html.includes("2026-12-09T13:59:00.000Z"));
  assert.ok(html.includes("private"));
  assert.ok(html.includes("blocked-cloud-metadata"));
  assert.ok(html.includes("Policy version"));
});

test("the reward banner comes before the first finding", () => {
  const html = renderHtmlReport(localReport(), GENERATED);
  const banner = html.indexOf("Local scope was enabled for this assessment.");
  const findings = html.indexOf("<h2>Findings</h2>");
  assert.ok(banner > 0);
  assert.ok(findings > banner);
});

test("a public report has no banner", () => {
  const html = renderHtmlReport(publicReport(), GENERATED);
  assert.equal(html.includes("Local scope was enabled for this assessment."), false);
  assert.equal(html.includes("class=\"banner\""), false);
  assert.ok(html.includes("<td>No</td>"));
});

test("the report escapes text from the operator and the target", () => {
  const input = localReport();
  input.scope.reason = "<script>alert(1)</script> & more";

  const html = renderHtmlReport(input, GENERATED);
  assert.equal(html.includes("<script>alert(1)</script>"), false);
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt; &amp; more"));
});

test("the JSON export holds a scope object with the same values", () => {
  const report = buildJsonReport(localReport(), GENERATED);

  assert.equal(report.format, "mapper-report");
  assert.equal(report.version, 1);
  assert.equal(report.generatedAt, GENERATED.toISOString());
  assert.equal(report.scope.enabled, true);
  assert.equal(report.scope.reason, "Home lab server, owner authorized.");
  assert.equal(report.scope.enabledAt, "2026-12-09T13:59:00.000Z");
  assert.equal(report.scope.policyVersion, "1.0");
  assert.deepEqual(report.scope.contactedAddressClasses, ["private"]);
  assert.equal(report.scope.blocked.length, 1);
  assert.equal(report.scope.blocked[0].reason, "blocked-cloud-metadata");
  assert.equal(report.scope.banner, SCOPE_BANNER_TEXT);

  const parsed = JSON.parse(renderJsonReport(localReport(), GENERATED)) as {
    scope: { enabled: boolean };
  };
  assert.equal(parsed.scope.enabled, true);

  const publicScope = buildJsonReport(publicReport(), GENERATED).scope;
  assert.equal(publicScope.banner, null);
  assert.equal(publicScope.reason, null);
});

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }

  cells.push(current);
  return cells;
}

test("the CSV export has a local_scope column", () => {
  const local = renderCsvReport(localReport());
  const lines = local.trimEnd().split("\r\n");

  assert.equal(lines.length, 2);
  const header = parseCsvLine(lines[0]);
  assert.deepEqual(header, [...CSV_HEADER]);
  assert.ok(header.includes("local_scope"));

  const values = parseCsvLine(lines[1]);
  const localScopeIndex = header.indexOf("local_scope");
  assert.equal(values[localScopeIndex], "yes");
  assert.equal(values[header.indexOf("local_scope_reason")], "Home lab server, owner authorized.");
  assert.equal(values[header.indexOf("authorization_reference")], "Owner approval, ticket 12");

  const publicCsv = renderCsvReport(publicReport());
  const publicValues = parseCsvLine(publicCsv.trimEnd().split("\r\n")[1]);
  assert.equal(publicValues[localScopeIndex], "no");
  assert.equal(publicValues[header.indexOf("local_scope_reason")], "");
});

test("CSV cells with a comma, a quote or a formula character stay safe", () => {
  assert.equal(escapeCsvCell("a,b"), '"a,b"');
  assert.equal(escapeCsvCell('say "hello"'), '"say ""hello"""');
  assert.equal(escapeCsvCell("=1+1"), "'=1+1");
  assert.equal(escapeCsvCell(null), "");
});

test("capture coverage is carried into structured and human-readable reports", () => {
  const input = { ...publicReport(), coverage: { attempted: 9, fetched: 6, failed: 1, skipped: 0, capped: 2, cancelled: false, reasons: ["Page limit reached; 2 queued URLs were not fetched"] } };
  assert.equal(buildJsonReport(input, GENERATED).coverage?.fetched, 6);
  assert.match(renderHtmlReport(input, GENERATED), /Capture coverage/);
  assert.match(renderMarkdownReport(input), /6 fetched \/ 9 attempted/);
  const values = parseCsvLine(renderCsvReport(input).trimEnd().split("\r\n")[1]);
  assert.equal(values[CSV_HEADER.indexOf("capture_capped")], "2");
});

test("reports include all resources and the passive inventory evidence without cookie values", () => {
  const input = publicReport();
  input.artifacts = {
    routes: [],
    resources: [
      { url: "https://example.com/a.js", kind: "js", bytes: 10 },
      { url: "https://example.com/b.css", kind: "css", bytes: 20 },
    ],
    endpoints: [{ method: "POST", url: "/submit", kind: "form", sourceUrl: "https://example.com/" }],
    serviceWorkers: [{ scriptUrl: "/sw.js", targetUrl: "https://example.com/sw.js", scope: "/", sourceUrl: "https://example.com/app.js", confidence: "inferred" }],
    cookieAttributes: [{ route: "/", name: "sid", domain: null, path: "/", sameSite: "Lax", secure: true, httpOnly: true, partitioned: false, valueStored: false }],
    clientHintObservation: { userAgent: "Mapper/0.1", accept: "text/html", clientHintsSent: [], note: "Node request" },
    trackers: [], technologies: [], findings: [], reconstructions: [],
  };
  const json = renderJsonReport(input, GENERATED);
  const html = renderHtmlReport(input, GENERATED);
  const markdown = renderMarkdownReport(input);
  const pdf = new TextDecoder("latin1").decode(renderPdfReport(input, GENERATED));
  for (const output of [json, html, markdown, pdf]) {
    assert.ok(output.includes("a.js"));
    assert.ok(output.includes("b.css"));
    assert.ok(output.includes("sw.js"));
    assert.ok(output.includes("sid"));
    assert.ok(output.includes("Cookie values are excluded") || output.includes("Value excluded") || output.includes("valueStored"));
  }
});

test("the PDF export starts with a PDF header and holds the banner", () => {
  const bytes = renderPdfReport(localReport(), GENERATED);
  const text = new TextDecoder("latin1").decode(bytes);

  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.trimEnd().endsWith("%%EOF"));
  assert.ok(text.includes("(Local scope was enabled for this assessment.) Tj"));
  assert.ok(text.includes("Home lab server, owner authorized."));
  assert.ok(text.includes("Policy version 1.0."));
  assert.equal(pdfPageCount(bytes), 1);
});

test("a public PDF has no banner text", () => {
  const text = new TextDecoder("latin1").decode(renderPdfReport(publicReport(), GENERATED));
  assert.equal(text.includes("Local scope was enabled"), false);
  assert.ok(text.includes("Assessment scope"));
});

test("a long report makes more than one PDF page", () => {
  const input = localReport();
  input.decisions = Array.from({ length: 200 }, (_, index) => ({
    url: `http://192.168.1.10:8080/page-${index}`,
    host: "192.168.1.10",
    decision: "allowed" as const,
    reason: "allowed-local-scope",
    addressClass: "private",
    addresses: ["192.168.1.10"],
  }));

  const bytes = renderPdfReport(input, GENERATED);
  assert.ok(pdfPageCount(bytes) > 1);
});

test("the comparison shows a change of the switch state", () => {
  const switchedOff = localReport();
  switchedOff.scope = { enabled: false, policyVersion: "1.0" };
  const comparison = compareScope(switchedOff, localReport());

  assert.equal(comparison.comparable, true);
  assert.equal(comparison.switchChanged, true);
  assert.equal(comparison.scopeChanged, true);
  assert.equal(comparison.message, "Local scope changed from off to on.");

  const switchRow = comparison.rows.find((row) => row.field === "localScope");
  assert.deepEqual(
    { before: switchRow?.before, after: switchRow?.after, changed: switchRow?.changed },
    { before: "Off", after: "On", changed: true },
  );

  const reasonRow = comparison.rows.find((row) => row.field === "reason");
  assert.equal(reasonRow?.after, "Home lab server, owner authorized.");
});

test("the comparison reports no change for the same scope", () => {
  const comparison = compareScope(localReport(), localReport());
  assert.equal(comparison.switchChanged, false);
  assert.equal(comparison.scopeChanged, false);
  assert.equal(comparison.message, "The scope values are the same in both sessions.");
});

test("the comparison refuses two different targets", () => {
  const comparison = compareScope(localReport(), publicReport());
  assert.equal(comparison.comparable, false);
  assert.match(comparison.message, /different targets/);
  assert.equal(compareScope(localReport(), localReport()).comparable, true);
});
