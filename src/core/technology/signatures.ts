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
  // Svelte / SvelteKit
  {
    name: "Svelte",
    category: "framework",
    field: "html",
    pattern: /class=["'][^"']*\bsvelte-[a-z0-9]+|data-sveltekit-|__sveltekit_/i,
    evidence: "sveltekit/svelte marker",
    confidence: "observed",
  },
  {
    name: "Svelte",
    category: "framework",
    field: "js",
    pattern: /svelte\/internal|__sveltekit_|svelte-announcer/i,
    evidence: "Svelte runtime",
    confidence: "observed",
  },
  // Astro
  {
    name: "Astro",
    category: "framework",
    field: "html",
    pattern: /<astro-island\b|data-astro-cid-|\/_astro\//i,
    evidence: "astro-island / _astro",
    confidence: "observed",
  },
  {
    name: "Astro",
    category: "framework",
    field: "resources",
    pattern: /\/_astro\//i,
    evidence: "/_astro/ asset",
    confidence: "observed",
  },
  // Nuxt
  {
    name: "Nuxt",
    category: "framework",
    field: "html",
    pattern: /__NUXT__|id=["']__nuxt["']|\/_nuxt\//i,
    evidence: "__NUXT__ / _nuxt",
    confidence: "observed",
  },
  {
    name: "Nuxt",
    category: "framework",
    field: "resources",
    pattern: /\/_nuxt\//i,
    evidence: "/_nuxt/ asset",
    confidence: "observed",
  },
  // Remix
  {
    name: "Remix",
    category: "framework",
    field: "html",
    pattern: /__remixContext|__remixManifest/i,
    evidence: "__remixContext",
    confidence: "observed",
  },
  {
    name: "Remix",
    category: "framework",
    field: "js",
    pattern: /@remix-run\/|__remixManifest/i,
    evidence: "Remix runtime",
    confidence: "observed",
  },
  // Build tools & CSS
  {
    name: "Vite",
    category: "build",
    field: "html",
    pattern: /\/@vite\/client|type=["']module["'][^>]*\/assets\/index-[a-f0-9]+\.js/i,
    evidence: "Vite client or asset hash",
    confidence: "inferred",
  },
  {
    name: "Vite",
    category: "build",
    field: "js",
    pattern: /__vite_preload|import\.meta\.hot/i,
    evidence: "__vite_preload",
    confidence: "observed",
  },
  {
    name: "Webpack",
    category: "build",
    field: "js",
    pattern: /__webpack_require__|webpackChunk/i,
    evidence: "__webpack_require__",
    confidence: "observed",
  },
  {
    name: "Tailwind CSS",
    category: "library",
    field: "css",
    pattern: /--tw-border-spacing-x|--tw-ring-offset-width|tailwindcss/i,
    evidence: "--tw-* CSS variables",
    confidence: "observed",
  },
  // Auth providers
  {
    name: "Auth0",
    category: "integration",
    field: "js",
    pattern: /auth0\.com|@auth0\/auth0-|Auth0Client/i,
    evidence: "Auth0 SDK/domain",
    confidence: "observed",
  },
  {
    name: "Clerk",
    category: "integration",
    field: "js",
    pattern: /clerk\.accounts\.dev|@clerk\/clerk-|__clerk_db_jwt/i,
    evidence: "Clerk SDK/domain",
    confidence: "observed",
  },
  {
    name: "Firebase Auth",
    category: "integration",
    field: "js",
    pattern: /firebase\/auth|identitytoolkit\.googleapis\.com/i,
    evidence: "Firebase Auth SDK",
    confidence: "observed",
  },
  {
    name: "Supabase Auth",
    category: "integration",
    field: "js",
    pattern: /@supabase\/supabase-js|supabase\.co\/auth/i,
    evidence: "Supabase Auth SDK",
    confidence: "observed",
  },
  {
    name: "Okta",
    category: "integration",
    field: "js",
    pattern: /okta-auth-js|oktacdn\.com/i,
    evidence: "Okta Auth SDK",
    confidence: "observed",
  },
  {
    name: "Keycloak",
    category: "integration",
    field: "js",
    pattern: /keycloak-js|\/realms\/[^/]+\/protocol\/openid-connect/i,
    evidence: "Keycloak OIDC",
    confidence: "observed",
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
