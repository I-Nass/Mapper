/**
 * Component identification (Section 5.1, Phase 3).
 *
 * Groups the component evidence from HTML, CSS and JavaScript. The output is
 * heuristic and always carries its origin and confidence.
 */

import type { DiscoveredComponent, DiscoveredRelationship } from "../discovery/crawler.ts";
import { parseCss } from "../discovery/parseCss.ts";
import { parseJs } from "../discovery/parseJs.ts";

export interface ComponentInput {
  html?: string;
  css?: string;
  js?: string;
  sourceResourceUrl?: string | null;
}

export function identifyComponents(input: ComponentInput): DiscoveredComponent[] {
  const components = new Map<string, DiscoveredComponent>();
  const source = input.sourceResourceUrl ?? null;

  const add = (name: string, origin: DiscoveredComponent["origin"]): void => {
    const key = `${origin}:${name}`;
    if (!components.has(key)) {
      components.set(key, { name, origin, sourceResourceUrl: source, confidence: "inferred" });
    }
  };

  if (input.html !== undefined) {
    for (const match of input.html.matchAll(/<([a-z][\w-]*)\b[^>]*class\s*=\s*["']([^"']*)["']/gi)) {
      for (const className of match[2].split(/\s+/)) {
        if (className !== "") {
          add(className, "css-class");
        }
      }
    }
  }

  if (input.css !== undefined) {
    for (const className of parseCss(input.css).classes) {
      add(className, "css-class");
    }
  }

  if (input.js !== undefined) {
    for (const identifier of parseJs(input.js).identifiers) {
      add(identifier, "js-identifier");
    }
  }

  return [...components.values()];
}

export function componentRelationships(
  components: readonly DiscoveredComponent[],
): DiscoveredRelationship[] {
  return components
    .filter((component) => component.sourceResourceUrl !== null)
    .map((component) => ({
      fromRef: `${component.origin}:${component.name}`,
      toRef: component.sourceResourceUrl as string,
      kind: "component->resource",
      evidence: component.origin,
    }));
}
