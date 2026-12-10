/**
 * CSS parser (Section 5.3, Phase 2).
 *
 * This is a token parser, not a full CSS AST. It reads the evidence that the
 * Structural Mapper needs: selectors, classes, ids, variables, fonts, media
 * queries and URL references.
 */

export interface ParsedCss {
  selectors: string[];
  classes: string[];
  ids: string[];
  variables: Record<string, string>;
  fontFamilies: string[];
  mediaQueries: string[];
  urls: string[];
}

function unique(values: Iterable<string>): string[] {
  return [...new Set(values)];
}

export function parseCss(css: string): ParsedCss {
  const selectors: string[] = [];
  const selectorRegex = /([^{}]+)\{/g;
  let selectorMatch: RegExpExecArray | null;
  while ((selectorMatch = selectorRegex.exec(css)) !== null) {
    const value = selectorMatch[1].trim();
    if (value === "" || value.startsWith("@")) {
      continue;
    }
    for (const part of value.split(",")) {
      const clean = part.trim();
      if (clean !== "") {
        selectors.push(clean);
      }
    }
  }

  // Remove URLs, comments and strings before class and id detection, so a
  // file name such as "/bg.png" does not become a class name.
  const withoutUrls = css
    .replace(/url\([^)]*\)/gi, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/"[^"]*"|'[^']*'/g, "");
  const classes = unique(Array.from(withoutUrls.matchAll(/\.([A-Za-z_-][\w-]*)/g), (match) => match[1]));
  const ids = unique(Array.from(withoutUrls.matchAll(/#([A-Za-z_-][\w-]*)/g), (match) => match[1]));

  const variables: Record<string, string> = {};
  const variableRegex = /--([\w-]+)\s*:\s*([^;}{]+)/g;
  let variableMatch: RegExpExecArray | null;
  while ((variableMatch = variableRegex.exec(css)) !== null) {
    variables[`--${variableMatch[1]}`] = variableMatch[2].trim();
  }

  const fontFamilies: string[] = [];
  const fontRegex = /font-family\s*:\s*([^;}{]+)/gi;
  let fontMatch: RegExpExecArray | null;
  while ((fontMatch = fontRegex.exec(css)) !== null) {
    for (const family of fontMatch[1].split(",")) {
      const clean = family.trim().replace(/^["']|["']$/g, "");
      if (clean !== "") {
        fontFamilies.push(clean);
      }
    }
  }

  const mediaQueries = unique(Array.from(css.matchAll(/@media\s+([^{]+)\{/g), (match) => match[1].trim()));
  const urls = unique(
    Array.from(css.matchAll(/url\(\s*["']?([^"')\s]+)["']?\s*\)/g), (match) => match[1].trim()),
  );

  return {
    selectors: unique(selectors),
    classes,
    ids,
    variables,
    fontFamilies: unique(fontFamilies),
    mediaQueries,
    urls,
  };
}
