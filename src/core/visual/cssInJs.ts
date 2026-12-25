/**
 * CSS-in-JS extraction and dead-route / unused-CSS analysis.
 */

import type { CrawlResult, DiscoveredRoute } from "../discovery/crawler.ts";

function looksLikeCss(chunk: string): boolean {
  return /[.#a-zA-Z0-9_:*[\]-][^{]{0,120}\{[^{}]{2,2000}:[^{}]{1,2000}\}/.test(chunk);
}

function cleanTemplateChunk(raw: string): string {
  return raw
    .replace(/\$\{[^}]*\}/g, "0")
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, " ")
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .trim();
}

/**
 * Extract embedded CSS rules from JavaScript bundles (e.g. `*Styles = \`...\``,
 * `styled.div\`...\``, `css\`...\``, and inline `<style>...</style>` strings).
 */
export function extractCssFromJs(scripts: readonly string[]): string {
  const chunks: string[] = [];
  const seen = new Set<string>();

  const pushChunk = (raw: string): void => {
    const cleaned = cleanTemplateChunk(raw);
    if (cleaned.length < 12 || !looksLikeCss(cleaned)) return;
    if (seen.has(cleaned)) return;
    seen.add(cleaned);
    chunks.push(cleaned);
  };

  for (const script of scripts) {
    if (!script) continue;

    // <style>...</style> embedded inside JS strings/templates
    for (const match of script.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
      if (match[1]) pushChunk(match[1]);
    }

    // const fooStyles = `...` or fooCss = `...`
    for (const match of script.matchAll(
      /\b[A-Za-z_$][A-Za-z0-9_$]*(?:Styles?|CSS|Css)\s*[:=]\s*`([\s\S]{10,12000}?)`/g,
    )) {
      if (match[1]) pushChunk(match[1]);
    }

    // styled.div`...`, styled(Component)`...`, css`...`
    for (const match of script.matchAll(/(?:\bstyled(?:\.[a-z]+|\([^)]+\))|\bcss)\s*`([\s\S]{10,12000}?)`/gi)) {
      if (match[1]) pushChunk(match[1]);
    }
  }

  return chunks.join("\n\n");
}

export interface DeadRouteCssReport {
  deadRoutes: Array<{ path: string; reason: string; source: string }>;
  unusedCssClasses: string[];
}

function pathOf(raw: string): string {
  try {
    return new URL(raw).pathname || "/";
  } catch {
    return raw;
  }
}

export function analyseDeadRoutesAndCss(input: {
  routes: readonly DiscoveredRoute[];
  pages: CrawlResult["pages"];
  bodies: Record<string, string>;
}): DeadRouteCssReport {
  const deadRoutes: DeadRouteCssReport["deadRoutes"] = [];
  const pageStatus = new Map<string, number>();
  for (const p of input.pages) {
    pageStatus.set(pathOf(p.url), p.status);
  }

  for (const r of input.routes) {
    const status = pageStatus.get(r.path);
    if (status === 404 || status === 410) {
      deadRoutes.push({ path: r.path, reason: `HTTP ${status}`, source: r.source });
    } else if (!r.observed && status === undefined) {
      deadRoutes.push({ path: r.path, reason: "Never observed", source: r.source });
    }
  }

  // Collect CSS class names from stylesheet bodies and compare against HTML/JS usage.
  const cssClasses = new Set<string>();
  const markupCorpusParts: string[] = [];
  for (const [url, body] of Object.entries(input.bodies)) {
    if (!body) continue;
    if (/\.css(?:[?#]|$)/i.test(url)) {
      for (const m of body.matchAll(/\.([a-zA-Z_][a-zA-Z0-9_-]{2,60})\b/g)) {
        const cls = m[1];
        if (cls && !/^\d/.test(cls)) cssClasses.add(cls);
      }
    } else {
      markupCorpusParts.push(body);
    }
  }

  const corpus = markupCorpusParts.join("\n");
  const unusedCssClasses: string[] = [];
  if (corpus.length > 0 && cssClasses.size > 0) {
    for (const cls of cssClasses) {
      if (!corpus.includes(cls)) {
        unusedCssClasses.push(cls);
        if (unusedCssClasses.length >= 100) break;
      }
    }
  }

  return { deadRoutes: deadRoutes.slice(0, 100), unusedCssClasses };
}
