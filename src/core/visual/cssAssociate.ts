/**
 * CSS association (Section 5.2, Phase 5).
 *
 * Links a component name to the CSS rules that mention it. This is evidence,
 * not proof that the component appears on the page.
 */

import { parseCss } from "../discovery/parseCss.ts";

export interface CssAssociation {
  component: string;
  selectors: string[];
  properties: Record<string, string>;
}

function declarationsOf(rule: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of rule.split(";")) {
    const index = part.indexOf(":");
    if (index <= 0) {
      continue;
    }
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name !== "" && value !== "") {
      result[name] = value;
    }
  }
  return result;
}

export function associateCss(components: readonly string[], css: string): CssAssociation[] {
  if (css.trim() === "") {
    return [];
  }

  const parsed = parseCss(css);
  const rules: Array<{ selectors: string[]; body: string }> = [];
  const ruleRegex = /([^{}]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = ruleRegex.exec(css)) !== null) {
    const selectors = match[1]
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry !== "" && !entry.startsWith("@"));
    if (selectors.length > 0) {
      rules.push({ selectors, body: match[2] });
    }
  }

  const associations: CssAssociation[] = [];
  for (const component of components) {
    const selectorPattern = new RegExp(`\\.${component.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`);
    const matched = rules.filter((rule) => rule.selectors.some((selector) => selectorPattern.test(selector)));
    if (matched.length > 0) {
      const properties: Record<string, string> = {};
      for (const rule of matched) {
        Object.assign(properties, declarationsOf(rule.body));
      }
      associations.push({
        component,
        selectors: [...new Set(matched.flatMap((rule) => rule.selectors))],
        properties,
      });
    }
  }

  if (associations.length === 0 && parsed.classes.length > 0) {
    // Keep the parsed evidence available even when no direct rule matched.
    for (const className of parsed.classes) {
      associations.push({ component: className, selectors: [], properties: {} });
    }
  }

  return associations;
}
