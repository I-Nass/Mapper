import type { DiscoveredEndpoint } from "./parseEndpoints.ts";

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
