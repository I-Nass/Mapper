/**
 * Unified read-only Global Evidence Search across all active session data:
 * fetched source bodies, unpacked source maps, findings, CWE indicators,
 * endpoints, routes, and saved Domain Recon / SSH Inventory summaries.
 */

import type { CrawlResult } from "../discovery/crawler.ts";

export type GlobalHitKind = "source" | "finding" | "indicator" | "endpoint" | "route" | "domain-ssh";

export interface GlobalSearchHit {
  id: string;
  kind: GlobalHitKind;
  title: string;
  location: string;
  snippet: string;
  line?: number | null;
  routePath?: string;
}

export interface GlobalSearchInput {
  query: string;
  crawl: CrawlResult | null;
  domainSummary?: { domain: string; subdomains: string[]; recordCount: number } | null;
  sshSummary?: { host: string; port: number; username: string; stdout: string } | null;
  maxResults?: number;
}

export function searchGlobalEvidence(input: GlobalSearchInput): GlobalSearchHit[] {
  const q = input.query.trim().toLowerCase();
  if (q.length < 2) return [];
  const limit = input.maxResults ?? 80;
  const hits: GlobalSearchHit[] = [];
  const crawl = input.crawl;

  if (crawl) {
    // 1. Findings
    for (let i = 0; i < crawl.findings.length && hits.length < limit; i += 1) {
      const f = crawl.findings[i];
      const hay = `${f.title} ${f.category} ${f.detail ?? ""} ${f.evidence ?? ""} ${f.note ?? ""} ${f.sourceUrl ?? ""}`.toLowerCase();
      if (hay.includes(q)) {
        hits.push({
          id: `finding:${i}:${f.title}`,
          kind: "finding",
          title: `[${f.severity.toUpperCase()}] ${f.title}`,
          location: f.sourceUrl ? `${f.sourceUrl}${f.line ? `:${f.line}` : ""}` : f.category,
          snippet: (f.evidence ?? f.detail ?? f.title).slice(0, 180),
          line: f.line ?? null,
        });
      }
    }

    // 2. Vulnerability Indicators
    for (const ind of crawl.indicators ?? []) {
      if (hits.length >= limit) break;
      const hay = `${ind.cwe} ${ind.title} ${ind.detail} ${ind.evidence} ${ind.sourceUrl ?? ""}`.toLowerCase();
      if (hay.includes(q)) {
        hits.push({
          id: `ind:${ind.id}`,
          kind: "indicator",
          title: `[${ind.cwe}] ${ind.title}`,
          location: ind.sourceUrl ? `${ind.sourceUrl}${ind.line ? `:${ind.line}` : ""}` : ind.severity,
          snippet: ind.evidence.slice(0, 180),
          line: ind.line ?? null,
        });
      }
    }

    // 3. Endpoints
    for (const ep of crawl.endpoints ?? []) {
      if (hits.length >= limit) break;
      const hay = `${ep.method} ${ep.url} ${ep.kind} ${ep.sourceUrl}`.toLowerCase();
      if (hay.includes(q)) {
        hits.push({
          id: `ep:${ep.method}:${ep.url}`,
          kind: "endpoint",
          title: `${ep.method} ${ep.url}`,
          location: ep.sourceUrl,
          snippet: `${ep.kind} endpoint discovered in ${ep.sourceUrl}`,
        });
      }
    }

    // 4. Routes
    for (const r of crawl.routes) {
      if (hits.length >= limit) break;
      if (r.path.toLowerCase().includes(q)) {
        hits.push({
          id: `route:${r.path}`,
          kind: "route",
          title: r.path,
          location: `${r.confidence} · ${r.source}`,
          snippet: `Route ${r.path} (depth ${r.depth})`,
          routePath: r.path,
        });
      }
    }

    // 5. Fetched bodies & unpacked source maps
    for (const [url, body] of Object.entries(crawl.bodies ?? {})) {
      if (hits.length >= limit) break;
      if (!body) continue;
      const idx = body.toLowerCase().indexOf(q);
      if (idx === -1) continue;
      const prefix = body.slice(0, idx);
      const line = prefix.split("\n").length;
      const start = Math.max(0, idx - 60);
      const end = Math.min(body.length, idx + q.length + 100);
      hits.push({
        id: `src:${url}:${line}`,
        kind: "source",
        title: url.split(/[#/]/).pop() || url,
        location: `${url}:${line}`,
        snippet: body.slice(start, end).replace(/\s+/g, " ").trim(),
        line,
      });
    }
  }

  // 6. Domain Recon & SSH Inventory summaries
  if (input.domainSummary && hits.length < limit) {
    for (const sub of input.domainSummary.subdomains) {
      if (hits.length >= limit) break;
      if (sub.toLowerCase().includes(q)) {
        hits.push({
          id: `dom:${sub}`,
          kind: "domain-ssh",
          title: `Subdomain ${sub}`,
          location: `Domain Recon (${input.domainSummary.domain})`,
          snippet: sub,
        });
      }
    }
  }

  if (input.sshSummary && hits.length < limit) {
    const lines = input.sshSummary.stdout.split(/\r?\n/);
    for (let i = 0; i < lines.length && hits.length < limit; i += 1) {
      if (lines[i].toLowerCase().includes(q)) {
        hits.push({
          id: `ssh:${i}`,
          kind: "domain-ssh",
          title: `SSH ${input.sshSummary.username}@${input.sshSummary.host}:${input.sshSummary.port}`,
          location: `line ${i + 1}`,
          snippet: lines[i].trim().slice(0, 180),
          line: i + 1,
        });
      }
    }
  }

  return hits;
}
