/**
 * Static JavaScript code-flow and data-flow tracer.
 *
 * Pure-TypeScript analyzer that extracts functions, call edges, behavioral
 * tags, and shared variable writer->reader lineage from fetched JS bundles
 * without needing external AST dependencies.
 */

import type { DiscoveredFinding } from "../discovery/crawler.ts";
import type { DiscoveredEndpoint } from "../discovery/parseEndpoints.ts";
import type { UnpackedSourceMap } from "../discovery/parseSourceMap.ts";

export type BehaviorTag =
  | "reads-input"
  | "calls-api"
  | "reads-storage"
  | "writes-storage"
  | "mutates-dom"
  | "checks-authz"
  | "navigates";

export interface FunctionNode {
  id: string;
  name: string;
  sourceUrl: string;
  line: number;
  exported: boolean;
  calls: string[];
  callSites: Array<{ callee: string; line: number }>;
  inputSinkCandidates: InputSinkCandidate[];
  inputSources: string[];
  sinkOperations: string[];
  calledBy: string[];
  reads: string[];
  writes: string[];
  behaviors: BehaviorTag[];
  preview: string;
}

export interface DataFlowLink {
  variable: string;
  writers: string[];
  readers: string[];
}

export interface InputSinkCandidate {
  source: string;
  sink: string;
  sourceLine: number;
  sinkLine: number;
  sourceUrl?: string;
  sinkUrl?: string;
  path?: string[];
  confidence?: "same-function-pattern" | "call-edge-candidate";
}

export interface CodeFlowGraph {
  functions: FunctionNode[];
  sharedVariables: DataFlowLink[];
  totalFunctions: number;
  /** True when the analyzer hit MAX_FUNCTIONS; more functions may be present. */
  truncated: boolean;
}

export interface SourceMapFileInventory {
  sourceMapUrl: string;
  filePath: string;
  exports: string[];
  findingCount: number;
  endpointCount: number;
}

const MAX_FUNCTIONS = 200;

const RESERVED_NAMES = new Set([
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "return",
  "function",
  "class",
  "constructor",
  "super",
  "new",
  "typeof",
  "delete",
  "void",
  "await",
  "async",
  "yield",
  "true",
  "false",
  "null",
  "undefined",
  "this",
  "window",
  "document",
  "console",
  "Object",
  "Array",
  "String",
  "Number",
  "Boolean",
  "Promise",
  "Math",
  "JSON",
  "Date",
  "Error",
  "RegExp",
  "Map",
  "Set",
]);

function isJsUrl(url: string, body: string): boolean {
  if (/\.css(?:[?#]|$)/i.test(url)) return false;
  if (/\.(?:js|mjs|cjs|jsx|ts|tsx)(?:[?#]|$)/i.test(url)) return true;
  if (/^\s*<(?:!doctype|html|head|body|svg)\b/i.test(body)) return false;
  return /\b(?:function|const|let|var|export|=>)\b/.test(body);
}

function lineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function extractBalancedBlock(text: string, openBraceIndex: number): string {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;
  const limit = Math.min(text.length, openBraceIndex + 16_000);

  for (let i = openBraceIndex; i < limit; i += 1) {
    const ch = text[i] as string;
    if (inSingle || inDouble || inTemplate) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (inSingle && ch === "'") {
        inSingle = false;
      } else if (inDouble && ch === '"') {
        inDouble = false;
      } else if (inTemplate && ch === "`") {
        inTemplate = false;
      }
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === "`") inTemplate = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(openBraceIndex, i + 1);
    }
  }
  return text.slice(openBraceIndex, limit);
}

function detectBehaviors(fnBody: string): BehaviorTag[] {
  const tags: BehaviorTag[] = [];
  if (/\b(?:fetch|axios|XMLHttpRequest|sendBeacon)\s*\(|\/api\//i.test(fnBody)) {
    tags.push("calls-api");
  }
  if (/\.(?:value|files|checked)\b|\b(?:FormData|URLSearchParams|req\.query|req\.body)\b/.test(fnBody)) {
    tags.push("reads-input");
  }
  if (/\b(?:localStorage|sessionStorage)\.getItem\b|\bdocument\.cookie\b/.test(fnBody)) {
    tags.push("reads-storage");
  }
  if (/\b(?:localStorage|sessionStorage)\.setItem\b/.test(fnBody)) {
    tags.push("writes-storage");
  }
  if (/\b(?:innerHTML|outerHTML|appendChild|insertAdjacentHTML|querySelector|createElement|classList)\b/.test(fnBody)) {
    tags.push("mutates-dom");
  }
  if (/\b(?:isAdmin|hasRole|permission|authorized|authToken|accessToken|role\s*===|role\s*!==)\b/i.test(fnBody)) {
    tags.push("checks-authz");
  }
  if (/\b(?:location\.href|location\.assign|location\.replace|history\.pushState|router\.push|navigate\()\b/.test(fnBody)) {
    tags.push("navigates");
  }
  return tags;
}

function inputMarkers(fnBody: string): { sources: Array<{ name: string; index: number }>; sinks: Array<{ name: string; index: number }> } {
  const sources: Array<{ name: string; index: number }> = [];
  const sinks: Array<{ name: string; index: number }> = [];
  const sourceRules: Array<[string, RegExp]> = [
    ["URL/search input", /\b(?:location\.(?:search|hash)|URLSearchParams)\b/g],
    ["DOM input value", /\.(?:value|files|checked)\b/g],
    ["referrer", /\bdocument\.referrer\b/g],
    ["cookie read", /\bdocument\.cookie\b/g],
    ["browser storage read", /\b(?:localStorage|sessionStorage)\.getItem\s*\(/g],
    ["message event data", /\bevent\.data\b/g],
  ];
  const sinkRules: Array<[string, RegExp]> = [
    ["HTML insertion", /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/g],
    ["dynamic code evaluation", /\b(?:eval\s*\(|new\s+Function\s*\()/g],
    ["navigation destination", /\b(?:location\.href|location\.assign\s*\(|location\.replace\s*\()/g],
    ["network request", /\b(?:fetch|XMLHttpRequest|sendBeacon)\s*\(/g],
  ];
  for (const [name, pattern] of sourceRules) for (const match of fnBody.matchAll(pattern)) sources.push({ name, index: match.index ?? 0 });
  for (const [name, pattern] of sinkRules) for (const match of fnBody.matchAll(pattern)) sinks.push({ name, index: match.index ?? 0 });
  return { sources, sinks };
}

function detectInputSinkCandidates(fnBody: string, functionLine: number, sourceUrl: string): InputSinkCandidate[] {
  const { sources, sinks } = inputMarkers(fnBody);
  const candidates: InputSinkCandidate[] = [];
  for (const source of sources) {
    for (const sink of sinks) {
      if (candidates.length >= 12) return candidates;
      candidates.push({
        source: source.name,
        sink: sink.name,
        sourceLine: functionLine + lineNumberAt(fnBody, source.index) - 1,
        sinkLine: functionLine + lineNumberAt(fnBody, sink.index) - 1,
        sourceUrl,
        sinkUrl: sourceUrl,
        path: ["same function"],
        confidence: "same-function-pattern",
      });
    }
  }
  return candidates;
}

interface RawFunction {
  id: string;
  name: string;
  sourceUrl: string;
  line: number;
  exported: boolean;
  body: string;
}

function extractFunctionsFromSource(sourceUrl: string, code: string): RawFunction[] {
  const found: RawFunction[] = [];
  const seen = new Set<string>();

  const patterns: RegExp[] = [
    /(export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\([^)]*\)\s*\{/g,
    /(export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?\([^)]*\)\s*=>\s*\{/g,
    /(export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?function(?:\s+[A-Za-z_$][A-Za-z0-9_$]*)?\s*\([^)]*\)\s*\{/g,
  ];

  for (const regex of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(code)) !== null) {
      const exported = Boolean(match[1]);
      const name = match[2] ?? "";
      if (!name || name.length < 2 || RESERVED_NAMES.has(name)) continue;
      const line = lineNumberAt(code, match.index);
      const id = `${name}@${line}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const openIdx = code.indexOf("{", match.index + match[0].length - 1);
      if (openIdx === -1) continue;
      const body = extractBalancedBlock(code, openIdx);
      found.push({ id, name, sourceUrl, line, exported, body });
      if (found.length >= MAX_FUNCTIONS) return found;
    }
  }

  return found;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function traceCodeFlow(bodies: Record<string, string>, focusQuery?: string): CodeFlowGraph {
  const rawFunctions: RawFunction[] = [];
  for (const [url, body] of Object.entries(bodies)) {
    if (!body || !isJsUrl(url, body)) continue;
    const fns = extractFunctionsFromSource(url, body);
    for (const fn of fns) {
      rawFunctions.push(fn);
      if (rawFunctions.length >= MAX_FUNCTIONS) break;
    }
    if (rawFunctions.length >= MAX_FUNCTIONS) break;
  }

  const allNames = new Set(rawFunctions.map((f) => f.name));
  const candidateStateVars = new Map<string, { writers: Set<string>; readers: Set<string> }>();

  // Identify identifiers that are assigned inside functions (excluding trivial loop vars).
  const writeRegex = /\b([A-Za-z_$][A-Za-z0-9_$]{2,})\s*(?:=(?!=)|\+=|-=)/g;
  const setStateRegex = /\bset([A-Z][A-Za-z0-9_$]+)\s*\(/g;

  const nodes: FunctionNode[] = rawFunctions.map((fn) => {
    const inner = fn.body.slice(1, -1);
    const calls = new Set<string>();
    const callSites: Array<{ callee: string; line: number }> = [];
    const writes = new Set<string>();
    const reads = new Set<string>();

    // Collect callee matches against known functions.
    for (const match of inner.matchAll(/\b([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g)) {
      const callee = match[1] ?? "";
      if (callee && callee !== fn.name && allNames.has(callee)) {
        calls.add(callee);
        callSites.push({ callee, line: fn.line + lineNumberAt(inner, match.index) - 1 });
      }
    }

    // Local declarations inside this function shouldn't be treated as shared state.
    const locals = new Set<string>();
    for (const decl of inner.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)) {
      if (decl[1]) locals.add(decl[1]);
    }

    // Collect writes to non-local identifiers and React setX() setters.
    let m: RegExpExecArray | null;
    writeRegex.lastIndex = 0;
    while ((m = writeRegex.exec(inner)) !== null) {
      const ident = m[1] ?? "";
      if (!ident || RESERVED_NAMES.has(ident) || locals.has(ident) || allNames.has(ident)) continue;
      // Ignore property writes like obj.prop = ...
      const prev = inner[m.index - 1] ?? "";
      if (prev === ".") continue;
      writes.add(ident);
      const entry = candidateStateVars.get(ident) ?? { writers: new Set(), readers: new Set() };
      entry.writers.add(fn.name);
      candidateStateVars.set(ident, entry);
    }

    setStateRegex.lastIndex = 0;
    while ((m = setStateRegex.exec(inner)) !== null) {
      const raw = m[1] ?? "";
      if (!raw) continue;
      const ident = raw[0].toLowerCase() + raw.slice(1);
      writes.add(ident);
      const entry = candidateStateVars.get(ident) ?? { writers: new Set(), readers: new Set() };
      entry.writers.add(fn.name);
      candidateStateVars.set(ident, entry);
    }

    return {
      id: `${fn.sourceUrl}#${fn.id}`,
      name: fn.name,
      sourceUrl: fn.sourceUrl,
      line: fn.line,
      exported: fn.exported,
      calls: [...calls],
      callSites,
      inputSinkCandidates: detectInputSinkCandidates(inner, fn.line, fn.sourceUrl),
      inputSources: inputMarkers(inner).sources.map((source) => source.name),
      sinkOperations: inputMarkers(inner).sinks.map((sink) => sink.name),
      calledBy: [],
      reads: [...reads],
      writes: [...writes],
      behaviors: detectBehaviors(inner),
      preview: inner.replace(/\s+/g, " ").trim().slice(0, 140),
    };
  });

  // Second pass: resolve reads of any tracked written variable.
  for (let i = 0; i < rawFunctions.length; i += 1) {
    const inner = rawFunctions[i].body.slice(1, -1);
    const node = nodes[i];
    for (const [varName, tracking] of candidateStateVars) {
      const re = new RegExp(`(?<![.\\w$])${escapeRegExp(varName)}(?![\\w$])`);
      if (re.test(inner)) {
        const isOnlyWritten = tracking.writers.has(node.name) && !new RegExp(`(?<![.\\w$])${escapeRegExp(varName)}(?!\\s*(?:=(?!=)|\\+=|-=))(?![\\w$])`).test(inner);
        if (!isOnlyWritten) {
          tracking.readers.add(node.name);
          if (!node.reads.includes(varName)) node.reads.push(varName);
        }
      }
    }
  }

  // Cross-function call-edge candidates: a function with a recognized input
  // source calls a function containing a recognized sink. This is deliberately
  // labelled as a candidate because the analyzer does not prove argument flow.
  const firstByName = new Map<string, FunctionNode>();
  for (const node of nodes) if (!firstByName.has(node.name)) firstByName.set(node.name, node);
  for (const caller of nodes) {
    if (caller.inputSources.length === 0) continue;
    for (const calleeName of caller.calls) {
      const callee = firstByName.get(calleeName);
      const sink = callee?.sinkOperations[0];
      if (!callee || !sink) continue;
      if (caller.inputSinkCandidates.some((candidate) => candidate.confidence === "call-edge-candidate" && candidate.sinkUrl === callee.sourceUrl && candidate.sink === sink)) continue;
      caller.inputSinkCandidates.push({
        source: caller.inputSources[0]!, sink,
        sourceLine: caller.line, sinkLine: callee.line,
        sourceUrl: caller.sourceUrl, sinkUrl: callee.sourceUrl,
        path: [caller.name, callee.name], confidence: "call-edge-candidate",
      });
    }
  }

  // Build inverse calledBy edges.
  const byName = new Map<string, FunctionNode[]>();
  for (const node of nodes) {
    const list = byName.get(node.name) ?? [];
    list.push(node);
    byName.set(node.name, list);
  }
  for (const node of nodes) {
    for (const callee of node.calls) {
      for (const target of byName.get(callee) ?? []) {
        if (!target.calledBy.includes(node.name)) {
          target.calledBy.push(node.name);
        }
      }
    }
  }

  const sharedVariables: DataFlowLink[] = [];
  for (const [variable, tracking] of candidateStateVars) {
    const writers = [...tracking.writers].sort();
    const readers = [...tracking.readers].sort();
    if (writers.length > 0 && readers.length > 0 && writers.length + readers.length >= 2) {
      sharedVariables.push({ variable, writers, readers });
    }
  }
  sharedVariables.sort((a, b) => b.writers.length + b.readers.length - (a.writers.length + a.readers.length));

  const query = (focusQuery ?? "").trim().toLowerCase();
  if (!query) {
    return {
      functions: nodes,
      sharedVariables: sharedVariables.slice(0, 60),
      totalFunctions: nodes.length,
      truncated: rawFunctions.length >= MAX_FUNCTIONS,
    };
  }

  const direct = new Set<string>();
  for (const n of nodes) {
    if (
      n.name.toLowerCase().includes(query) ||
      n.sourceUrl.toLowerCase().includes(query) ||
      n.behaviors.some((b) => b.includes(query)) ||
      (query.includes("sink") && n.inputSinkCandidates.length > 0) ||
      n.inputSinkCandidates.some((candidate) => `${candidate.source} ${candidate.sink}`.toLowerCase().includes(query)) ||
      n.reads.some((r) => r.toLowerCase().includes(query)) ||
      n.writes.some((w) => w.toLowerCase().includes(query))
    ) {
      direct.add(n.name);
      for (const c of n.calls) direct.add(c);
      for (const c of n.calledBy) direct.add(c);
    }
  }

  return {
    functions: nodes.filter((n) => direct.has(n.name)),
    sharedVariables: sharedVariables.filter(
      (v) =>
        v.variable.toLowerCase().includes(query) ||
        v.writers.some((w) => direct.has(w)) ||
        v.readers.some((r) => direct.has(r)),
    ),
    totalFunctions: nodes.length,
    truncated: rawFunctions.length >= MAX_FUNCTIONS,
  };
}

export function summariseSourceMapInventory(
  sourceMaps: readonly UnpackedSourceMap[],
  findings: readonly DiscoveredFinding[],
  endpoints: readonly DiscoveredEndpoint[],
): SourceMapFileInventory[] {
  const rows: SourceMapFileInventory[] = [];
  for (const sm of sourceMaps) {
    const snippets = sm.sourceSnippets ?? [];
    for (const filePath of sm.sources) {
      const snippet = snippets.find((s) => s.path === filePath);
      const exports: string[] = [];
      if (snippet) {
        const expRegex = /export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
        let m: RegExpExecArray | null;
        while ((m = expRegex.exec(snippet.content)) !== null) {
          if (m[1] && !exports.includes(m[1])) exports.push(m[1]);
        }
      }
      const findingCount = findings.filter(
        (f) => f.sourceUrl && f.sourceUrl.includes(filePath),
      ).length;
      const endpointCount = endpoints.filter(
        (e) => e.sourceUrl && e.sourceUrl.includes(filePath),
      ).length;
      rows.push({
        sourceMapUrl: sm.mapUrl,
        filePath,
        exports: exports.slice(0, 20),
        findingCount,
        endpointCount,
      });
    }
  }
  return rows;
}
