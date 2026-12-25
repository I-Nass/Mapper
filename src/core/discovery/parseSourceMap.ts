/**
 * Source-map unpacker (Section 5.1 & 5.5).
 *
 * When a .map file is publicly exposed, extracts original source file paths,
 * component names, and route candidates from `sources` and `sourcesContent`.
 */

import { parseJs } from "./parseJs.ts";
import { selectRouteCandidates } from "./modes.ts";

export interface UnpackedSourceMap {
  mapUrl: string;
  sources: string[];
  components: string[];
  routes: string[];
  sourceSnippets?: Array<{ path: string; content: string }>;
}

function cleanSourcePath(raw: string): string {
  return raw
    .replace(/^webpack:\/\/[^/]*\//i, "")
    .replace(/^vite:\/\/[^/]*\//i, "")
    .replace(/^\.\//, "")
    .split("?")[0]
    .trim();
}

function componentNameFromPath(filePath: string): string | null {
  const base = filePath.split("/").pop() ?? "";
  const stem = base.replace(/\.(?:tsx|jsx|ts|js|vue|svelte|astro)$/i, "");
  if (/^[A-Z][A-Za-z0-9]{1,40}$/.test(stem)) {
    return stem;
  }
  return null;
}

function routeFromSourcePath(filePath: string): string | null {
  // Next.js / Nuxt / SvelteKit / Remix conventions: pages/foo/bar.tsx or app/foo/page.tsx
  const pagesMatch = /(?:^|\/)pages\/(.+?)\.(?:tsx|jsx|ts|js|vue|svelte)$/i.exec(filePath);
  if (pagesMatch !== null) {
    let route = `/${pagesMatch[1].replace(/\/index$/i, "")}`;
    if (route === "/index" || route === "/") return "/";
    if (route.startsWith("/_")) return null;
    route = route.replace(/\[([^\]]+)\]/g, ":$1");
    return route;
  }

  const appPageMatch = /(?:^|\/)app\/(.+?)\/page\.(?:tsx|jsx|ts|js)$/i.exec(filePath);
  if (appPageMatch !== null) {
    return `/${appPageMatch[1].replace(/\[([^\]]+)\]/g, ":$1")}`;
  }

  return null;
}

export function parseSourceMap(raw: string, mapUrl: string): UnpackedSourceMap | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof parsed !== "object" || parsed === null || !Array.isArray((parsed as { sources?: unknown }).sources)) {
    return null;
  }

  const mapObj = parsed as { sources: unknown[]; sourcesContent?: unknown[] };
  const sources: string[] = [];
  const components = new Set<string>();
  const routeCandidates: string[] = [];

  for (const entry of mapObj.sources) {
    if (typeof entry !== "string") continue;
    const cleaned = cleanSourcePath(entry);
    if (cleaned === "" || cleaned.includes("node_modules/")) continue;
    sources.push(cleaned);

    const comp = componentNameFromPath(cleaned);
    if (comp !== null) {
      components.add(comp);
    }

    const fileRoute = routeFromSourcePath(cleaned);
    if (fileRoute !== null) {
      routeCandidates.push(fileRoute);
    }
  }

  const sourceSnippets: Array<{ path: string; content: string }> = [];
  const MAX_APP_SNIPPETS = 120;
  if (Array.isArray(mapObj.sourcesContent)) {
    for (let i = 0; i < mapObj.sourcesContent.length; i++) {
      const content = mapObj.sourcesContent[i];
      if (typeof content !== "string" || content.trim() === "") continue;
      const rawPath = typeof mapObj.sources[i] === "string" ? cleanSourcePath(mapObj.sources[i] as string) : `source-${i}.js`;
      if (rawPath.includes("node_modules/") || rawPath.startsWith("webpack/")) continue;
      if (sourceSnippets.length < MAX_APP_SNIPPETS) {
        sourceSnippets.push({ path: rawPath, content: content.slice(0, 128 * 1024) });
      }
      const js = parseJs(content);
      for (const candidate of selectRouteCandidates(js.routeLikeStrings)) {
        routeCandidates.push(candidate);
      }
    }
  }

  return {
    mapUrl,
    sources: [...new Set(sources)],
    components: [...components],
    routes: [...new Set(routeCandidates)],
    sourceSnippets,
  };
}
