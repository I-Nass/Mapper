/**
 * OpenAPI / Swagger live spec parser.
 */

import type { DiscoveredEndpoint } from "./parseEndpoints.ts";

const HTTP_METHODS = new Set(["get", "post", "put", "delete", "patch", "options", "head"]);

export function parseOpenApiSpec(raw: string, specUrl: string): DiscoveredEndpoint[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const obj = parsed as { paths?: unknown };
  if (typeof obj.paths !== "object" || obj.paths === null) return [];

  const endpoints: DiscoveredEndpoint[] = [];
  for (const [pathKey, methodsObj] of Object.entries(obj.paths as Record<string, unknown>)) {
    if (typeof methodsObj !== "object" || methodsObj === null) continue;
    for (const method of Object.keys(methodsObj as Record<string, unknown>)) {
      if (!HTTP_METHODS.has(method.toLowerCase())) continue;
      endpoints.push({
        url: pathKey,
        method: method.toUpperCase(),
        kind: "api",
        sourceUrl: specUrl,
        evidence: `OpenAPI spec (${specUrl})`,
      });
    }
  }
  return endpoints;
}
