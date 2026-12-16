/**
 * JavaScript parser (Section 5.3, Phase 2).
 *
 * This is a token parser, not a full AST. It is documented as a heuristic. It
 * finds route-like strings, identifiers, framework hints and source maps.
 */

export interface ParsedJs {
  routeLikeStrings: string[];
  identifiers: string[];
  frameworkHints: string[];
  sourceMappingUrl: string | null;
}

const FRAMEWORKS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: "React", pattern: /\breact(?:dom)?\b/i },
  { name: "Vue", pattern: /\bvue\b/i },
  { name: "Angular", pattern: /\bangular\b/i },
  { name: "Svelte", pattern: /\bsvelte\b/i },
  { name: "Next.js", pattern: /\bnext(?:js)?\b/i },
  { name: "Nuxt", pattern: /\bnuxt\b/i },
  { name: "Astro", pattern: /\bastro\b/i },
  { name: "jQuery", pattern: /\bjquery\b/i },
  { name: "Bootstrap", pattern: /\bbootstrap\b/i },
  { name: "Tailwind", pattern: /\btailwind\b/i },
  { name: "Ember", pattern: /\bember\b/i },
  { name: "Backbone", pattern: /\bbackbone\b/i },
];

function unique(values: Iterable<string>): string[] {
  return [...new Set(values)];
}

export function parseJs(js: string): ParsedJs {
  const templateRoutes = Array.from(
    js.matchAll(/`(\/[A-Za-z0-9_\-./]*\$\{[^}]+\}[A-Za-z0-9_\-./${}]*)`/g),
    (match) => match[1].replace(/\$\{[^}]+\}/g, ":param"),
  );

  const routeLikeStrings = unique([
    ...Array.from(js.matchAll(/["'`](\/[A-Za-z0-9_\-./?=&%:]*?)["'`]/g), (match) => match[1]).filter(
      (value) => value.length > 1 && !value.startsWith("//"),
    ),
    ...templateRoutes,
  ]);

  const identifiers = unique(
    Array.from(
      js.matchAll(/\b(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g),
      (match) => match[1],
    ),
  );

  const frameworkHints = FRAMEWORKS.filter((entry) => entry.pattern.test(js)).map((entry) => entry.name);

  const sourceMapMatch = /\/\/[#@]\s*sourceMappingURL=(\S+)/.exec(js) ?? /sourceMappingURL=(\S+)/.exec(js);
  const sourceMappingUrl = sourceMapMatch === null ? null : sourceMapMatch[1];

  return { routeLikeStrings, identifiers, frameworkHints, sourceMappingUrl };
}
