/**
 * Unified CI/CD headless CLI runner.
 *
 * Usage:
 *   node --experimental-strip-types src/core/cli/mapperCli.ts --url https://example.com --mode js --sarif --fail-on high
 */

import { crawl } from "../discovery/crawler.ts";
import type { DiscoveryMode } from "../discovery/modes.ts";
import { renderMarkdownReport } from "../report/markdown.ts";
import { renderSarifReport } from "../report/sarif.ts";
import type { ReportInput } from "../report/types.ts";

function parseArgs(argv: string[]): {
  url: string | null;
  mode: DiscoveryMode;
  maxPages: number;
  format: "json" | "sarif" | "md";
  localScope: boolean;
  reason: string | null;
  failOn: "high" | "medium" | "low" | "info" | null;
} {
  let url: string | null = null;
  let mode: DiscoveryMode = "direct";
  let maxPages = 40;
  let format: "json" | "sarif" | "md" = "json";
  let localScope = false;
  let reason: string | null = null;
  let failOn: "high" | "medium" | "low" | "info" | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--url" && argv[i + 1]) url = argv[++i];
    else if (arg === "--mode" && argv[i + 1]) mode = argv[++i] as DiscoveryMode;
    else if (arg === "--max-pages" && argv[i + 1]) maxPages = Number.parseInt(argv[++i], 10) || 40;
    else if (arg === "--sarif") format = "sarif";
    else if (arg === "--md") format = "md";
    else if (arg === "--json") format = "json";
    else if (arg === "--local-scope") localScope = true;
    else if (arg === "--reason" && argv[i + 1]) reason = argv[++i];
    else if (arg === "--fail-on" && argv[i + 1]) failOn = argv[++i] as "high" | "medium" | "low" | "info";
  }

  return { url, mode, maxPages, format, localScope, reason, failOn };
}

const SEV_RANK = { info: 1, low: 2, medium: 3, high: 4 } as const;

const opts = parseArgs(process.argv.slice(2));
if (!opts.url) {
  process.stderr.write("Usage: mapperCli.ts --url <url> [--mode direct|links|js|deep] [--max-pages N] [--sarif|--md|--json] [--local-scope --reason <text>] [--fail-on high|medium|low|info]\n");
  process.exit(2);
}

const result = await crawl(opts.url, {
  mode: opts.mode,
  maxPages: opts.maxPages,
  localScope: opts.localScope,
  localScopeReason: opts.reason,
});

const reportInput: ReportInput = {
  target: { url: opts.url },
  session: { startedAt: new Date().toISOString() },
  scope: { enabled: opts.localScope, reason: opts.reason, policyVersion: "2026-01" },
  artifacts: {
    routes: result.routes.map((r) => ({ path: r.path, observed: r.observed, confidence: r.confidence, source: r.source })),
    resources: result.resources.map((r) => ({ url: r.url, kind: r.kind, bytes: r.bytes, sha256: r.sha256 })),
    technologies: [],
    reconstructions: [],
    findings: result.findings.map((f) => ({
      category: f.category,
      severity: f.severity,
      title: f.title,
      evidence: f.evidence,
      redacted: f.redacted,
      sourceUrl: f.sourceUrl,
      line: f.line,
      column: f.column,
    })),
  },
};

if (opts.format === "sarif") {
  process.stdout.write(renderSarifReport(reportInput));
} else if (opts.format === "md") {
  process.stdout.write(renderMarkdownReport(reportInput));
} else {
  process.stdout.write(JSON.stringify(result, null, 2));
}

if (opts.failOn !== null) {
  const threshold = SEV_RANK[opts.failOn];
  const tripped = result.findings.some((f) => SEV_RANK[f.severity] >= threshold);
  if (tripped) {
    process.exit(1);
  }
}
process.exit(0);
