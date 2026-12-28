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
  parameters?: Array<{ name: string; location: "path" | "query" | "form"; confidence: "inferred" }>;
  requestBody?: { contentType: string; fields: string[]; confidence: "inferred" };
  formBehavior?: {
    enctype: string;
    target: string;
    noValidate: boolean;
    fields: Array<{ name: string; type: string; required: boolean; autocomplete: string | null; pattern: string | null; minLength: number | null; maxLength: number | null }>;
    confidence: "observed";
  };
}

export interface EndpointInput {
  js?: string;
  forms?: ReadonlyArray<{
    action: string;
    method: string;
    fields?: string[];
    fieldDetails?: NonNullable<DiscoveredEndpoint["formBehavior"]>["fields"];
    enctype?: string;
    target?: string;
    noValidate?: boolean;
  }>;
  sourceUrl: string;
}

function addEndpoint(
  list: DiscoveredEndpoint[],
  seen: Set<string>,
  entry: DiscoveredEndpoint,
): void {
  const key = `${entry.kind}|${entry.method.toUpperCase()}|${entry.url}`;
  if (seen.has(key)) {
    const existing = list.find((candidate) => `${candidate.kind}|${candidate.method.toUpperCase()}|${candidate.url}` === key);
    if (existing) {
      existing.parameters = mergeParameters(existing.parameters, entry.parameters);
      if (!existing.requestBody && entry.requestBody) existing.requestBody = entry.requestBody;
      if (existing.formBehavior && entry.formBehavior) {
        const fields = [...existing.formBehavior.fields];
        for (const field of entry.formBehavior.fields) if (!fields.some((item) => item.name === field.name && item.type === field.type)) fields.push(field);
        existing.formBehavior = { ...existing.formBehavior, fields: fields.slice(0, 200), noValidate: existing.formBehavior.noValidate || entry.formBehavior.noValidate };
      } else if (entry.formBehavior) existing.formBehavior = entry.formBehavior;
    }
    return;
  }
  seen.add(key);
  list.push(entry);
}

function mergeParameters(
  first: DiscoveredEndpoint["parameters"],
  second: DiscoveredEndpoint["parameters"],
): DiscoveredEndpoint["parameters"] {
  const result = [...(first ?? [])];
  for (const parameter of second ?? []) if (!result.some((entry) => entry.name === parameter.name && entry.location === parameter.location)) result.push(parameter);
  return result.length > 0 ? result : undefined;
}

function inferParameters(url: string, formFields: readonly string[] = []): DiscoveredEndpoint["parameters"] {
  const parameters: NonNullable<DiscoveredEndpoint["parameters"]> = [];
  const add = (name: string, location: "path" | "query" | "form") => {
    if (name && !parameters.some((parameter) => parameter.name === name && parameter.location === location)) parameters.push({ name, location, confidence: "inferred" });
  };
  for (const match of url.matchAll(/(?:^|[/])[:{]([A-Za-z_$][\w$-]*)\}?/g)) add(match[1] ?? "", "path");
  for (const match of url.matchAll(/[?&]([A-Za-z_$][\w$.-]*)(?:=[^&#]*)?/g)) add(match[1] ?? "", "query");
  for (const field of formFields) add(field, "form");
  return parameters.length > 0 ? parameters : undefined;
}

function inferRequestBody(js: string, index: number): DiscoveredEndpoint["requestBody"] {
  const snippet = js.slice(index, index + 900);
  const body = /\bbody\s*:\s*(?:JSON\.stringify\s*\(\s*)?\{([^}]{0,700})\}/i.exec(snippet)?.[1]
    ?? /\baxios\.(?:post|put|patch)\s*\(\s*["'`][^"'`]+["'`]\s*,\s*\{([^}]{0,700})\}/i.exec(snippet)?.[1];
  if (body === undefined) return undefined;
  const fields = [...new Set([...body.matchAll(/(?:^|[,\n])\s*(?:["']([A-Za-z_$][\w$.-]*)["']|([A-Za-z_$][\w$.-]*))\s*:/g)].map((match) => match[1] ?? match[2] ?? "").filter(Boolean))].slice(0, 40);
  const contentType = /FormData\s*\(/.test(snippet) ? "multipart/form-data (inferred)" : /application\/json|JSON\.stringify/.test(snippet) ? "application/json (inferred)" : "unknown (inferred)";
  return { contentType, fields, confidence: "inferred" };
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
      parameters: inferParameters(action, form.fields ?? []),
      formBehavior: {
        enctype: form.enctype ?? "application/x-www-form-urlencoded",
        target: form.target ?? "_self",
        noValidate: form.noValidate ?? false,
        fields: (form.fieldDetails ?? []).slice(0, 200),
        confidence: "observed",
      },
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
      parameters: inferParameters(target),
      requestBody: inferRequestBody(js, match.index ?? 0),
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
      parameters: inferParameters(target),
      requestBody: inferRequestBody(js, match.index ?? 0),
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
      parameters: inferParameters(match[1]),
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
      parameters: inferParameters(target),
    });
  }

  return endpoints;
}
