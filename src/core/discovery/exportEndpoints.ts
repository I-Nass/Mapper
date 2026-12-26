import type { DiscoveredEndpoint } from "./parseEndpoints.ts";
import type { VulnerabilityIndicator } from "../analysis/vulnIndicators.ts";

function resolveEndpointUrl(baseUrl: string, ref: string): string {
  try {
    return new URL(ref, baseUrl).toString();
  } catch {
    return ref;
  }
}

function pathOfEndpoint(baseUrl: string, ref: string): string {
  try {
    const u = new URL(ref, baseUrl);
    return u.pathname || "/";
  } catch {
    return ref.startsWith("/") ? ref : `/${ref}`;
  }
}

/** Export discovered endpoints as an OpenAPI 3.0.3 JSON skeleton. */
export function exportEndpointsOpenApi(baseUrl: string, endpoints: readonly DiscoveredEndpoint[]): string {
  let origin = baseUrl;
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    // Keep raw baseUrl.
  }

  const paths: Record<string, Record<string, unknown>> = {};
  for (const ep of endpoints) {
    if (ep.kind === "websocket") continue;
    const p = pathOfEndpoint(baseUrl, ep.url);
    const method = (ep.method === "UNKNOWN" ? "get" : ep.method).toLowerCase();
    paths[p] ??= {};
    paths[p][method] = {
      summary: `${ep.kind.toUpperCase()} endpoint (${ep.evidence})`,
      ...(ep.parameters?.filter((parameter) => parameter.location === "path" || parameter.location === "query").length ? {
        parameters: ep.parameters.filter((parameter) => parameter.location === "path" || parameter.location === "query").map((parameter) => ({
          name: parameter.name,
          in: parameter.location,
          required: parameter.location === "path",
          description: "Inferred parameter name; verify against an authorized request.",
          schema: { type: "string" },
        })),
      } : {}),
      ...(ep.requestBody ? {
        requestBody: {
          required: false,
          description: "Inferred from captured source text; request values and a complete schema were not observed.",
          content: {
            [ep.requestBody.contentType.startsWith("multipart/form-data") ? "multipart/form-data" : "application/json"]: {
              schema: { type: "object", properties: Object.fromEntries(ep.requestBody.fields.map((name) => [name, { type: "string" }])) },
            },
          },
        },
      } : {}),
      responses: {
        "200": { description: "Observed or inferred response" },
      },
    };
  }

  return JSON.stringify(
    {
      openapi: "3.0.3",
      info: {
        title: "Mapper Discovered Endpoints",
        version: "0.3.0",
      },
      servers: [{ url: origin }],
      paths,
    },
    null,
    2,
  );
}

/** Export endpoints as a Burp Suite / OWASP ZAP-ready method + URL list. */
export function exportEndpointsBurpZap(baseUrl: string, endpoints: readonly DiscoveredEndpoint[]): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const ep of endpoints) {
    const abs = resolveEndpointUrl(baseUrl, ep.url);
    const line = `${ep.method} ${abs}`;
    if (!seen.has(line)) {
      seen.add(line);
      lines.push(line);
    }
  }
  return lines.join("\n");
}

function verificationNotesFor(ep: DiscoveredEndpoint, indicators: readonly VulnerabilityIndicator[]): string {
  const matching = indicators.filter((ind) => ind.evidence.includes(ep.url));
  const lines = [`Source: ${ep.sourceUrl}`, `Evidence: ${ep.evidence}`];
  for (const ind of matching) {
    lines.push(`[${ind.cwe} / ${ind.confidence}] ${ind.title} — Verify: ${ind.remediation}`);
  }
  return lines.join("\n");
}

/** Export endpoints as a clean Postman Collection v2.1 JSON (parameterized, no exploit payloads). */
export function exportEndpointsPostman(
  baseUrl: string,
  endpoints: readonly DiscoveredEndpoint[],
  indicators: readonly VulnerabilityIndicator[] = [],
): string {
  let origin = baseUrl;
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    // Keep raw baseUrl.
  }

  const folders = new Map<string, unknown[]>();
  for (const ep of endpoints) {
    if (ep.kind === "websocket") continue;
    const p = pathOfEndpoint(baseUrl, ep.url);
    const segments = p.split("/").filter(Boolean);
    const folderName = segments.length > 0 ? `/${segments[0]}` : "/";
    const method = ep.method === "UNKNOWN" ? "GET" : ep.method.toUpperCase();
    const list = folders.get(folderName) ?? [];
    list.push({
      name: `${method} ${p}`,
      request: {
        method,
        header: [
          { key: "Accept", value: "application/json" },
          { key: "Authorization", value: "Bearer {{authToken}}", disabled: true },
        ],
        url: {
          raw: `{{baseUrl}}${p}`,
          host: ["{{baseUrl}}"],
          path: segments,
        },
        description: verificationNotesFor(ep, indicators),
      },
      response: [],
    });
    folders.set(folderName, list);
  }

  return JSON.stringify(
    {
      info: {
        name: `Mapper Endpoints (${origin})`,
        schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
        description: "Read-only API endpoint templates exported by Mapper for authorized response inspection.",
      },
      variable: [
        { key: "baseUrl", value: origin },
        { key: "authToken", value: "" },
      ],
      item: [...folders.entries()].map(([name, item]) => ({ name, item })),
    },
    null,
    2,
  );
}

/** Export endpoints as a Bruno Collection JSON ready for import into Bruno. */
export function exportEndpointsBruno(
  baseUrl: string,
  endpoints: readonly DiscoveredEndpoint[],
  indicators: readonly VulnerabilityIndicator[] = [],
): string {
  let origin = baseUrl;
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    // Keep raw baseUrl.
  }

  const items = endpoints
    .filter((ep) => ep.kind !== "websocket")
    .map((ep, idx) => {
      const p = pathOfEndpoint(baseUrl, ep.url);
      const method = ep.method === "UNKNOWN" ? "GET" : ep.method.toUpperCase();
      return {
        type: "http-request",
        name: `${method} ${p}`,
        seq: idx + 1,
        request: {
          url: `{{baseUrl}}${p}`,
          method,
          headers: [
            { name: "Accept", value: "application/json", enabled: true },
            { name: "Authorization", value: "Bearer {{authToken}}", enabled: false },
          ],
          params: [],
          body: { mode: "none" },
          docs: verificationNotesFor(ep, indicators),
        },
      };
    });

  return JSON.stringify(
    {
      version: "1",
      name: `Mapper Endpoints (${origin})`,
      type: "collection",
      items,
      environments: [
        {
          name: "default",
          variables: [
            { name: "baseUrl", value: origin, enabled: true, secret: false },
            { name: "authToken", value: "", enabled: true, secret: true },
          ],
        },
      ],
    },
    null,
    2,
  );
}
