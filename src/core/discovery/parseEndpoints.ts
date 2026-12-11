/**
 * API endpoint & form action extraction (Section 1 & 5.1).
 *
 * Heuristic extraction of API routes, GraphQL endpoints, WebSocket URLs, and
 * HTML form endpoints from HTML and JavaScript sources.
 */

export interface DiscoveredEndpoint {
  url: string;
  method: string;
  kind: "api" | "graphql" | "form" | "websocket";
  sourceUrl: string;
  evidence: string;
}

export interface EndpointInput {
  js?: string;
  forms?: ReadonlyArray<{ action: string; method: string }>;
  sourceUrl: string;
}

function addEndpoint(
  list: DiscoveredEndpoint[],
  seen: Set<string>,
  entry: DiscoveredEndpoint,
): void {
  const key = `${entry.kind}|${entry.method.toUpperCase()}|${entry.url}`;
  if (seen.has(key)) return;
  seen.add(key);
  list.push(entry);
}

export function extractApiEndpoints(input: EndpointInput): DiscoveredEndpoint[] {
  const endpoints: DiscoveredEndpoint[] = [];
  const seen = new Set<string>();

  for (const form of input.forms ?? []) {
    const action = form.action.trim();
    if (action === "") continue;
    addEndpoint(endpoints, seen, {
      url: action,
      method: (form.method || "GET").toUpperCase(),
      kind: "form",
      sourceUrl: input.sourceUrl,
      evidence: `<form action="${action}" method="${form.method || "GET"}">`,
    });
  }

  const js = input.js ?? "";
  if (js === "") return endpoints;

  // fetch("/api/...", { method: "POST" }) or fetch("...")
  const fetchRegex = /\bfetch\(\s*["'`]([^"'`\s]+)["'`](?:\s*,\s*\{[^}]*\bmethod\s*:\s*["'`]([A-Za-z]+)["'`][^}]*\})?/gi;
  for (const match of js.matchAll(fetchRegex)) {
    const target = match[1];
    const method = (match[2] ?? "GET").toUpperCase();
    const kind = /graphql/i.test(target) ? "graphql" : "api";
    addEndpoint(endpoints, seen, {
      url: target,
      method,
      kind,
      sourceUrl: input.sourceUrl,
      evidence: `fetch("${target}")`,
    });
  }

  // axios.get/post/put/delete/patch("...")
  const axiosRegex = /\baxios\.(get|post|put|delete|patch)\(\s*["'`]([^"'`\s]+)["'`]/gi;
  for (const match of js.matchAll(axiosRegex)) {
    const method = match[1].toUpperCase();
    const target = match[2];
    const kind = /graphql/i.test(target) ? "graphql" : "api";
    addEndpoint(endpoints, seen, {
      url: target,
      method,
      kind,
      sourceUrl: input.sourceUrl,
      evidence: `axios.${match[1].toLowerCase()}("${target}")`,
    });
  }

  // new WebSocket("ws://..." or "wss://...")
  const wsRegex = /new\s+WebSocket\(\s*["'`](wss?:\/\/[^"'`\s]+)["'`]/gi;
  for (const match of js.matchAll(wsRegex)) {
    addEndpoint(endpoints, seen, {
      url: match[1],
      method: "WS",
      kind: "websocket",
      sourceUrl: input.sourceUrl,
      evidence: `new WebSocket("${match[1]}")`,
    });
  }

  // Quoted API or GraphQL paths such as "/api/users", "/v1/auth/login", "/graphql"
  const apiPathRegex = /["'`](\/(?:api|graphql|v\d+)(?:\/[A-Za-z0-9_\-.:{}]*)*)["'`]/gi;
  for (const match of js.matchAll(apiPathRegex)) {
    const target = match[1];
    const kind = /graphql/i.test(target) ? "graphql" : "api";
    addEndpoint(endpoints, seen, {
      url: target,
      method: kind === "graphql" ? "POST" : "UNKNOWN",
      kind,
      sourceUrl: input.sourceUrl,
      evidence: `JS string "${target}"`,
    });
  }

  return endpoints;
}
