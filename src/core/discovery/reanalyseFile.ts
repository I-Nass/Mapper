/**
 * Single-file refetch re-analysis engine.
 *
 * Re-analyses one fetched resource (JS, CSS, HTML, JSON, or .map) in isolation
 * without re-crawling the entire site.
 */

import { analyseExposure, type Disclosure } from "../exposure/detect.ts";
import { analyseVulnerabilityIndicators, type VulnerabilityIndicator } from "../analysis/vulnIndicators.ts";
import { extractApiEndpoints, type DiscoveredEndpoint } from "./parseEndpoints.ts";
import { parseJs } from "./parseJs.ts";
import { parseSourceMap, type UnpackedSourceMap } from "./parseSourceMap.ts";
import type { DiscoveredComponent, DiscoveredFinding } from "./crawler.ts";

export interface SingleFileReanalysis {
  url: string;
  changed: boolean;
  oldBytes: number | null;
  newBytes: number;
  oldHash: string | null;
  newHash: string;
  findings: DiscoveredFinding[];
  indicators: VulnerabilityIndicator[];
  endpoints: DiscoveredEndpoint[];
  components: DiscoveredComponent[];
  sourceMap: UnpackedSourceMap | null;
  unpackedBodies: Record<string, string>;
  summary: string;
  diffPreview: string | null;
}

/** Browser-safe FNV-1a / deterministic hex fingerprint when Node crypto is unavailable. */
export function quickFingerprint(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

function inferKind(url: string, contentType?: string | null): "js" | "css" | "html" | "sourcemap" | "other" {
  if (/\.map(?:[?#]|$)/i.test(url)) return "sourcemap";
  if (/\.(?:js|mjs|cjs|jsx|ts|tsx)(?:[?#]|$)/i.test(url) || /javascript/i.test(contentType ?? "")) return "js";
  if (/\.css(?:[?#]|$)/i.test(url) || /text\/css/i.test(contentType ?? "")) return "css";
  if (/\.html?(?:[?#]|$)/i.test(url) || /text\/html/i.test(contentType ?? "")) return "html";
  return "other";
}

export function reanalyseSingleResource(input: {
  url: string;
  targetUrl: string;
  newBody: string;
  oldBody?: string | null;
  contentType?: string | null;
}): SingleFileReanalysis {
  const kind = inferKind(input.url, input.contentType);
  const newBytes = new TextEncoder().encode(input.newBody).byteLength;
  const oldBytes =
    typeof input.oldBody === "string" ? new TextEncoder().encode(input.oldBody).byteLength : null;
  const newHash = quickFingerprint(input.newBody);
  const oldHash = typeof input.oldBody === "string" ? quickFingerprint(input.oldBody) : null;
  const changed = oldHash === null ? true : oldHash !== newHash;

  const bodies = new Map<string, string>([[input.url, input.newBody]]);
  const resources: Array<{ url: string; kind: string; contentType?: string | null }> = [
    { url: input.url, kind, contentType: input.contentType ?? null },
  ];
  const components: DiscoveredComponent[] = [];
  const endpoints: DiscoveredEndpoint[] = [];
  const unpackedBodies: Record<string, string> = {};
  let sourceMap: UnpackedSourceMap | null = null;

  if (kind === "js") {
    const parsed = parseJs(input.newBody);
    for (const id of parsed.identifiers.slice(0, 120)) {
      components.push({
        name: id,
        origin: "js-identifier",
        sourceResourceUrl: input.url,
        confidence: "inferred",
      });
    }
    endpoints.push(...extractApiEndpoints({ js: input.newBody, sourceUrl: input.url }));
  } else if (kind === "sourcemap") {
    sourceMap = parseSourceMap(input.newBody, input.url);
    if (sourceMap) {
      for (const snippet of sourceMap.sourceSnippets ?? []) {
        const virtualUrl = `${input.url}#${snippet.path}`;
        unpackedBodies[virtualUrl] = snippet.content;
        bodies.set(virtualUrl, snippet.content);
        resources.push({ url: virtualUrl, kind: "js", contentType: "text/javascript; source-map" });
        endpoints.push(...extractApiEndpoints({ js: snippet.content, sourceUrl: virtualUrl }));
      }
      for (const comp of sourceMap.components) {
        components.push({
          name: comp,
          origin: "js-identifier",
          sourceResourceUrl: input.url,
          confidence: "reconstructed",
        });
      }
    }
  }

  const disclosures: Disclosure[] = analyseExposure({ resources, bodies });
  const findings: DiscoveredFinding[] = disclosures.map((d) => ({
    ...d,
    status: "open",
  }));

  const indicators = analyseVulnerabilityIndicators({
    targetUrl: input.targetUrl,
    resources: resources.map((r) => ({ url: r.url, kind: r.kind })),
    bodies,
    endpoints,
  });

  const parts = [
    changed ? "Content changed" : "Content unchanged",
    `${newBytes} B`,
    `${findings.length} finding(s)`,
    `${endpoints.length} endpoint(s)`,
  ];
  if (sourceMap) {
    parts.push(`${sourceMap.sources.length} source-map file(s)`);
  }

  let diffPreview: string | null = null;
  if (typeof input.oldBody === "string") {
    if (!changed) {
      diffPreview = `No byte changes detected (fingerprint ${newHash}, ${newBytes} B).`;
    } else {
      const oldLines = new Set(input.oldBody.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
      const newLines = input.newBody.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const newSet = new Set(newLines);
      const added = newLines.filter((l) => !oldLines.has(l)).slice(0, 15).map((l) => `+ ${l.slice(0, 160)}`);
      const removed = [...oldLines].filter((l) => !newSet.has(l)).slice(0, 15).map((l) => `- ${l.slice(0, 160)}`);
      diffPreview = [
        `Old: ${oldBytes ?? 0} B [${oldHash}] -> New: ${newBytes} B [${newHash}]`,
        ...removed,
        ...added,
      ].join("\n");
    }
  }

  return {
    url: input.url,
    changed,
    oldBytes,
    newBytes,
    oldHash,
    newHash,
    findings,
    indicators,
    endpoints,
    components,
    sourceMap,
    unpackedBodies,
    summary: parts.join(" · "),
    diffPreview,
  };
}
