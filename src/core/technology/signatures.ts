/**
 * Technology signatures (Section 5.4, Phase 4).
 *
 * The seed list is deliberately small: the four frameworks that the product
 * prioritises, plus meta-generator and CDN hints. Every signature names the
 * evidence that it found.
 */

import type { Confidence } from "../structure/hierarchy.ts";

export type SourceField = "html" | "js" | "css" | "headers" | "resources";

export interface Signature {
  name: string;
  category: "framework" | "library" | "build" | "cdn" | "integration";
  field: SourceField;
  pattern: RegExp;
  evidence: string;
  confidence: Confidence;
}

export const SIGNATURES: readonly Signature[] = [
  {
    name: "React",
    category: "framework",
    field: "html",
    pattern: /data-reactroot|data-reactid|__REACT_DEVTOOLS_GLOBAL_HOOK__/i,
    evidence: "data-reactroot",
    confidence: "observed",
  },
  {
    name: "React",
    category: "framework",
    field: "js",
    pattern: /react-dom|react\.development|__REACT_DEVTOOLS_GLOBAL_HOOK__/i,
    evidence: "react-dom",
    confidence: "observed",
  },
  {
    name: "React",
    category: "framework",
    field: "resources",
    pattern: /(?:^|\/)(?:react|react-dom)(?:[.@/-]|$)/i,
    evidence: "react resource",
    confidence: "inferred",
  },
  {
    name: "Next.js",
    category: "framework",
    field: "html",
    pattern: /__NEXT_DATA__|id=["']__next["']/i,
    evidence: "__NEXT_DATA__",
    confidence: "observed",
  },
  {
    name: "Next.js",
    category: "framework",
    field: "resources",
    pattern: /\/_next\/static\//i,
    evidence: "/_next/static/",
    confidence: "observed",
  },
  {
    name: "Next.js",
    category: "framework",
    field: "js",
    pattern: /__NEXT_DATA__|next\/dist|next\.js/i,
    evidence: "next runtime",
    confidence: "inferred",
  },
  {
    name: "Vue",
    category: "framework",
    field: "html",
    pattern: /data-v-[a-f0-9]{6,}|v-app|__VUE__/i,
    evidence: "data-v- scoped attribute",
    confidence: "observed",
  },
  {
    name: "Vue",
    category: "framework",
    field: "js",
    pattern: /vue\.runtime|createApp\(|__VUE_DEVTOOLS_GLOBAL_HOOK__/i,
    evidence: "Vue runtime",
    confidence: "observed",
  },
  {
    name: "Vue",
    category: "framework",
    field: "resources",
    pattern: /(?:^|\/)(?:vue|vue-router|vuex)(?:[.@/-]|$)/i,
    evidence: "vue resource",
    confidence: "inferred",
  },
  {
    name: "Angular",
    category: "framework",
    field: "html",
    pattern: /ng-version|ng-app|_nghost|_ngcontent/i,
    evidence: "ng-version",
    confidence: "observed",
  },
  {
    name: "Angular",
    category: "framework",
    field: "js",
    pattern: /@angular\/core|angular\.min\.js|platformBrowserDynamic/i,
    evidence: "Angular runtime",
    confidence: "observed",
  },
  {
    name: "Angular",
    category: "framework",
    field: "resources",
    pattern: /(?:^|\/)(?:@angular|angular)(?:[.@/-]|$)/i,
    evidence: "angular resource",
    confidence: "inferred",
  },
];

export interface MetaGenerator {
  name: string;
  match: RegExp;
}

export const META_GENERATORS: readonly MetaGenerator[] = [
  { name: "Next.js", match: /next\.js/i },
  { name: "Vue", match: /vue/i },
  { name: "Angular", match: /angular/i },
  { name: "React", match: /react/i },
  { name: "WordPress", match: /wordpress/i },
];

export const CDN_SIGNATURES: readonly Signature[] = [
  {
    name: "jsDelivr",
    category: "cdn",
    field: "resources",
    pattern: /cdn\.jsdelivr\.net/i,
    evidence: "cdn.jsdelivr.net",
    confidence: "observed",
  },
  {
    name: "unpkg",
    category: "cdn",
    field: "resources",
    pattern: /unpkg\.com/i,
    evidence: "unpkg.com",
    confidence: "observed",
  },
  {
    name: "cdnjs",
    category: "cdn",
    field: "resources",
    pattern: /cdnjs\.cloudflare\.com/i,
    evidence: "cdnjs.cloudflare.com",
    confidence: "observed",
  },
];
