/**
 * Layout model (Section 5.2, Phase 5).
 *
 * Builds a small layout model from evidence. A section without evidence is
 * marked missing, so the reconstruction can show a placeholder.
 */

import { parseCss } from "../discovery/parseCss.ts";

export interface LayoutSection {
  role: "header" | "nav" | "main" | "footer" | "card" | "form" | "unknown";
  label: string;
  evidence: string[];
}

export interface LayoutModel {
  title: string | null;
  sections: LayoutSection[];
  breakpoints: string[];
  colors: Record<string, string>;
  fontFamilies: string[];
  fontSizes: string[];
  spacingTokens: Record<string, string>;
}

export interface ModelEvidence {
  title?: string | null;
  html?: string;
  css?: string;
  links?: number;
  forms?: number;
  assets?: number;
}

export function buildModel(evidence: ModelEvidence): LayoutModel {
  const css = evidence.css ?? "";
  const parsed = parseCss(css);
  const html = evidence.html ?? "";
  const sections: LayoutSection[] = [];

  if (evidence.title) {
    sections.push({ role: "header", label: evidence.title, evidence: ["page title"] });
  }
  if (evidence.links !== undefined && evidence.links > 0) {
    sections.push({ role: "nav", label: `${evidence.links} links`, evidence: ["HTML links"] });
  }
  if (html.trim() !== "") {
    sections.push({ role: "main", label: "Main content", evidence: ["HTML body"] });
  }
  if (evidence.forms !== undefined && evidence.forms > 0) {
    sections.push({ role: "form", label: `${evidence.forms} forms`, evidence: ["HTML forms"] });
  }
  if (parsed.classes.some((name) => /card|panel|tile/i.test(name))) {
    sections.push({ role: "card", label: "Card region", evidence: ["CSS class name"] });
  }

  const colors: Record<string, string> = {};
  const spacingTokens: Record<string, string> = {};
  for (const [name, value] of Object.entries(parsed.variables)) {
    if (/color|brand|bg|surface|ink|accent|text/i.test(name)) {
      colors[name] = value;
    } else if (/space|gap|pad|margin|radius|size|width|height/i.test(name)) {
      spacingTokens[name] = value;
    }
  }

  const fontSizeSet = new Set<string>();
  for (const match of css.matchAll(/font-size\s*:\s*([^;}{]+)/gi)) {
    const val = match[1].trim();
    if (val !== "") fontSizeSet.add(val);
  }

  return {
    title: evidence.title ?? null,
    sections,
    breakpoints: parsed.mediaQueries,
    colors,
    fontFamilies: parsed.fontFamilies,
    fontSizes: [...fontSizeSet].slice(0, 24),
    spacingTokens,
  };
}
