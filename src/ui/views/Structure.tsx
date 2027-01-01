import { useEffect, useMemo, useState } from "react";

import type { AiContextItem } from "../../core/ai/assistant.ts";
import type { CrawlResult } from "../../core/discovery/crawler.ts";
import { isInternalNoiseRoute } from "../../core/discovery/modes.ts";
import { traceCodeFlow } from "../../core/analysis/codeFlow.ts";
import { buildArchitectureMap, buildEvidenceIndex } from "../../core/evidence/index.ts";
import { detectTechnologies } from "../../core/technology/detect.ts";
import { analyseDeadRoutesAndCss } from "../../core/visual/cssInJs.ts";
import { RENDERING_LABELS } from "../../core/rendering/classify.ts";
import type {
  Confidence,
  GraphNode,
  RouteKind,
  RouteNode,
  RouteSource,
} from "../../core/structure/hierarchy.ts";
import { analyseCsp, extractExternalOrigins } from "../../core/exposure/posture.ts";
import { buildRouteTree, classifyPath, flattenTree, toGraph } from "../../core/structure/hierarchy.ts";
import { layoutLayers } from "../../core/structure/graph.ts";
import { exportGraphSvg, exportTreeJson, exportTreeMermaid } from "../../core/structure/export.ts";
import type { StructureSearch } from "../../core/structure/search.ts";
import { EMPTY_SEARCH, isSearchActive, matchingIds } from "../../core/structure/search.ts";
import { downloadFile } from "../download.ts";
import { CopyButton } from "../components/CopyButton.tsx";
import { EvidenceAnnotation } from "../components/EvidenceAnnotation.tsx";
import { SourceContextDrawer } from "../components/SourceContextDrawer.tsx";
import type { SessionView } from "../session.ts";
import { KIND_LABELS, RouteTree, SOURCE_LABELS } from "../components/RouteTree.tsx";
import { StructureGraph } from "../components/StructureGraph.tsx";
import { StructureGraph3d } from "../components/StructureGraph3d.tsx";
import { readSavedView, writeSavedView } from "../savedViews.ts";
import { loadPersistedScan } from "../data.ts";
import { BUILTIN_ROLE_PROFILES, loadRoleProfiles, saveRoleProfile, type RoleScanProfile } from "../roleProfiles.ts";

interface StructureProps {
  session: SessionView | null;
  crawl: CrawlResult | null;
  scanning: boolean;
  onSelect: (route: string) => void;
  codeFlowRequest?: { query: string; nonce: number } | null;
  onRoleSubscan?: (profile: RoleScanProfile, reuseAuthentication: boolean) => void;
  onRefetchResource?: (url: string, maxResponseBytes: number) => Promise<unknown>;
  onSendToAi?: (item: AiContextItem) => void;
  sessions?: SessionView[];
}

const KINDS: RouteKind[] = ["view", "query", "asset", "other"];
const SOURCES: RouteSource[] = ["html-link", "js-route", "manifest", "browser", "robots", "sitemap"];
const CONFIDENCES: Confidence[] = ["observed", "reconstructed", "partial", "inferred", "unavailable"];

function codeFlowMermaid(functions: readonly import("../../core/analysis/codeFlow.ts").FunctionNode[]): string {
  const ids = new Map(functions.map((fn, index) => [fn.name, `f${index}`]));
  const lines = ["flowchart LR"];
  functions.forEach((fn, index) => {
    lines.push(`  f${index}[\"${fn.name}()\"]`);
    for (const callee of fn.calls) {
      const target = ids.get(callee);
      if (target) {
        const site = fn.callSites.find((entry) => entry.callee === callee);
        lines.push(`  f${index} -->|static candidate${site ? ` · line ${site.line}` : ""} · inferred| ${target}`);
      }
    }
  });
  return `${lines.join("\n")}\n`;
}

function sourceCopyLabel(url: string): string {
  return url.includes(".map#") ? "Copy source reference" : "Copy source link";
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];
}

function SearchChip({
  label,
  active,
  className,
  onClick,
}: {
  label: string;
  active: boolean;
  className: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`chip ${className} ${active ? "chip-on" : ""}`}
      aria-pressed={active}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

export function Structure({ session, crawl, scanning, onSelect, codeFlowRequest = null, onRoleSubscan, onRefetchResource, onSendToAi, sessions = [] }: StructureProps) {
  const savedStructure = readSavedView(`structure:${session?.sessionId ?? "global"}`, { view: "tree" as const, selected: null as string | null, hideAssets: false, hideInternals: true, flowFilter: "", flowDepth: 1, flowFocusId: null as string | null, flowDirection: "both" as const, flowMode: "javascript" as const, flowGroup: "none" as const, flowResourceFilter: "all", flowSelectedResource: null as string | null, compareSessionId: "", groupBy: "hierarchy" as const, search: EMPTY_SEARCH });
  const [view, setView] = useState<"tree" | "graph" | "3d" | "origins" | "codeflow" | "architecture">(savedStructure.view);
  const [groupBy, setGroupBy] = useState<"hierarchy" | "confidence" | "source">(savedStructure.groupBy);
  const [selected, setSelected] = useState<string | null>(savedStructure.selected);
  const [hideAssets, setHideAssets] = useState(savedStructure.hideAssets);
  const [hideInternals, setHideInternals] = useState(savedStructure.hideInternals);
  const [flowFilter, setFlowFilter] = useState(savedStructure.flowFilter);
  const [flowFocusId, setFlowFocusId] = useState<string | null>(savedStructure.flowFocusId);
  const [flowSource, setFlowSource] = useState<import("../../core/analysis/codeFlow.ts").FunctionNode | null>(null);
  const [flowDepth, setFlowDepth] = useState(savedStructure.flowDepth);
  const [flowDirection, setFlowDirection] = useState<"both" | "callers" | "callees">(savedStructure.flowDirection);
  const [flowMode, setFlowMode] = useState<"javascript" | "resources">(savedStructure.flowMode);
  const [flowGroup, setFlowGroup] = useState<"none" | "page" | "resource" | "endpoint">(savedStructure.flowGroup);
  const [flowResourceFilter, setFlowResourceFilter] = useState(savedStructure.flowResourceFilter);
  const [flowSelectedResource, setFlowSelectedResource] = useState<string | null>(savedStructure.flowSelectedResource);
  const [compareSessionId, setCompareSessionId] = useState(savedStructure.compareSessionId);
  const [compareCrawl, setCompareCrawl] = useState<CrawlResult | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [search, setSearch] = useState<StructureSearch>(savedStructure.search);
  const [architectureKind, setArchitectureKind] = useState("all");
  const [architectureConfidence, setArchitectureConfidence] = useState("all");
  const [roleProfiles, setRoleProfiles] = useState<RoleScanProfile[]>(() => loadRoleProfiles());
  const [roleName, setRoleName] = useState("Admin");
  const [roleKeywords, setRoleKeywords] = useState("admin, manage, settings, users");
  const [rolePaths, setRolePaths] = useState("/admin\n/dashboard\n/api/admin");
  const [roleIncludes, setRoleIncludes] = useState("");
  const [roleExcludes, setRoleExcludes] = useState("");
  const [roleStatus, setRoleStatus] = useState<string | null>(null);
  const [reuseAuthentication, setReuseAuthentication] = useState(false);
  const evidenceIndex = useMemo(() => {
    if (crawl === null) return [];
    const bodies = crawl.bodies ?? {};
    const js = crawl.resources.filter((resource) => resource.kind === "js").map((resource) => bodies[resource.url] ?? "").join("\n");
    const css = crawl.resources.filter((resource) => resource.kind === "css").map((resource) => bodies[resource.url] ?? "").join("\n");
    const technologies = detectTechnologies({ js, css, headers: crawl.responseHeaders, resources: crawl.resources.map((resource) => ({ url: resource.url })) });
    return buildEvidenceIndex(crawl, technologies);
  }, [crawl]);
  const architecture = useMemo(() => buildArchitectureMap(evidenceIndex), [evidenceIndex]);
  const visibleArchitecture = useMemo(() => {
    const nodes = architecture.nodes.filter((node) => (architectureKind === "all" || node.kind === architectureKind) && (architectureConfidence === "all" || node.confidence === architectureConfidence));
    const ids = new Set(nodes.map((node) => node.id));
    return { nodes, edges: architecture.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to)) };
  }, [architecture, architectureKind, architectureConfidence]);

  useEffect(() => {
    if (session) writeSavedView(`structure:${session.sessionId}`, { view, selected, hideAssets, hideInternals, flowFilter, flowDepth, flowFocusId, flowDirection, flowMode, flowGroup, flowResourceFilter, flowSelectedResource, compareSessionId, groupBy, search });
  }, [session, view, selected, hideAssets, hideInternals, flowFilter, flowDepth, flowFocusId, flowDirection, flowMode, flowGroup, flowResourceFilter, flowSelectedResource, compareSessionId, groupBy, search]);

  useEffect(() => {
    if (codeFlowRequest !== null) {
      setView("codeflow");
      setFlowMode("javascript");
      setFlowFilter(codeFlowRequest.query);
    }
  }, [codeFlowRequest]);
  useEffect(() => {
    const marker = window.location.hash.match(/^#codeflow:(function|resource):([^:]+):(.+)$/);
    if (!marker) return;
    setView("codeflow");
    if (marker[1] === "function") {
      setFlowMode("javascript");
      try { setFlowFocusId(decodeURIComponent(marker[2])); } catch { setFlowFocusId(marker[2]); }
    } else {
      setFlowMode("resources");
      try { setFlowSelectedResource(decodeURIComponent(marker[2])); } catch { setFlowSelectedResource(marker[2]); }
    }
  }, []);
  useEffect(() => {
    if (!compareSessionId) { setCompareCrawl(null); return; }
    const entry = sessions.find((item) => item.sessionId === compareSessionId);
    if (!entry) { setCompareCrawl(null); return; }
    let active = true;
    setCompareLoading(true);
    void loadPersistedScan(entry).then((result) => { if (active) setCompareCrawl(result); }).finally(() => { if (active) setCompareLoading(false); });
    return () => { active = false; };
  }, [compareSessionId, sessions]);
  const [focus, setFocus] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [depthLimit, setDepthLimit] = useState<number | null>(null);

  const noiseCount = useMemo(
    () => (crawl?.routes ?? []).filter((entry) => isInternalNoiseRoute(entry.path)).length,
    [crawl],
  );

  const routes = useMemo(() => {
    let all = crawl?.routes ?? [];
    if (hideAssets) all = all.filter((entry) => classifyPath(entry.path) !== "asset");
    if (hideInternals) all = all.filter((entry) => !isInternalNoiseRoute(entry.path));
    return all;
  }, [crawl, hideAssets, hideInternals]);

  const codeFlow = useMemo(
    () => (view === "codeflow" && crawl?.bodies ? traceCodeFlow(crawl.bodies, flowFilter) : null),
    [view, crawl, flowFilter],
  );
  const resourceFlow = useMemo(() => {
    if (!crawl) return { nodes: [] as Array<{ id: string; label: string; kind: string; url: string; confidence: string; detail: string }>, edges: [] as Array<{ from: string; to: string; label: string; confidence: string; evidence: string }> };
    const nodes = new Map<string, { id: string; label: string; kind: string; url: string; confidence: string; detail: string }>();
    const edges: Array<{ from: string; to: string; label: string; confidence: string; evidence: string }> = [];
    for (const route of crawl.routes) nodes.set(`route:${route.path}`, { id: `route:${route.path}`, label: route.path, kind: "page", url: route.path, confidence: route.confidence, detail: `Route from ${route.source}` });
    for (const resource of crawl.resources) nodes.set(`resource:${resource.url}`, { id: `resource:${resource.url}`, label: resource.url.split(/[?#]/)[0].split("/").pop() || resource.url, kind: resource.kind, url: resource.url, confidence: "observed", detail: `${resource.kind} · ${resource.contentType ?? "unknown type"}` });
    for (const endpoint of crawl.endpoints ?? []) {
      const id = `endpoint:${endpoint.kind}:${endpoint.method}:${endpoint.url}`;
      nodes.set(id, { id, label: `${endpoint.method} ${endpoint.url}`, kind: "endpoint", url: endpoint.sourceUrl ?? endpoint.url, confidence: "inferred", detail: endpoint.evidence ?? endpoint.kind });
      if (endpoint.sourceUrl) edges.push({ from: `resource:${endpoint.sourceUrl}`, to: id, label: "declares endpoint", confidence: "inferred", evidence: endpoint.evidence ?? "Endpoint parser match" });
    }
    for (const rel of crawl.relationships) {
      const fromRoute = `route:${rel.fromRef}`;
      const fromResource = `resource:${rel.fromRef}`;
      const toResource = `resource:${rel.toRef}`;
      const from = nodes.has(fromRoute) ? fromRoute : fromResource;
      const to = nodes.has(toResource) ? toResource : `route:${rel.toRef}`;
      if (nodes.has(from) && nodes.has(to)) edges.push({ from, to, label: rel.kind, confidence: "observed", evidence: rel.evidence ?? "Captured resource relationship" });
    }
    for (const map of crawl.sourceMaps ?? []) for (const source of map.sources) {
      const virtual = `${map.mapUrl}#${source}`;
      const id = `source:${virtual}`;
      nodes.set(id, { id, label: source, kind: "source-map source", url: virtual, confidence: "reconstructed", detail: "Original source recovered from public source map" });
      edges.push({ from: `resource:${map.mapUrl}`, to: id, label: "maps to source", confidence: "reconstructed", evidence: "Source map sourcesContent" });
    }
    const query = flowFilter.trim().toLowerCase();
    let filteredNodes = [...nodes.values()].filter((node) => !query || `${node.label} ${node.url} ${node.kind} ${node.detail}`.toLowerCase().includes(query));
    if (flowResourceFilter === "source") filteredNodes = filteredNodes.filter((node) => edges.some((edge) => edge.from === node.id));
    else if (flowResourceFilter === "sink") filteredNodes = filteredNodes.filter((node) => edges.some((edge) => edge.to === node.id));
    else if (flowResourceFilter !== "all") filteredNodes = filteredNodes.filter((node) => node.kind === flowResourceFilter);
    if (flowGroup !== "none") filteredNodes = filteredNodes.filter((node) => flowGroup === "page" ? node.kind === "page" : flowGroup === "endpoint" ? node.kind === "endpoint" : node.kind !== "page" && node.kind !== "endpoint");
    const keep = new Set(filteredNodes.map((node) => node.id));
    return { nodes: filteredNodes, edges: edges.filter((edge) => keep.has(edge.from) && keep.has(edge.to)) };
  }, [crawl, flowFilter, flowGroup, flowResourceFilter]);
  const resourceFlowDiff = useMemo(() => {
    if (!compareCrawl) return null;
    const oldNodes = new Set<string>();
    for (const route of compareCrawl.routes) oldNodes.add(`route:${route.path}`);
    for (const resource of compareCrawl.resources) oldNodes.add(`resource:${resource.url}`);
    for (const endpoint of compareCrawl.endpoints ?? []) oldNodes.add(`endpoint:${endpoint.kind}:${endpoint.method}:${endpoint.url}`);
    const oldEdges = new Set<string>();
    for (const rel of compareCrawl.relationships) {
      const fromRoute = `route:${rel.fromRef}`;
      const fromResource = `resource:${rel.fromRef}`;
      const toResource = `resource:${rel.toRef}`;
      const from = oldNodes.has(fromRoute) ? fromRoute : fromResource;
      const to = oldNodes.has(toResource) ? toResource : `route:${rel.toRef}`;
      if (oldNodes.has(from) && oldNodes.has(to)) oldEdges.add(`${from} → ${to} · ${rel.kind}`);
    }
    for (const endpoint of compareCrawl.endpoints ?? []) if (endpoint.sourceUrl) oldEdges.add(`resource:${endpoint.sourceUrl} → endpoint:${endpoint.kind}:${endpoint.method}:${endpoint.url} · declares endpoint`);
    const newNodes = new Set<string>();
    for (const route of crawl?.routes ?? []) newNodes.add(`route:${route.path}`);
    for (const resource of crawl?.resources ?? []) newNodes.add(`resource:${resource.url}`);
    for (const endpoint of crawl?.endpoints ?? []) newNodes.add(`endpoint:${endpoint.kind}:${endpoint.method}:${endpoint.url}`);
    const newEdges = new Set<string>();
    for (const rel of crawl?.relationships ?? []) {
      const fromRoute = `route:${rel.fromRef}`;
      const fromResource = `resource:${rel.fromRef}`;
      const toResource = `resource:${rel.toRef}`;
      const from = newNodes.has(fromRoute) ? fromRoute : fromResource;
      const to = newNodes.has(toResource) ? toResource : `route:${rel.toRef}`;
      if (newNodes.has(from) && newNodes.has(to)) newEdges.add(`${from} → ${to} · ${rel.kind}`);
    }
    for (const endpoint of crawl?.endpoints ?? []) if (endpoint.sourceUrl) newEdges.add(`resource:${endpoint.sourceUrl} → endpoint:${endpoint.kind}:${endpoint.method}:${endpoint.url} · declares endpoint`);
    return {
      addedNodes: [...newNodes].filter((id) => !oldNodes.has(id)),
      removedNodes: [...oldNodes].filter((id) => !newNodes.has(id)),
      addedEdges: [...newEdges].filter((id) => !oldEdges.has(id)),
      removedEdges: [...oldEdges].filter((id) => !newEdges.has(id)),
    };
  }, [compareCrawl, crawl]);
  const visibleResourceFlow = useMemo(() => {
    if (!flowSelectedResource || !resourceFlow.nodes.some((node) => node.id === flowSelectedResource)) return resourceFlow;
    const keep = new Set([flowSelectedResource]);
    let frontier = new Set([flowSelectedResource]);
    for (let depth = 0; depth < flowDepth; depth += 1) {
      const next = new Set<string>();
      for (const edge of resourceFlow.edges) {
        if (flowDirection !== "callers" && frontier.has(edge.from)) next.add(edge.to);
        if (flowDirection !== "callees" && frontier.has(edge.to)) next.add(edge.from);
      }
      frontier = new Set([...next].filter((id) => !keep.has(id)));
      for (const id of frontier) keep.add(id);
    }
    return { nodes: resourceFlow.nodes.filter((node) => keep.has(node.id)), edges: resourceFlow.edges.filter((edge) => keep.has(edge.from) && keep.has(edge.to)) };
  }, [resourceFlow, flowSelectedResource, flowDepth, flowDirection]);
  const focusedFlow =
    codeFlow?.functions.find((fn) => fn.id === flowFocusId) ??
    codeFlow?.functions.find((fn) => fn.name.toLowerCase() === flowFilter.trim().toLowerCase()) ??
    codeFlow?.functions[0] ??
    null;
  const visibleCallers = focusedFlow && flowDirection !== "callees" ? focusedFlow.calledBy : [];
  const visibleCallees = focusedFlow && flowDirection !== "callers" ? focusedFlow.calls : [];
  const flowNeighborhood = useMemo(() => {
    if (!codeFlow || !focusedFlow) return [];
    const seen = new Set([focusedFlow.name]);
    let frontier = new Set([focusedFlow.name]);
    const result: Array<{ depth: number; fn: import("../../core/analysis/codeFlow.ts").FunctionNode }> = [];
    for (let depth = 1; depth <= flowDepth; depth += 1) {
      const next = new Set<string>();
      for (const fn of codeFlow.functions) {
        if (!frontier.has(fn.name)) continue;
        if (flowDirection !== "callers") for (const name of fn.calls) next.add(name);
        if (flowDirection !== "callees") for (const name of fn.calledBy) next.add(name);
      }
      frontier = new Set([...next].filter((name) => !seen.has(name)));
      for (const name of frontier) {
        seen.add(name);
        const fn = codeFlow.functions.find((entry) => entry.name === name);
        if (fn) result.push({ depth, fn });
      }
    }
    return result;
  }, [codeFlow, focusedFlow, flowDepth, flowDirection]);

  function exportCodeFlow(format: "json" | "mmd" | "svg" | "bundle"): void {
    if (flowMode === "resources") {
      const selected = flowSelectedResource ? resourceFlow.nodes.find((node) => node.id === flowSelectedResource) : null;
      const seed = selected?.id;
      const keep = new Set<string>(seed ? [seed] : resourceFlow.nodes.map((node) => node.id));
      if (seed) {
        let frontier = new Set([seed]);
        for (let depth = 0; depth < flowDepth; depth += 1) {
          const next = new Set<string>();
          for (const edge of resourceFlow.edges) {
            if ((flowDirection !== "callers" && frontier.has(edge.from)) || (flowDirection !== "callees" && frontier.has(edge.to))) { next.add(edge.from); next.add(edge.to); }
          }
          for (const id of next) keep.add(id);
          frontier = next;
        }
      }
      const nodes = resourceFlow.nodes.filter((node) => keep.has(node.id));
      const edges = resourceFlow.edges.filter((edge) => keep.has(edge.from) && keep.has(edge.to));
      const evidenceBundle = {
        generatedAt: new Date().toISOString(),
        sessionId: session?.sessionId ?? null,
        nodes,
        edges,
        sourceExcerpts: nodes.map((node) => ({ url: node.url, excerpt: crawl?.bodies?.[node.url] ?? "" })).filter((entry) => entry.excerpt),
        findings: (crawl?.findings ?? []).filter((finding) => nodes.some((node) => finding.sourceUrl && (node.url === finding.sourceUrl || node.url.startsWith(`${finding.sourceUrl}#`) || finding.sourceUrl.startsWith(`${node.url}#`)))),
      };
      if ((format as string) === "bundle") {
        downloadFile(`mapper-evidence-bundle-${session?.sessionId ?? "current"}.json`, [JSON.stringify(evidenceBundle, null, 2)], "application/json;charset=utf-8");
        return;
      }
      const filename = `mapper-resource-flow-${session?.sessionId ?? "current"}.${format === "mmd" ? "mmd" : format}`;
      if (format === "json") downloadFile(filename, [JSON.stringify({ nodes, edges }, null, 2)], "application/json;charset=utf-8");
      else if (format === "mmd") {
        const lines = ["flowchart LR"];
        nodes.forEach((node, index) => lines.push(`  n${index}[\"${node.label.replace(/[\"<>]/g, " ")} · ${node.kind} · ${node.confidence}\"]`));
        const ids = new Map(nodes.map((node, index) => [node.id, `n${index}`]));
        for (const edge of edges) { const a = ids.get(edge.from); const b = ids.get(edge.to); if (a && b) lines.push(`  ${a} -->|${edge.label} · ${edge.confidence}| ${b}`); }
        downloadFile(filename, [`${lines.join("\n")}\n`], "text/plain;charset=utf-8");
      } else {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${Math.max(180, nodes.length * 70)}"><style>text{font:14px sans-serif;fill:#e8eef8}.box{fill:#172536;stroke:#6d91b5}</style>${edges.map((edge, i) => { const a = nodes.findIndex(n => n.id === edge.from); const b = nodes.findIndex(n => n.id === edge.to); return `<path d="M 500 ${a * 70 + 40} L 500 ${b * 70 + 40}" stroke="#91a9bf" fill="none"/><text x="510" y="${(a + b) * 35 + 34}">${edge.label} · ${edge.confidence}</text>`; }).join("")}${nodes.map((node, i) => `<rect class="box" x="30" y="${i * 70 + 10}" width="440" height="48" rx="7"/><text x="44" y="${i * 70 + 31}">${node.label.replace(/[&<>\"]/g, " ")} · ${node.kind}</text><text x="44" y="${i * 70 + 49}" font-size="11">${node.confidence} · ${node.url.replace(/[&<>\"]/g, " ")}</text>`).join("")}</svg>`;
        downloadFile(filename, [svg], "image/svg+xml;charset=utf-8");
      }
      return;
    }
    if (!codeFlow || !focusedFlow) return;
    const focusNames = new Set([focusedFlow.name]);
    let frontier = new Set([focusedFlow.name]);
    for (let depth = 0; depth < flowDepth; depth += 1) {
      const next = new Set<string>();
      for (const fn of codeFlow.functions) {
        if (frontier.has(fn.name)) {
          if (flowDirection !== "callers") for (const name of fn.calls) next.add(name);
          if (flowDirection !== "callees") for (const name of fn.calledBy) next.add(name);
        }
      }
      for (const name of next) focusNames.add(name);
      frontier = next;
    }
    const functions = codeFlow.functions.filter((fn) => focusNames.has(fn.name));
    const sharedVariables = codeFlow.sharedVariables.filter((entry) =>
      [...entry.writers, ...entry.readers].some((name) => focusNames.has(name)),
    );
    const focusedGraph = { ...codeFlow, functions, sharedVariables };
    const focusSlug = focusedFlow.name.replace(/[^a-z0-9_-]+/gi, "_").slice(0, 48) || "focus";
    const filename = `mapper-codeflow-${focusSlug}-${session?.sessionId ?? "current"}.${format}`;
    if ((format as string) === "bundle") {
      const urls = new Set(functions.map((fn) => fn.sourceUrl));
      const evidenceBundle = { generatedAt: new Date().toISOString(), sessionId: session?.sessionId ?? null, graph: focusedGraph, sourceExcerpts: [...urls].map((url) => ({ url, excerpt: crawl?.bodies?.[url] ?? "" })).filter((entry) => entry.excerpt), findings: (crawl?.findings ?? []).filter((finding) => finding.sourceUrl && urls.has(finding.sourceUrl)) };
      downloadFile(`mapper-evidence-bundle-${focusSlug}-${session?.sessionId ?? "current"}.json`, [JSON.stringify(evidenceBundle, null, 2)], "application/json;charset=utf-8");
      return;
    }
    const body = format === "json" ? JSON.stringify(focusedGraph, null, 2) : format === "svg" ? `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${Math.max(180, functions.length * 74)}"><style>text{font:14px sans-serif;fill:#e8eef8}.box{fill:#172536;stroke:#6d91b5}</style>${functions.flatMap((fn, sourceIndex) => fn.calls.map((callee) => { const targetIndex = functions.findIndex((entry) => entry.name === callee); return targetIndex < 0 ? "" : `<path d="M 582 ${sourceIndex * 74 + 38} C 680 ${sourceIndex * 74 + 38}, 680 ${targetIndex * 74 + 38}, 780 ${targetIndex * 74 + 38}" stroke="#91a9bf" fill="none"/><text x="600" y="${Math.min(sourceIndex, targetIndex) * 74 + 24}" font-size="11">inferred call · line ${fn.callSites.find((site) => site.callee === callee)?.line ?? fn.line}</text>`; })).join("")}${functions.map((fn, index) => `<rect class="box" x="32" y="${index * 74 + 10}" width="550" height="56" rx="7"/><text x="46" y="${index * 74 + 32}">${fn.name.replace(/[&<>\"]/g, " ")}() · ${fn.sourceUrl.replace(/[&<>\"]/g, " ")}:${fn.line}</text><text x="46" y="${index * 74 + 52}" font-size="11">static inferred call candidate · ${fn.behaviors.join(", ")}</text>`).join("")}</svg>` : codeFlowMermaid(functions);
    downloadFile(filename, [body], format === "json" ? "application/json;charset=utf-8" : format === "svg" ? "image/svg+xml;charset=utf-8" : "text/plain;charset=utf-8");
  }

  const deadReport = useMemo(
    () =>
      crawl
        ? analyseDeadRoutesAndCss({
            routes: crawl.routes,
            pages: crawl.pages,
            bodies: crawl.bodies ?? {},
          })
        : null,
    [crawl],
  );

  const tree = useMemo(() => (crawl === null ? null : buildRouteTree(routes)), [crawl, routes]);
  const graph = useMemo(() => (tree === null ? null : toGraph(tree)), [tree]);

  const depthMax = useMemo(
    () => (graph === null ? 0 : graph.nodes.reduce((most, node) => Math.max(most, node.depth), 0)),
    [graph],
  );
  const effectiveDepth = Math.min(depthLimit ?? depthMax, depthMax);

  // The graph and 3D views honour the depth limit; a hidden node takes its edges with it.
  const visible = useMemo(() => {
    if (graph === null) {
      return null;
    }
    const nodes = graph.nodes.filter((node) => node.depth <= effectiveDepth);
    const ids = new Set(nodes.map((node) => node.id));
    const edges = graph.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to));
    return { nodes, edges };
  }, [graph, effectiveDepth]);

  const searchActive = isSearchActive(search);
  const matches = useMemo(() => {
    if (!searchActive || visible === null) {
      return null;
    }
    return matchingIds(visible.nodes, search);
  }, [searchActive, visible, search]);

  const chosen = useMemo(() => {
    if (tree === null || selected === null) {
      return null;
    }
    return flattenTree(tree).find((node) => node.path === selected) ?? null;
  }, [tree, selected]);

  const externalOrigins = useMemo(
    () =>
      crawl === null || session === null
        ? []
        : extractExternalOrigins(session.targetUrl, crawl.resources, crawl.responseHeaders),
    [crawl, session],
  );
  const cspTrust = useMemo(() => {
    const hdr = crawl?.responseHeaders?.["content-security-policy"] ?? crawl?.responseHeaders?.["Content-Security-Policy"];
    return analyseCsp(hdr);
  }, [crawl]);
  const selectedRendering =
    chosen === null ? null : (crawl?.rendering?.routes[chosen.path] ?? null);

  const selectedStatus = useMemo(() => {
    if (chosen === null || crawl === null) return null;
    const match = crawl.pages.find((p) => {
      try {
        return new URL(p.url).pathname === chosen.path;
      } catch {
        return p.url === chosen.path;
      }
    });
    return match?.status ?? null;
  }, [chosen, crawl]);

  const selectedRelationships = useMemo(() => {
    if (chosen === null || crawl === null) return { incoming: [], outgoing: [] };
    return {
      incoming: crawl.relationships.filter((r) => r.toRef === chosen.path),
      outgoing: crawl.relationships.filter((r) => r.fromRef === chosen.path),
    };
  }, [chosen, crawl]);

  const groupedTreeNodes = useMemo(() => {
    if (tree === null || groupBy === "hierarchy") return null;
    const flat = flattenTree(tree);
    const groups = new Map<string, RouteNode[]>();
    for (const node of flat) {
      const key = groupBy === "confidence" ? node.confidence : SOURCE_LABELS[node.source] ?? node.source;
      const list = groups.get(key) ?? [];
      list.push(node);
      groups.set(key, list);
    }
    return [...groups.entries()];
  }, [tree, groupBy]);

  useEffect(() => {
    if (!focus) {
      return;
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setFocus(false);
        setFitSignal((value) => value + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focus]);

  function handleSelect(node: RouteNode | GraphNode): void {
    setSelected(node.path);
    onSelect(node.path);
  }

  function toggleFocus(): void {
    setFocus((value) => !value);
    setFitSignal((value) => value + 1);
  }

  function changeView(next: "tree" | "graph" | "3d"): void {
    setView(next);
    setFitSignal((value) => value + 1);
  }

  function applyRole(profile: RoleScanProfile): void {
    setRoleName(profile.name); setRoleKeywords(profile.keywords.join(", ")); setRolePaths(profile.seedPaths.join("\n"));
    setRoleIncludes(profile.includePaths.join("\n")); setRoleExcludes(profile.excludePaths.join("\n"));
  }

  function currentRole(): RoleScanProfile {
    const lines = (value: string) => value.split(/[\n,]/).map((part) => part.trim()).filter(Boolean);
    return { id: `custom-${roleName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, name: roleName.trim() || "Custom role", keywords: lines(roleKeywords), seedPaths: lines(rolePaths), includePaths: lines(roleIncludes), excludePaths: lines(roleExcludes) };
  }

  if (session === null) {
    return (
      <section className="panel" aria-labelledby="structure-title">
        <h1 id="structure-title">Structure</h1>
        <p className="panel-note">Start a session on the New scan tab to build the route tree.</p>
      </section>
    );
  }

  const graphView = view === "graph" || view === "3d";

  return (
    <section
      className={`panel panel-wide ${focus && graphView ? "panel-focus" : ""}`}
      aria-labelledby="structure-title"
    >
      <div className="structure-head">
        <h1 id="structure-title">Structure</h1>
        {graphView ? (
          <button type="button" className="button button-secondary" onClick={toggleFocus} aria-pressed={focus}>
            {focus ? "Exit full screen (Esc)" : "Full screen"}
          </button>
        ) : null}
      </div>

      <p className="panel-note">
        Target {session.targetUrl}. A kind, a source and a confidence word mark every route, so colour is not the only
        signal. Hover a node for its full path.
      </p>

      {scanning ? <p className="panel-note">Crawling the target…</p> : null}
      {!scanning && crawl === null ? (
        <p className="empty-state">No route data is available for this session. It may still be loading, have no saved crawl artifacts, or have failed to reload. Start a new scan or open Help for session recovery guidance.</p>
      ) : null}
      {!scanning && crawl !== null && crawl.errors.length > 0 ? (
        <p className="panel-note">
          {crawl.errors.length} URL{crawl.errors.length === 1 ? "" : "s"} were blocked or unreachable and are left out of the map.
        </p>
      ) : null}
      {crawl?.coverage ? <p className="panel-note">Coverage: {crawl.coverage.fetched} fetched of {crawl.coverage.attempted} attempted · {crawl.coverage.capped} capped · {crawl.coverage.cancelled ? "partial, cancelled" : ""}</p> : null}

      {!scanning && tree !== null && graph !== null && visible !== null ? (
        <>
          <p className="panel-note">
            {crawl?.pages.length ?? 0} page{crawl?.pages.length === 1 ? "" : "s"} fetched, {crawl?.routes.length ?? 0} routes
            discovered.
          </p>

          {crawl?.rendering !== undefined ? (
            <p className="panel-note">
              Rendering estimate: <strong>{RENDERING_LABELS[crawl.rendering.summary.model]}</strong>
              {crawl.rendering.summary.mixed ? " (routes differ)" : ""}. Estimated from the server response, so it is not an
              observed fact and individual routes may differ.
            </p>
          ) : null}

          <div className="view-toggle" role="group" aria-label="Structure view">
            <button type="button" className={`button ${view === "tree" ? "button-primary" : "button-secondary"}`} onClick={() => changeView("tree")}>
              Tree
            </button>
            <button type="button" className={`button ${view === "graph" ? "button-primary" : "button-secondary"}`} onClick={() => changeView("graph")}>
              Graph
            </button>
            <button type="button" className={`button ${view === "3d" ? "button-primary" : "button-secondary"}`} onClick={() => changeView("3d")}>
              3D view
            </button>
            <button type="button" className={`button ${view === "origins" ? "button-primary" : "button-secondary"}`} onClick={() => setView("origins")}>
              External origins ({externalOrigins.length})
            </button>
            <button type="button" className={`button ${view === "codeflow" ? "button-primary" : "button-secondary"}`} onClick={() => setView("codeflow")}>
              Code Flow
            </button>
            <button type="button" className={`button ${view === "architecture" ? "button-primary" : "button-secondary"}`} onClick={() => setView("architecture")}>
              Architecture map ({architecture.nodes.length})
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => downloadFile("mapper-structure.mmd", [exportTreeMermaid(tree)], "text/plain")}
            >
              Export Mermaid
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => downloadFile("mapper-structure.json", [exportTreeJson(tree)], "application/json")}
            >
              Export JSON
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() =>
                downloadFile(
                  "mapper-structure.svg",
                  [exportGraphSvg(visible, layoutLayers(visible.nodes, visible.edges))],
                  "image/svg+xml",
                )
              }
            >
              Export SVG
            </button>
          </div>

          <div className="structure-options">
            <label className="structure-filter">
              <input type="checkbox" checked={hideAssets} onChange={(event) => setHideAssets(event.target.checked)} />
              Hide asset paths (images, scripts, styles)
            </label>
            <label className="structure-filter">
              <input type="checkbox" checked={hideInternals} onChange={(event) => setHideInternals(event.target.checked)} />
              Hide dev/framework internals{noiseCount > 0 ? ` (${noiseCount})` : ""}
            </label>
            {deadReport && (deadReport.deadRoutes.length > 0 || deadReport.unusedCssClasses.length > 0) ? (
              <span className="kind-badge">
                {deadReport.deadRoutes.length} unobserved/dead · {deadReport.unusedCssClasses.length} unused CSS classes
              </span>
            ) : null}

            {view === "tree" ? (
              <label className="structure-filter">
                Group tree by{" "}
                <select
                  aria-label="Group tree by"
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value as "hierarchy" | "confidence" | "source")}
                >
                  <option value="hierarchy">Hierarchy</option>
                  <option value="confidence">Confidence</option>
                  <option value="source">Discovery source</option>
                </select>
              </label>
            ) : null}

            {graphView ? (
              <label className="structure-depth">
                Depth limit
                <input
                  type="range"
                  min={0}
                  max={depthMax}
                  step={1}
                  value={effectiveDepth}
                  onChange={(event) => setDepthLimit(Number(event.target.value))}
                  aria-label="Maximum depth to draw"
                />
                <span>{effectiveDepth >= depthMax ? "all levels" : `${effectiveDepth} of ${depthMax}`}</span>
              </label>
            ) : null}
          </div>

          <details className="advanced-section role-subscan">
            <summary>Role-focused sub-scan</summary>
            <p className="panel-note">Creates a separate session linked to this scan. Role names and paths are discovery hints; results do not confirm access or prove a role exists.</p>
            {session.authenticated ? <label className="structure-filter"><input type="checkbox" checked={reuseAuthentication} onChange={(event) => setReuseAuthentication(event.target.checked)} />Reuse this session's in-memory authentication for the sub-scan</label> : <p className="panel-note">This parent session has no authenticated context. Start an authenticated session through New scan if authorized.</p>}
            <div className="endpoint-controls">
              <label>Profiles <select aria-label="Role scan profile" value="" onChange={(event) => { const profile = [...BUILTIN_ROLE_PROFILES, ...roleProfiles].find((entry) => entry.id === event.target.value); if (profile) applyRole(profile); }}><option value="">Choose profile…</option>{[...BUILTIN_ROLE_PROFILES, ...roleProfiles].map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></label>
              <label>Role name <input value={roleName} onChange={(event) => setRoleName(event.target.value)} /></label>
              <label>Keywords <input value={roleKeywords} onChange={(event) => setRoleKeywords(event.target.value)} placeholder="admin, manage" /></label>
            </div>
            <div className="auth-cookie-row">
              <label>Seed paths<textarea rows={3} value={rolePaths} onChange={(event) => setRolePaths(event.target.value)} placeholder="/admin&#10;/api/admin" /></label>
              <label>Include paths<textarea rows={3} value={roleIncludes} onChange={(event) => setRoleIncludes(event.target.value)} placeholder="Optional path globs" /></label>
              <label>Exclude paths<textarea rows={3} value={roleExcludes} onChange={(event) => setRoleExcludes(event.target.value)} placeholder="Optional path globs" /></label>
            </div>
            <div className="form-actions">
              <button type="button" className="button button-secondary" onClick={() => { const profile = currentRole(); setRoleProfiles(saveRoleProfile(profile)); setRoleStatus(`Saved ${profile.name} role profile locally.`); }}>Save role profile</button>
              <button type="button" className="button button-primary" disabled={scanning || !onRoleSubscan || currentRole().seedPaths.length === 0} onClick={() => { const profile = currentRole(); setRoleStatus(`Starting separate ${profile.name} sub-scan…`); onRoleSubscan?.(profile, reuseAuthentication); }}>Start {roleName || "custom"} sub-scan</button>
              {roleStatus ? <span className="panel-note" role="status">{roleStatus}</span> : null}
            </div>
          </details>

          {graphView ? (
            <div className="structure-search">
              <label className="structure-search-text">
                <span className="visually-hidden">Search routes</span>
                <input
                  type="search"
                  value={search.text}
                  placeholder="Search a path, for example /admin"
                  onChange={(event) => setSearch({ ...search, text: event.target.value })}
                />
              </label>
              <div className="structure-filters" role="group" aria-label="Filter by kind">
                {KINDS.map((kind) => (
                  <SearchChip
                    key={kind}
                    label={KIND_LABELS[kind]}
                    className={`kind-${kind}`}
                    active={search.kinds.includes(kind)}
                    onClick={() => setSearch({ ...search, kinds: toggle(search.kinds, kind) })}
                  />
                ))}
              </div>
              <div className="structure-filters" role="group" aria-label="Filter by source">
                {SOURCES.map((source) => (
                  <SearchChip
                    key={source}
                    label={SOURCE_LABELS[source]}
                    className={`source-${source}`}
                    active={search.sources.includes(source)}
                    onClick={() => setSearch({ ...search, sources: toggle(search.sources, source) })}
                  />
                ))}
              </div>
              <div className="structure-filters" role="group" aria-label="Filter by confidence">
                {CONFIDENCES.map((confidence) => (
                  <SearchChip
                    key={confidence}
                    label={confidence}
                    className={`confidence-${confidence}`}
                    active={search.confidences.includes(confidence)}
                    onClick={() => setSearch({ ...search, confidences: toggle(search.confidences, confidence) })}
                  />
                ))}
              </div>
              <p className="panel-note structure-match-note" aria-live="polite">
                {searchActive
                  ? `${matches?.size ?? 0} of ${visible.nodes.length} routes match. Matching nodes stay bright; the rest dim but are never hidden.`
                  : "Type or pick a filter to find a route. Nothing is hidden by a search."}
              </p>
              <div className="structure-legend" role="group" aria-label="Legend">
                <span className="legend-item"><span className="legend-swatch kind-view" aria-hidden="true" />View</span>
                <span className="legend-item"><span className="legend-swatch kind-query" aria-hidden="true" />Query</span>
                <span className="legend-item"><span className="legend-swatch kind-asset" aria-hidden="true" />Asset</span>
                <span className="legend-item"><span className="legend-swatch kind-other" aria-hidden="true" />Other</span>
                <span className="legend-item">Dashed border = inferred, not observed.</span>
              </div>
            </div>
          ) : null}

          <div className="structure-layout">
            <div className="structure-main">
              {view === "tree" && groupBy === "hierarchy" ? (
                <RouteTree nodes={[tree]} selected={selected} onSelect={handleSelect} />
              ) : null}
              {view === "tree" && groupBy !== "hierarchy" && groupedTreeNodes !== null ? (
                <div className="grouped-routes">
                  {groupedTreeNodes.map(([groupName, groupNodes]) => (
                    <div key={groupName} className="route-group">
                      <h3>
                        {groupName} ({groupNodes.length})
                      </h3>
                      <ul className="result-list">
                        {groupNodes.map((node) => (
                          <li key={`${groupName}-${node.path}`}>
                            <button
                              type="button"
                              className={`link-button ${selected === node.path ? "route-selected" : ""}`}
                              onClick={() => handleSelect(node)}
                            >
                              {node.path}
                            </button>{" "}
                            <span className={`confidence-badge confidence-${node.confidence}`}>{node.confidence}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : null}
              {view === "graph" ? (
                <StructureGraph
                  nodes={visible.nodes}
                  edges={visible.edges}
                  selected={selected}
                  matches={matches}
                  fitSignal={fitSignal}
                  onSelect={handleSelect}
                />
              ) : null}
              {view === "3d" ? (
                <StructureGraph3d
                  nodes={visible.nodes}
                  selected={selected}
                  matches={matches}
                  fitSignal={fitSignal}
                  onSelect={handleSelect}
                />
              ) : null}
              {view === "origins" ? (
                <>
                  {cspTrust ? (
                    <div className="overview-metric-box" style={{ marginBottom: "0.75rem" }}>
                      <strong>CSP &amp; Cross-Origin Trust Directives</strong>
                      <p className="panel-note">
                        {Object.entries(cspTrust.directives)
                          .filter(([k]) => ["script-src", "connect-src", "frame-ancestors", "img-src"].includes(k))
                          .map(([k, v]) => `${k}: ${v.join(" ") || "(none)"}`)
                          .join(" · ") || "No script/connect/frame-ancestors directives."}
                      </p>
                    </div>
                  ) : null}
                  {externalOrigins.length === 0 ? (
                    <p className="empty-state">No external origins or sibling subdomains observed.</p>
                  ) : (
                    <ul className="result-list">
                      {externalOrigins.map((origin) => (
                        <li key={origin.origin}>
                          <span className="kind-badge">{origin.kind}</span> <strong>{origin.origin}</strong>
                          <p className="panel-note">Sources: {origin.sources.join(", ")}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : null}
              {view === "codeflow" ? (
                <div>
                  <div className="endpoint-controls">
                    <label>Map <select aria-label="Code Flow resource mode" value={flowMode} onChange={(e) => { setFlowMode(e.target.value as "javascript" | "resources"); setFlowSelectedResource(null); }}><option value="javascript">JavaScript (default)</option><option value="resources">All resources</option></select></label>
                    {flowMode === "resources" ? <label>Group <select aria-label="Group resource flow" value={flowGroup} onChange={(e) => setFlowGroup(e.target.value as typeof flowGroup)}><option value="none">All groups</option><option value="page">Pages</option><option value="resource">Resources</option><option value="endpoint">Endpoints</option></select></label> : null}
                    {flowMode === "resources" ? <label>Evidence filter <select aria-label="Filter Code Flow evidence" value={flowResourceFilter} onChange={(e) => setFlowResourceFilter(e.target.value)}><option value="all">All evidence</option><option value="source">Sources</option><option value="sink">Sinks</option><option value="html">HTML</option><option value="css">CSS</option><option value="js">JavaScript</option><option value="endpoint">Endpoints</option><option value="source-map source">Source-map sources</option></select></label> : null}
                    {flowMode === "resources" ? <label>Compare scan <select aria-label="Compare resource graphs with scan" value={compareSessionId} onChange={(event) => setCompareSessionId(event.target.value)}><option value="">Choose a previous scan</option>{sessions.filter((entry) => entry.dbSessionId && entry.sessionId !== session?.sessionId && entry.targetUrl === session?.targetUrl).map((entry) => <option key={entry.sessionId} value={entry.sessionId}>{new Date(entry.startedAt).toLocaleString()} · {entry.roleProfileName ?? "standard scan"}</option>)}</select></label> : null}
                    <label>Map depth <select aria-label="Code Flow map depth" value={flowDepth} onChange={(e) => setFlowDepth(Number(e.target.value))}><option value={1}>1 hop</option><option value={2}>2 hops</option><option value={3}>3 hops</option></select></label>
                    <label>Direction <select aria-label="Code Flow direction" value={flowDirection} onChange={(e) => setFlowDirection(e.target.value as "both" | "callers" | "callees")}><option value="both">Callers and callees</option><option value="callers">Callers only</option><option value="callees">Callees only</option></select></label>
                    <input
                      type="search"
                      className="endpoint-search"
                      aria-label="Filter functions or variables"
                      placeholder="Filter function, variable, or behavior (e.g. calls-api)…"
                      value={flowFilter}
                      onChange={(e) => setFlowFilter(e.target.value)}
                    />
                    <span className="panel-note">
                      {codeFlow
                        ? `${Math.min(codeFlow.functions.length, 60)} cards shown · ${codeFlow.functions.length} matched · ${codeFlow.truncated ? `at least ${codeFlow.totalFunctions} analyzed (safety cap reached)` : `${codeFlow.totalFunctions} analyzed`} · ${codeFlow.sharedVariables.length} shared state links`
                        : flowMode === "javascript" ? "No retained JavaScript bodies match this filter." : `${resourceFlow.nodes.length} resource nodes · ${resourceFlow.edges.length} evidence-labelled edges`}
                    </span>
                    <button type="button" className="button button-secondary" disabled={flowMode === "javascript" ? !focusedFlow : resourceFlow.nodes.length === 0} onClick={() => exportCodeFlow("json")}>
                      Export focus JSON
                    </button>
                    <button type="button" className="button button-secondary" disabled={flowMode === "javascript" ? !focusedFlow : resourceFlow.nodes.length === 0} onClick={() => exportCodeFlow("mmd")}>
                      Export focus Mermaid
                    </button>
                    <button type="button" className="button button-secondary" disabled={flowMode === "javascript" ? !focusedFlow : resourceFlow.nodes.length === 0} onClick={() => exportCodeFlow("svg")}>Export focus SVG</button>
                    <button type="button" className="button button-secondary" disabled={flowMode === "javascript" ? !focusedFlow : resourceFlow.nodes.length === 0} onClick={() => exportCodeFlow("bundle")}>Export evidence bundle</button>
                  </div>
                  {flowMode === "resources" && compareSessionId ? <section className="overview-metric-box"><h3>Graph changes {compareLoading ? "· loading previous scan…" : ""}</h3>{resourceFlowDiff ? <><p className="panel-note">Compared with {sessions.find((entry) => entry.sessionId === compareSessionId)?.startedAt ?? compareSessionId}. Historical source bodies are not retained, so this comparison covers stored routes, resources, relationships, and endpoints.</p><div className="architecture-columns"><div><strong>Added ({resourceFlowDiff.addedNodes.length} nodes · {resourceFlowDiff.addedEdges.length} edges)</strong><ul className="result-list">{[...resourceFlowDiff.addedNodes.map((item) => `node ${item}`), ...resourceFlowDiff.addedEdges.map((item) => `edge ${item}`)].slice(0, 100).map((item) => <li key={`added-${item}`}>{item}</li>)}</ul></div><div><strong>Removed ({resourceFlowDiff.removedNodes.length} nodes · {resourceFlowDiff.removedEdges.length} edges)</strong><ul className="result-list">{[...resourceFlowDiff.removedNodes.map((item) => `node ${item}`), ...resourceFlowDiff.removedEdges.map((item) => `edge ${item}`)].slice(0, 100).map((item) => <li key={`removed-${item}`}>{item}</li>)}</ul></div></div></> : <p className="panel-note">No stored graph evidence is available for that scan.</p>}</section> : null}
                  {flowMode === "resources" ? <section className="overview-metric-box"><h3>Resource relationship map</h3><p className="panel-note">Edges are labelled with evidence confidence. Observed links come from captured route/resource relationships; endpoint and source-map links are inferred or reconstructed.</p><div className="architecture-columns">{visibleResourceFlow.nodes.slice(0, 200).map((node) => <article key={node.id} className="architecture-node"><button type="button" className="button button-secondary" aria-pressed={flowSelectedResource === node.id} onClick={() => setFlowSelectedResource(node.id)}>{node.kind}: {node.label}</button><p className="panel-note">{node.confidence} · {node.detail}</p><p className="codeflow-source-path">{node.url}</p><div className="form-actions"><CopyButton value={`${window.location.href.split("#")[0]}#codeflow:resource:${encodeURIComponent(node.id)}:${encodeURIComponent(node.url)}`} label="Copy node link" /><button type="button" className="button button-secondary button-compact" onClick={() => setFlowSource({ id: node.id, name: node.label, sourceUrl: node.url, line: 1, exported: false, calls: [], callSites: [], inputSinkCandidates: [], inputSources: [], sinkOperations: [], calledBy: [], reads: [], writes: [], behaviors: [], preview: "" })}>View evidence context</button><EvidenceAnnotation sessionId={session?.dbSessionId} evidenceId={node.id} /></div></article>)}</div><h4>Edges ({visibleResourceFlow.edges.length})</h4><ul className="result-list">{visibleResourceFlow.edges.slice(0, 300).map((edge, i) => <li key={`${edge.from}-${edge.to}-${i}`}><button type="button" className="button button-secondary button-compact" onClick={() => setFlowSelectedResource(edge.from)}>{visibleResourceFlow.nodes.find((n) => n.id === edge.from)?.label}</button> → <button type="button" className="button button-secondary button-compact" onClick={() => setFlowSelectedResource(edge.to)}>{visibleResourceFlow.nodes.find((n) => n.id === edge.to)?.label}</button> <span className="kind-badge">{edge.label}</span> <span className="kind-badge">{edge.confidence}</span><p className="panel-note">Why: {edge.evidence}</p></li>)}</ul></section> : null}
                  {flowMode === "javascript" && focusedFlow ? (
                    <section className="overview-metric-box" aria-label="Focused code-flow map">
                      <div className="table-actions">
                        <div>
                          <strong>Call map · {focusedFlow.name}()</strong>
                          <p className="panel-note">Showing {flowDepth}-hop {flowDirection} context. Select a caller or callee to move through the map. This is a static, inferred call graph.</p>
                        </div>
                          <CopyButton value={`${window.location.href.split("#")[0]}#codeflow:function:${encodeURIComponent(focusedFlow.id)}:${encodeURIComponent(focusedFlow.sourceUrl)}#L${focusedFlow.line}`} label="Copy function link" />
                      </div>
                      {flowDepth > 1 ? <div className="codeflow-neighborhood"><h4>Expanded neighborhood ({flowNeighborhood.length})</h4><p className="panel-note">Static call links within {flowDepth} hops; click a function to refocus.</p>{flowNeighborhood.map(({ depth, fn }) => <button key={`${depth}-${fn.id}`} type="button" className="codeflow-map-node" onClick={() => setFlowFocusId(fn.id)}>{fn.name}() · {depth} hop{depth === 1 ? "" : "s"} · {fn.sourceUrl.split("/").pop()}:{fn.line}</button>)}</div> : null}
                      <div className="codeflow-map">
                        <div className="codeflow-map-column">
                          <h4>Callers →</h4>
                          {visibleCallers.length === 0 ? <p className="codeflow-map-empty">No callers detected</p> : null}
                          {visibleCallers.slice(0, 12).map((name) => {
                            const neighbor = codeFlow?.functions.find((fn) => fn.name === name);
                            return neighbor ? (
                              <button key={`caller-${neighbor.id}`} type="button" className="codeflow-map-node" aria-pressed={neighbor.id === focusedFlow.id} onClick={() => setFlowFocusId(neighbor.id)}>{name}()</button>
                            ) : <button key={`caller-${name}`} type="button" className="codeflow-map-node" onClick={() => { setFlowFocusId(null); setFlowFilter(name); }}>{name}() · expand</button>;
                          })}
                        </div>
                        <div className="codeflow-map-column">
                          <h4>Focus</h4>
                          <button type="button" className="codeflow-map-node" aria-pressed="true" onClick={() => setFlowSource(focusedFlow)}>{focusedFlow.name}() · {focusedFlow.sourceUrl.split("/").pop()}</button>
                          <button type="button" className="button button-secondary" onClick={() => setFlowSource(focusedFlow)}>View file context</button>
                        </div>
                        <div className="codeflow-map-column">
                          <h4>→ Callees</h4>
                          {visibleCallees.length === 0 ? <p className="codeflow-map-empty">No callees detected</p> : null}
                          {visibleCallees.slice(0, 12).map((name) => {
                            const neighbor = codeFlow?.functions.find((fn) => fn.name === name);
                            return neighbor ? (
                              <button key={`callee-${neighbor.id}`} type="button" className="codeflow-map-node" aria-pressed={neighbor.id === focusedFlow.id} onClick={() => setFlowFocusId(neighbor.id)}>{name}()</button>
                            ) : <button key={`callee-${name}`} type="button" className="codeflow-map-node" onClick={() => { setFlowFocusId(null); setFlowFilter(name); }}>{name}() · expand</button>;
                          })}
                        </div>
                      </div>
                    </section>
                  ) : null}
                  {flowSource ? (
                    <SourceContextDrawer
                      sourceUrl={flowSource.sourceUrl}
                      body={crawl?.bodies?.[flowSource.sourceUrl] ?? crawl?.sourceMaps?.flatMap((map) => map.sourceSnippets ?? []).find((snippet) => `${snippet.path}` === flowSource.sourceUrl || flowSource.sourceUrl.endsWith(`#${snippet.path}`))?.content ?? null}
                      targetLine={flowSource.line}
                      highlightText={flowSource.name}
                      onClose={() => setFlowSource(null)}
                      onTraceCodeFlow={(query) => setFlowFilter(query)}
                      onRefetchResource={onRefetchResource}
                    />
                  ) : null}
                  {codeFlow && codeFlow.sharedVariables.length > 0 ? (
                    <details className="advanced-section" open>
                      <summary>Shared State &amp; Variable Lineage ({codeFlow.sharedVariables.length})</summary>
                      <ul className="result-list">
                        {codeFlow.sharedVariables.slice(0, 25).map((link) => (
                          <li key={link.variable}>
                            <code>{link.variable}</code>{" "}
                            <span className="panel-note">
                              written by <strong>{link.writers.join(", ")}</strong> → read by{" "}
                              <strong>{link.readers.join(", ")}</strong>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                  {codeFlow && codeFlow.functions.length > 0 ? (
                    <div className="codeflow-grid">
                      {codeFlow.functions.slice(0, 60).map((fn) => (
                        <article key={fn.id} className="codeflow-card">
                          <h3>
                            <code>{fn.name}()</code>
                            {fn.exported ? <span className="kind-badge">export</span> : null}
                            <span className="panel-note">:{fn.line}</span>
                          </h3>
                          <p className="panel-note codeflow-source-path" title={fn.sourceUrl}>{fn.sourceUrl}</p>
                          <div className="form-actions">
                            <CopyButton value={fn.sourceUrl} label={sourceCopyLabel(fn.sourceUrl)} />
                            <button type="button" className="button button-secondary button-compact" onClick={() => { setFlowFocusId(fn.id); setFlowSource(fn); }}>
                              View file context
                            </button>
                          </div>
                          {fn.behaviors.length > 0 ? (
                            <div>
                              {fn.behaviors.map((b) => (
                                <span key={b} className="behavior-pill">
                                  {b}
                                </span>
                              ))}
                            </div>
                          ) : null}
                          {fn.calls.length > 0 ? (
                            <p className="panel-note">Static call candidates → {fn.callSites.map((site) => `${site.callee} (line ${site.line})`).join(", ")}</p>
                          ) : null}
                          {fn.calledBy.length > 0 ? (
                            <p className="panel-note">Called by ← {fn.calledBy.join(", ")}</p>
                          ) : null}
                          {fn.writes.length > 0 ? (
                            <p className="panel-note">Writes: {fn.writes.slice(0, 6).join(", ")}</p>
                          ) : null}
                          {fn.reads.length > 0 ? (
                            <p className="panel-note">Reads: {fn.reads.slice(0, 6).join(", ")}</p>
                          ) : null}
                          {fn.inputSinkCandidates.length > 0 ? (
                            <details>
                              <summary>Possible input → sink paths ({fn.inputSinkCandidates.length})</summary>
                              <p className="panel-note">Static same-function co-occurrence only. Mapper has not proven that a source value reaches the sink.</p>
                              <ul className="result-list">
                                {fn.inputSinkCandidates.map((candidate, index) => <li key={`${candidate.source}:${candidate.sink}:${index}`}><strong>{candidate.source}</strong> <code>{candidate.sourceUrl ?? fn.sourceUrl}</code> (line {candidate.sourceLine}) → <strong>{candidate.sink}</strong> <code>{candidate.sinkUrl ?? fn.sourceUrl}</code> (line {candidate.sinkLine}) <span className="kind-badge">{candidate.confidence ?? "heuristic"}</span>{candidate.path?.length && candidate.path[0] !== "same function" ? <span className="panel-note">Call path: {candidate.path.join(" → ")}. Argument/value flow is not proven.</span> : null}</li>)}
                              </ul>
                            </details>
                          ) : null}
                          {onSendToAi ? (
                            <button
                              type="button"
                              className="button button-compact button-secondary"
                              style={{ marginTop: "0.35rem" }}
                              onClick={() =>
                                onSendToAi({
                                  id: `codeflow:${fn.id}`,
                                  kind: "codeflow",
                                  title: `Function ${fn.name}()`,
                                  content: [
                                    `Function: ${fn.name}() at ${fn.sourceUrl}:${fn.line}`,
                                    fn.behaviors.length > 0 ? `Behaviors: ${fn.behaviors.join(", ")}` : "",
                                    fn.calls.length > 0 ? `Calls: ${fn.calls.join(", ")}` : "",
                                    fn.calledBy.length > 0 ? `Called by: ${fn.calledBy.join(", ")}` : "",
                                    fn.writes.length > 0 ? `Writes: ${fn.writes.join(", ")}` : "",
                                    fn.reads.length > 0 ? `Reads: ${fn.reads.join(", ")}` : "",
                                    `Preview: ${fn.preview}`,
                                  ]
                                    .filter(Boolean)
                                    .join("\n"),
                                })
                              }
                            >
                              Send to AI
                            </button>
                          ) : null}
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className="empty-state">No JS functions matched this filter. Try a function name, source-file name, or behavior tag; clear the filter to see all extracted functions.</p>
                  )}
                </div>
              ) : null}
              {view === "architecture" ? (
                <section className="architecture-map" aria-label="Route, resource, endpoint, component and finding evidence map">
                  <p className="panel-note">Relationships are derived from captured crawl evidence. Inferred endpoints and recovered source-map files are labelled accordingly.</p>
                  <div className="endpoint-controls"><label>Evidence type <select aria-label="Architecture map evidence type" value={architectureKind} onChange={(event) => setArchitectureKind(event.target.value)}><option value="all">All types</option>{["route", "resource", "endpoint", "component", "finding", "technology", "source"].map((kind) => <option key={kind} value={kind}>{kind}</option>)}</select></label><label>Confidence <select aria-label="Architecture map confidence" value={architectureConfidence} onChange={(event) => setArchitectureConfidence(event.target.value)}><option value="all">All confidence</option>{CONFIDENCES.map((confidence) => <option key={confidence} value={confidence}>{confidence}</option>)}</select></label><button type="button" className="button button-secondary" onClick={() => downloadFile(`mapper-architecture-${session?.sessionId ?? "current"}.json`, [JSON.stringify(visibleArchitecture, null, 2)], "application/json")}>Export map JSON</button><button type="button" className="button button-secondary" onClick={() => { const ids = new Map(visibleArchitecture.nodes.map((node, i) => [node.id, `n${i}`])); const lines = ["flowchart LR", ...visibleArchitecture.nodes.map((node) => `  ${ids.get(node.id)}[\"${node.title.replace(/[\"\\]/g, "_")} · ${node.confidence}\"]`), ...visibleArchitecture.edges.map((edge) => `  ${ids.get(edge.from)} --> ${ids.get(edge.to)}`)]; downloadFile(`mapper-architecture-${session?.sessionId ?? "current"}.mmd`, [`${lines.join("\n")}\n`], "text/plain"); }}>Export Mermaid</button></div>
                  {visibleArchitecture.nodes.length === 0 ? <p className="empty-state">No evidence records match these filters for this session.</p> : (
                    <div className="architecture-columns">
                      {(["route", "resource", "endpoint", "component", "finding", "technology", "source"] as const).map((kind) => {
                        const records = visibleArchitecture.nodes.filter((record) => record.kind === kind);
                        return <section className="page-component-card" key={kind}><h3>{kind[0].toUpperCase() + kind.slice(1)} ({records.length})</h3>
                          {records.slice(0, 80).map((record) => <article className="architecture-node" key={record.id}><strong>{record.title}</strong><p className="panel-note">{record.confidence} · {record.source ?? "source unavailable"}</p>{record.detail ? <p className="panel-note">{record.detail}</p> : null}<EvidenceAnnotation sessionId={session?.dbSessionId} evidenceId={record.id} /></article>)}
                          {records.length > 80 ? <p className="panel-note">Showing 80 of {records.length}; exports include all matching records.</p> : null}
                        </section>;
                      })}
                    </div>
                  )}
                  <p className="panel-note">{visibleArchitecture.edges.length} evidence-linked relationships shown. Edges are emitted only when both source and target records are present.</p>
                  {visibleArchitecture.edges.length > 0 ? <section className="architecture-links"><h3>Relationships</h3><ul className="result-list">{visibleArchitecture.edges.slice(0, 150).map((edge) => { const from = visibleArchitecture.nodes.find((node) => node.id === edge.from); const to = visibleArchitecture.nodes.find((node) => node.id === edge.to); return <li key={`${edge.from}->${edge.to}`}><strong>{from?.title ?? edge.from}</strong> → <strong>{to?.title ?? edge.to}</strong> <span className="kind-badge">{edge.kind}</span> <span className={`confidence-badge confidence-${edge.confidence}`}>{edge.confidence}</span></li>; })}</ul>{visibleArchitecture.edges.length > 150 ? <p className="panel-note">Showing 150 of {visibleArchitecture.edges.length} relationships. JSON/Mermaid exports include every match.</p> : null}</section> : null}
                </section>
              ) : null}
            </div>

            <aside className="structure-detail" aria-label="Selected route">
              <h2>Selected route</h2>
              {chosen === null ? (
                <p className="panel-note">Select a node to open its reconstruction.</p>
              ) : (
                <>
                  <p className="route-detail-path" title={chosen.path}>
                    {chosen.path}
                  </p>
                  <p>
                    Kind: <span className={`kind-badge kind-${chosen.kind}`}>{KIND_LABELS[chosen.kind]}</span>
                  </p>
                  {chosen.matched ? (
                    <p>
                      Source: <span className={`source-badge source-${chosen.source}`}>{SOURCE_LABELS[chosen.source]}</span>
                    </p>
                  ) : (
                    <p className="panel-note">A path prefix from a deeper route, not a discovered route itself.</p>
                  )}
                  <p>
                    Confidence: <strong>{chosen.confidence}</strong>
                    {selectedStatus !== null ? ` · HTTP ${selectedStatus}` : ""}
                  </p>
                  <p>{chosen.observed ? "Observed directly." : "Inferred from evidence. Mapper does not claim it was visited."}</p>
                  {selectedRelationships.outgoing.length > 0 || selectedRelationships.incoming.length > 0 ? (
                    <div className="rendering-note">
                      <p>
                        Relationships: {selectedRelationships.incoming.length} incoming ·{" "}
                        {selectedRelationships.outgoing.length} outgoing
                      </p>
                      <ul className="result-list">
                        {selectedRelationships.outgoing.slice(0, 8).map((rel, idx) => (
                          <li key={`out-${idx}`}>
                            → {rel.toRef} ({rel.kind})
                          </li>
                        ))}
                        {selectedRelationships.incoming.slice(0, 8).map((rel, idx) => (
                          <li key={`in-${idx}`}>
                            ← {rel.fromRef} ({rel.kind})
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {selectedRendering === null ? (
                    <p className="panel-note">Rendering: not estimated for this route (it was not fetched).</p>
                  ) : (
                    <div className="rendering-note">
                      <p>
                        Rendering: <strong>{RENDERING_LABELS[selectedRendering.model]}</strong>{" "}
                        ({selectedRendering.confidence})
                      </p>
                      <ul className="result-list">
                        {selectedRendering.evidence.map((line, index) => (
                          <li key={index}>{line}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <button type="button" className="button button-secondary" onClick={() => handleSelect(chosen)}>
                    Open reconstruction
                  </button>
                </>
              )}
            </aside>
          </div>
        </>
      ) : null}
    </section>
  );
}
