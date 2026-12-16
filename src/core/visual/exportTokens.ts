/**
 * Design token exporter (Tailwind, CSS custom properties, JSON) & WCAG contrast ratio.
 */

import type { LayoutModel } from "./buildModel.ts";

function parseHexRgb(raw: string): [number, number, number] | null {
  const clean = raw.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return [
      Number.parseInt(clean[0] + clean[0], 16),
      Number.parseInt(clean[1] + clean[1], 16),
      Number.parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return [
      Number.parseInt(clean.slice(0, 2), 16),
      Number.parseInt(clean.slice(2, 4), 16),
      Number.parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

function relativeLuminance(rgb: [number, number, number]): number {
  const toLinear = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const [r, g, b] = rgb.map(toLinear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Calculate WCAG 2.1 contrast ratio between two hex colors. Returns null if unparseable. */
export function contrastRatio(hexA: string, hexB: string): number | null {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  if (!a || !b) return null;
  const lumA = relativeLuminance(a);
  const lumB = relativeLuminance(b);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function exportTokensCss(model: LayoutModel): string {
  const lines: string[] = [":root {"];
  for (const [k, v] of Object.entries(model.colors)) {
    lines.push(`  ${k}: ${v};`);
  }
  for (const [k, v] of Object.entries(model.spacingTokens)) {
    lines.push(`  ${k}: ${v};`);
  }
  lines.push("}");
  return lines.join("\n");
}

export function exportTokensTailwind(model: LayoutModel): string {
  const colors: Record<string, string> = {};
  for (const [k, v] of Object.entries(model.colors)) {
    colors[k.replace(/^--/, "")] = v;
  }
  const spacing: Record<string, string> = {};
  for (const [k, v] of Object.entries(model.spacingTokens)) {
    spacing[k.replace(/^--/, "")] = v;
  }
  return JSON.stringify(
    {
      theme: {
        extend: {
          colors,
          spacing,
          fontFamily: model.fontFamilies.length > 0 ? { sans: model.fontFamilies } : undefined,
        },
      },
    },
    null,
    2,
  );
}

export function exportTokensJson(model: LayoutModel): string {
  return JSON.stringify(
    {
      colors: model.colors,
      spacing: model.spacingTokens,
      typography: {
        fontFamilies: model.fontFamilies,
        fontSizes: model.fontSizes,
      },
      breakpoints: model.breakpoints,
    },
    null,
    2,
  );
}
