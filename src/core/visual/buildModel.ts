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
  for (const [name, value] of Object.entries(parsed.variables)) {
    if (/color|brand|bg|surface/i.test(name)) {
      colors[name] = value;
    }
  }

  return {
    title: evidence.title ?? null,
    sections,
    breakpoints: parsed.mediaQueries,
    colors,
  };
}
