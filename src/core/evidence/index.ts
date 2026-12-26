import type { CrawlResult } from "../discovery/crawler.ts";

export type EvidenceKind = "route" | "resource" | "endpoint" | "finding" | "technology" | "tracker" | "source" | "component";
export type EvidenceConfidence = "observed" | "inferred" | "reconstructed" | "partial" | "unavailable";

export interface EvidenceRecord {
  id: string;
  kind: EvidenceKind;
  title: string;
  location: string | null;
  source: string | null;
  confidence: EvidenceConfidence;
  detail: string | null;
  links: string[];
}

/** Build a stable, shared index from one crawl without inventing relationships. */
export function buildEvidenceIndex(crawl: CrawlResult, technologies: readonly { name: string; category: string; confidence: EvidenceConfidence; evidence: readonly string[] }[] = []): EvidenceRecord[] {
  const records: EvidenceRecord[] = [];
  const add = (record: EvidenceRecord) => records.push(record);
  for (const route of crawl.routes) {
    const id = `route:${route.path}`;
    add({ id, kind: "route", title: route.path, location: route.path, source: route.source,
      confidence: route.confidence, detail: route.observed ? "Fetched route" : "Discovered route candidate", links: [] });
  }
  for (const resource of crawl.resources) {
    const id = `resource:${resource.url}`;
    const routeLinks = crawl.relationships.filter((r) => r.toRef === resource.url || r.fromRef === resource.url).map((r) => `route:${r.fromRef}`);
    add({ id, kind: "resource", title: resource.url, location: resource.url, source: resource.kind,
      confidence: "observed", detail: `${resource.kind}${resource.bytes === null ? "" : ` · ${resource.bytes} bytes`}`, links: [...new Set(routeLinks)] });
  }
  for (const endpoint of crawl.endpoints ?? []) {
    const id = `endpoint:${endpoint.kind}:${endpoint.method}:${endpoint.url}`;
    add({ id, kind: "endpoint", title: `${endpoint.method} ${endpoint.url}`, location: endpoint.url,
      source: endpoint.sourceUrl, confidence: "inferred", detail: endpoint.evidence, links: [`resource:${endpoint.sourceUrl}`] });
  }
  for (const finding of crawl.findings) {
    const id = `finding:${finding.category}:${finding.title}:${finding.sourceUrl ?? ""}`;
    add({ id, kind: "finding", title: finding.title, location: finding.sourceUrl ?? null,
      source: finding.sourceUrl ?? null, confidence: finding.confidenceScore === undefined ? "inferred" : "partial",
      detail: finding.detail ?? finding.evidence, links: finding.sourceUrl ? [`resource:${finding.sourceUrl}`] : [] });
  }
  for (const component of crawl.components) {
    const id = `component:${component.name}:${component.sourceResourceUrl ?? ""}`;
    add({ id, kind: "component", title: component.name, location: component.sourceResourceUrl,
      source: component.origin, confidence: component.confidence, detail: component.origin,
      links: component.sourceResourceUrl ? [`resource:${component.sourceResourceUrl}`] : [] });
  }
  for (const technology of technologies) add({
    id: `technology:${technology.name}`, kind: "technology", title: technology.name, location: null,
    source: technology.evidence.join("; "), confidence: technology.confidence, detail: technology.category, links: [],
  });
  for (const tracker of crawl.trackers ?? []) add({
    id: `tracker:${tracker.name}:${tracker.sourceUrl}`, kind: "tracker", title: tracker.name,
    location: tracker.sourceUrl, source: tracker.sourceUrl, confidence: tracker.confidence ?? "inferred",
    detail: `${tracker.category} · ${tracker.evidence}${tracker.line ? ` · line ${tracker.line}` : ""}`,
    links: [`resource:${tracker.sourceUrl}`],
  });
  for (const map of crawl.sourceMaps ?? []) {
    for (const source of map.sources) {
      const id = `source:${map.mapUrl}:${source}`;
      add({ id, kind: "source", title: source, location: source, source: map.mapUrl,
        confidence: "reconstructed", detail: "Recovered from a public source map", links: [`resource:${map.mapUrl}`] });
    }
  }
  return records;
}

export interface ArchitectureEdge { from: string; to: string; kind: "route-resource" | "resource-endpoint" | "resource-component" | "resource-tracker"; confidence: EvidenceConfidence }

export function buildArchitectureMap(records: readonly EvidenceRecord[]): { nodes: EvidenceRecord[]; edges: ArchitectureEdge[] } {
  const ids = new Set(records.map((record) => record.id));
  const edges: ArchitectureEdge[] = [];
  for (const record of records) {
    for (const target of record.links) {
      if (!ids.has(target)) continue;
      const kind = record.kind === "endpoint" ? "resource-endpoint" : record.kind === "component" ? "resource-component" : record.kind === "tracker" ? "resource-tracker" : "route-resource";
      edges.push({ from: target, to: record.id, kind, confidence: record.confidence });
    }
  }
  return { nodes: [...records], edges };
}
