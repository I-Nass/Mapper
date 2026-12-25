/**
 * Passive Vulnerability & Susceptibility Indicator Engine.
 *
 * Strictly read-only static analysis over fetched client-side artifacts,
 * discovered endpoints, routes, and response headers. Distinguishes directly
 * observed client-side code/config weaknesses ("observed") from inferred
 * server-side attack-surface leads ("inferred") that require authorized
 * manual verification or backend source review.
 */

import type { DiscoveredEndpoint } from "../discovery/parseEndpoints.ts";
import type { GraphqlOperation, RealtimeEvent } from "../discovery/parseJsAdvanced.ts";

export interface VulnerabilityIndicator {
  id: string;
  category:
    | "dom-xss"
    | "postmessage"
    | "open-redirect"
    | "prototype-pollution"
    | "client-authz"
    | "token-storage"
    | "oauth-oidc"
    | "jwt-claims"
    | "business-logic"
    | "websocket-realtime"
    | "pwa-caching"
    | "iframe-sandbox"
    | "cloud-baas"
    | "supply-chain"
    | "redos-parsing"
    | "tabnabbing-mixed"
    | "idor-bola"
    | "bfla"
    | "csrf"
    | "mass-assignment"
    | "ssrf-surface"
    | "injection-surface"
    | "lfi-traversal"
    | "file-upload"
    | "stack-exposure";
  cwe: string;
  owasp: string;
  confidence: "observed" | "inferred";
  severity: "info" | "low" | "medium" | "high";
  title: string;
  detail: string;
  remediation: string;
  evidence: string;
  sourceUrl: string | null;
  line: number | null;
  column: number | null;
}

export interface VulnAnalysisInput {
  targetUrl: string;
  resources: ReadonlyArray<{ url: string; kind: string }>;
  bodies: ReadonlyMap<string, string> | Record<string, string>;
  endpoints?: readonly DiscoveredEndpoint[];
  routes?: ReadonlyArray<{ path: string; source: string }>;
  headers?: Record<string, string>;
  realtimeEvents?: readonly RealtimeEvent[];
  graphqlOperations?: readonly GraphqlOperation[];
}

function lineAndColumn(text: string, index: number | undefined): { line: number | null; column: number | null } {
  if (index === undefined || index < 0) return { line: null, column: null };
  const prefix = text.slice(0, index);
  const lines = prefix.split("\n");
  return {
    line: lines.length,
    column: (lines[lines.length - 1]?.length ?? 0) + 1,
  };
}

function bodyEntries(bodies: ReadonlyMap<string, string> | Record<string, string>): Array<[string, string]> {
  if (bodies instanceof Map) return [...bodies.entries()];
  return Object.entries(bodies);
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const padded = segment.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((segment.length + 3) % 4);
    const decoded =
      typeof Buffer !== "undefined"
        ? Buffer.from(padded, "base64").toString("utf8")
        : atob(padded);
    const parsed = JSON.parse(decoded) as unknown;
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function analyseVulnerabilityIndicators(input: VulnAnalysisInput): VulnerabilityIndicator[] {
  const results: VulnerabilityIndicator[] = [];
  const seen = new Set<string>();
  let seq = 0;

  const add = (item: Omit<VulnerabilityIndicator, "id">): void => {
    const key = `${item.category}|${item.title}|${item.sourceUrl ?? ""}|${item.evidence.slice(0, 80)}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ id: `vi-${++seq}`, ...item });
  };

  const isHttps = input.targetUrl.toLowerCase().startsWith("https://");
  const entries = bodyEntries(input.bodies);

  for (const [url, body] of entries) {
    if (!body || body.trim() === "") continue;
    const isHtml = /\.html?(?:[?#]|$)/i.test(url) || /^\s*<(?:!doctype|html|head|body)/i.test(body);
    const isJs = /\.(?:m?js|cjs|ts|tsx|jsx)(?:[?#]|$)/i.test(url) || (!isHtml && !body.trimStart().startsWith("{"));

    // 1. DOM XSS Sinks (Observed)
    if (isJs || isHtml) {
      const xssMatch =
        /\b(dangerouslySetInnerHTML|v-html|document\.write\s*\(|\beval\s*\(|new\s+Function\s*\(|\.innerHTML\s*=|\.outerHTML\s*=)/i.exec(
          body,
        );
      if (xssMatch !== null) {
        const loc = lineAndColumn(body, xssMatch.index);
        add({
          category: "dom-xss",
          cwe: "CWE-79",
          owasp: "A03:2021 Injection",
          confidence: "observed",
          severity: "medium",
          title: `DOM XSS sink (${xssMatch[1].trim()})`,
          detail: "A dangerous DOM or script-evaluation sink was observed in client-side code.",
          remediation: "Ensure untrusted user input never flows into this sink without strict sanitization (e.g., DOMPurify) or use textContent.",
          evidence: body.slice(Math.max(0, xssMatch.index - 20), xssMatch.index + 80).trim(),
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    // 2. Insecure postMessage (Observed)
    if (isJs || isHtml) {
      const pmRecv = /addEventListener\(\s*["']message["']\s*,([\s\S]{0,220})/i.exec(body);
      if (pmRecv !== null && !/\.origin\b/.test(pmRecv[1])) {
        const loc = lineAndColumn(body, pmRecv.index);
        add({
          category: "postmessage",
          cwe: "CWE-345",
          owasp: "A01:2021 Broken Access Control",
          confidence: "observed",
          severity: "medium",
          title: "postMessage listener without visible origin check",
          detail: "A window message event listener does not appear to validate event.origin immediately.",
          remediation: "Verify event.origin against an explicit allowlist before acting on message payloads.",
          evidence: pmRecv[0].slice(0, 120).trim(),
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
      const pmSend = /\.postMessage\([^)]*,\s*["']\*["']\s*\)/i.exec(body);
      if (pmSend !== null) {
        const loc = lineAndColumn(body, pmSend.index);
        add({
          category: "postmessage",
          cwe: "CWE-345",
          owasp: "A01:2021 Broken Access Control",
          confidence: "observed",
          severity: "low",
          title: "postMessage broadcast with wildcard targetOrigin '*'",
          detail: "postMessage sends data to '*' instead of a specific trusted origin.",
          remediation: "Specify the exact target origin URL instead of '*'.",
          evidence: pmSend[0].slice(0, 120),
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    // 3. Client-Side Open Redirect (Observed)
    if (isJs || isHtml) {
      const redir = /(?:window\.)?location(?:\.href|\.replace|\s*=)[^;\n]{0,80}(?:redirect|returnUrl|next|callback|goto)/i.exec(body);
      if (redir !== null) {
        const loc = lineAndColumn(body, redir.index);
        add({
          category: "open-redirect",
          cwe: "CWE-601",
          owasp: "A01:2021 Broken Access Control",
          confidence: "observed",
          severity: "medium",
          title: "Client-side open redirect sink",
          detail: "Navigation target appears to derive from a redirect/return/next parameter.",
          remediation: "Validate redirect targets against same-origin relative paths or an explicit domain allowlist.",
          evidence: redir[0].slice(0, 120),
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    // 4. Prototype Pollution Sinks (Observed)
    if (isJs) {
      const proto = /(__proto__|constructor\s*\[\s*["']prototype["']\s*\]|_\.merge\(|deepMerge\()/i.exec(body);
      if (proto !== null) {
        const loc = lineAndColumn(body, proto.index);
        add({
          category: "prototype-pollution",
          cwe: "CWE-1321",
          owasp: "A03:2021 Injection",
          confidence: "observed",
          severity: "low",
          title: `Prototype pollution pattern (${proto[1]})`,
          detail: "Code references prototype keys or deep-merge helpers that can be vulnerable if fed untrusted JSON/query objects.",
          remediation: "Block __proto__, constructor, and prototype keys or use Object.create(null) / Map.",
          evidence: body.slice(Math.max(0, proto.index - 15), proto.index + 85).trim(),
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    // 5. Client-Side-Only Authorization Checks (Observed)
    if (isJs) {
      const clientAuthz = /\b(?:localStorage|sessionStorage)\.getItem\(\s*["'](?:role|isAdmin|is_admin|permissions)["']\s*\)/i.exec(body);
      if (clientAuthz !== null) {
        const loc = lineAndColumn(body, clientAuthz.index);
        add({
          category: "client-authz",
          cwe: "CWE-602",
          owasp: "A01:2021 Broken Access Control",
          confidence: "observed",
          severity: "medium",
          title: "Client-side role/admin check from browser storage",
          detail: "Authorization state is read from localStorage/sessionStorage, which any user can modify.",
          remediation: "Enforce all role and permission checks server-side on every API endpoint.",
          evidence: clientAuthz[0],
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    // 6. Insecure Client-Side Token Storage (Observed)
    if (isJs) {
      const tokenStore = /\b(?:localStorage|sessionStorage)\.setItem\(\s*["'][^"']*(?:token|jwt|auth|session)[^"']*["']/i.exec(body);
      if (tokenStore !== null) {
        const loc = lineAndColumn(body, tokenStore.index);
        add({
          category: "token-storage",
          cwe: "CWE-922",
          owasp: "A02:2021 Cryptographic Failures",
          confidence: "observed",
          severity: "low",
          title: "Auth token stored in Web Storage (localStorage/sessionStorage)",
          detail: "Tokens in Web Storage are accessible to any script running on the origin if XSS occurs.",
          remediation: "Prefer HttpOnly, Secure, SameSite cookies for session tokens where architecture permits.",
          evidence: tokenStore[0],
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    // 7. OAuth 2.0 / OIDC Weaknesses (Observed)
    if (isJs || isHtml) {
      const implicit = /response_type\s*[:=]\s*["']?token\b/i.exec(body);
      if (implicit !== null) {
        const loc = lineAndColumn(body, implicit.index);
        add({
          category: "oauth-oidc",
          cwe: "CWE-345",
          owasp: "A07:2021 Identification and Authentication Failures",
          confidence: "observed",
          severity: "medium",
          title: "OAuth 2.0 Implicit Flow (response_type=token)",
          detail: "Implicit flow exposes access tokens in URL fragments and browser history.",
          remediation: "Migrate to Authorization Code Flow with PKCE (response_type=code + code_challenge).",
          evidence: implicit[0],
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
      const oauthAuth = /\/oauth2?\/authorize\?[^"'`\s]{10,200}/i.exec(body);
      if (oauthAuth !== null && (!/\bstate=/.test(oauthAuth[0]) || !/\bcode_challenge=/.test(oauthAuth[0]))) {
        const loc = lineAndColumn(body, oauthAuth.index);
        add({
          category: "oauth-oidc",
          cwe: "CWE-352",
          owasp: "A07:2021 Identification and Authentication Failures",
          confidence: "observed",
          severity: "low",
          title: "OAuth authorize URL missing state or PKCE (code_challenge)",
          detail: "OAuth authorization request lacks visible CSRF state or PKCE protection.",
          remediation: "Include cryptographically random state and S256 code_challenge parameters.",
          evidence: oauthAuth[0].slice(0, 140),
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    // 8. JWT Payload & Claim Inspection (Observed, read-only base64 decode)
    for (const jwtMatch of body.matchAll(/\b(eyJ[A-Za-z0-9_-]{8,})\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]*\b/g)) {
      const hdr = decodeBase64UrlJson(jwtMatch[1]);
      const payload = decodeBase64UrlJson(jwtMatch[2]);
      if (!hdr || !payload) continue;
      const loc = lineAndColumn(body, jwtMatch.index);
      const issues: string[] = [];
      if (String(hdr.alg ?? "").toLowerCase() === "none") issues.push('alg is "none"');
      if (payload.exp === undefined) issues.push("missing exp claim");
      const sensitiveClaims = Object.keys(payload).filter((k) => /^(role|roles|isAdmin|permissions|scope|email|internalId)$/i.test(k));
      if (sensitiveClaims.length > 0) issues.push(`exposes claims: ${sensitiveClaims.join(", ")}`);
      if (issues.length > 0) {
        add({
          category: "jwt-claims",
          cwe: "CWE-347",
          owasp: "A07:2021 Identification and Authentication Failures",
          confidence: "observed",
          severity: String(hdr.alg ?? "").toLowerCase() === "none" ? "high" : "medium",
          title: "Publicly exposed JWT with weak/sensitive claims",
          detail: `Decoded public JWT issues: ${issues.join("; ")}.`,
          remediation: "Never embed JWTs in public bundles; enforce strong algorithms, short exp lifetimes, and minimal claims.",
          evidence: `alg=${String(hdr.alg ?? "?")} claims=[${Object.keys(payload).slice(0, 8).join(", ")}]`,
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    // 9. Client-Side Business-Logic / Pricing Indicators (Observed)
    if (isJs) {
      const biz = /\b(?:price|totalAmount|discount|unitPrice|tier)\s*:\s*[A-Za-z0-9_.]+/i.exec(body);
      if (biz !== null && /\b(?:fetch|axios\.post|axios\.put)\b/i.test(body)) {
        const loc = lineAndColumn(body, biz.index);
        add({
          category: "business-logic",
          cwe: "CWE-840",
          owasp: "A04:2021 Insecure Design",
          confidence: "inferred",
          severity: "low",
          title: "Client-side pricing/discount field in API request bundle",
          detail: "Frontend code references pricing/discount/tier fields alongside API calls.",
          remediation: "Recompute all prices, discounts, and entitlements server-side; never trust client-supplied totals.",
          evidence: biz[0],
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    // 10. PWA / Service Worker Caching of API Routes (Observed)
    if (isJs && /(?:workbox|caches\.open|registerRoute)/i.test(body)) {
      const apiCache = /(?:registerRoute|cache)[^;\n]{0,120}\/api\//i.exec(body);
      if (apiCache !== null) {
        const loc = lineAndColumn(body, apiCache.index);
        add({
          category: "pwa-caching",
          cwe: "CWE-524",
          owasp: "A04:2021 Insecure Design",
          confidence: "observed",
          severity: "low",
          title: "Service Worker caches /api/ responses",
          detail: "Service Worker / Workbox rule appears to cache API responses in browser CacheStorage.",
          remediation: "Exclude authenticated or sensitive /api/ routes from Service Worker caching and clear caches on logout.",
          evidence: apiCache[0].slice(0, 120),
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    // 11. Iframe Sandbox Weaknesses & Reverse Tabnabbing & Mixed Content & File Upload & CSRF (HTML)
    if (isHtml) {
      const badSandbox = /<iframe\b[^>]*\bsandbox\s*=\s*["'][^"']*allow-scripts[^"']*allow-same-origin[^"']*["'][^>]*>/i.exec(body);
      if (badSandbox !== null) {
        const loc = lineAndColumn(body, badSandbox.index);
        add({
          category: "iframe-sandbox",
          cwe: "CWE-1021",
          owasp: "A05:2021 Security Misconfiguration",
          confidence: "observed",
          severity: "medium",
          title: "Iframe sandbox combines allow-scripts and allow-same-origin",
          detail: "Combining both flags allows the framed document to remove its own sandbox attribute.",
          remediation: "Remove either allow-scripts or allow-same-origin, or host untrusted content on a separate origin.",
          evidence: badSandbox[0].slice(0, 140),
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }

      const tabnab = /<a\b[^>]*\btarget\s*=\s*["']_blank["'][^>]*>/i.exec(body);
      if (tabnab !== null && !/\brel\s*=\s*["'][^"']*noopener/i.test(tabnab[0])) {
        const loc = lineAndColumn(body, tabnab.index);
        add({
          category: "tabnabbing-mixed",
          cwe: "CWE-1022",
          owasp: "A05:2021 Security Misconfiguration",
          confidence: "observed",
          severity: "info",
          title: 'target="_blank" link missing rel="noopener"',
          detail: "External new-tab link omits rel=\"noopener noreferrer\".",
          remediation: 'Add rel="noopener noreferrer" to external target="_blank" links.',
          evidence: tabnab[0].slice(0, 120),
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }

      if (isHttps) {
        const mixed = /<(?:script|img|link|iframe)\b[^>]*(?:src|href)\s*=\s*["'](http:\/\/[^"']+)["']/i.exec(body);
        if (mixed !== null) {
          const loc = lineAndColumn(body, mixed.index);
          add({
            category: "tabnabbing-mixed",
            cwe: "CWE-319",
            owasp: "A02:2021 Cryptographic Failures",
            confidence: "observed",
            severity: "low",
            title: "Mixed content (HTTP subresource on HTTPS page)",
            detail: "An HTTPS page references an unencrypted http:// subresource.",
            remediation: "Serve all subresources over HTTPS and enable upgrade-insecure-requests in CSP.",
            evidence: mixed[1],
            sourceUrl: url,
            line: loc.line,
            column: loc.column,
          });
        }
      }

      // CSRF indicator: POST form without hidden csrf/token/nonce field
      for (const formMatch of body.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
        if (!/method\s*=\s*["']?post\b/i.test(formMatch[1])) continue;
        if (!/name\s*=\s*["'][^"']*(?:csrf|xsrf|_token|nonce|authenticity_token)[^"']*["']/i.test(formMatch[2])) {
          const loc = lineAndColumn(body, formMatch.index);
          add({
            category: "csrf",
            cwe: "CWE-352",
            owasp: "A01:2021 Broken Access Control",
            confidence: "inferred",
            severity: "low",
            title: "POST form without visible CSRF token field",
            detail: "A state-changing HTML POST form has no hidden CSRF/nonce input.",
            remediation: "Verify anti-CSRF tokens or SameSite=Lax/Strict cookie protections on the server.",
            evidence: `<form ${formMatch[1].trim().slice(0, 100)}>`,
            sourceUrl: url,
            line: loc.line,
            column: loc.column,
          });
        }
      }

      // Insecure file upload surface
      const upload = /<input\b[^>]*type\s*=\s*["']file["'][^>]*>/i.exec(body);
      if (upload !== null && !/\baccept\s*=/i.test(upload[0])) {
        const loc = lineAndColumn(body, upload.index);
        add({
          category: "file-upload",
          cwe: "CWE-434",
          owasp: "A04:2021 Insecure Design",
          confidence: "inferred",
          severity: "info",
          title: "File upload input without accept restriction",
          detail: "An HTML file input does not restrict MIME types or extensions.",
          remediation: "Enforce strict server-side file type, size, magic-byte, and storage isolation checks.",
          evidence: upload[0].slice(0, 120),
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    // 12. Cloud & BaaS Surface (Observed)
    if (isJs || isHtml) {
      const baas = /https?:\/\/[a-z0-9-]+\.(?:firebaseio\.com|supabase\.co|algolia\.net|hasura\.app)[^\s"'`<>]*/i.exec(body);
      if (baas !== null) {
        const loc = lineAndColumn(body, baas.index);
        add({
          category: "cloud-baas",
          cwe: "CWE-200",
          owasp: "A05:2021 Security Misconfiguration",
          confidence: "observed",
          severity: "low",
          title: "Publicly referenced Cloud/BaaS endpoint",
          detail: "Client bundle directly references a Firebase, Supabase, Algolia, or Hasura backend.",
          remediation: "Verify Row-Level Security (RLS) / Firebase Security Rules restrict unauthenticated read/write access.",
          evidence: baas[0].slice(0, 140),
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    // 13. Supply-Chain Unpinned @latest CDN (Observed)
    const unpinned = /https?:\/\/(?:cdn\.jsdelivr\.net|unpkg\.com)\/[^\s"'`<>]*@latest\b/i.exec(body);
    if (unpinned !== null) {
      const loc = lineAndColumn(body, unpinned.index);
      add({
        category: "supply-chain",
        cwe: "CWE-829",
        owasp: "A08:2021 Software and Data Integrity Failures",
        confidence: "observed",
        severity: "low",
        title: "Unpinned @latest CDN dependency",
        detail: "Loading a script/style via @latest executes upstream changes automatically.",
        remediation: "Pin an exact version and add a Subresource Integrity (SRI) hash.",
        evidence: unpinned[0],
        sourceUrl: url,
        line: loc.line,
        column: loc.column,
      });
    }

    // 14. Client-Side ReDoS Nested-Quantifier Indicator (Observed)
    if (isJs) {
      const redos = /\/[^/\n]*\([^)\n]*[+*][^)\n]*\)[+*][^/\n]*\//.exec(body);
      if (redos !== null) {
        const loc = lineAndColumn(body, redos.index);
        add({
          category: "redos-parsing",
          cwe: "CWE-1333",
          owasp: "A06:2021 Vulnerable and Outdated Components",
          confidence: "observed",
          severity: "info",
          title: "Nested-quantifier regular expression (potential ReDoS)",
          detail: "A regex literal contains nested quantifiers that may backtrack exponentially on crafted input.",
          remediation: "Simplify the regex or bound input length before matching.",
          evidence: redos[0].slice(0, 100),
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    // 15. Mass Assignment Indicators in JS payloads (Inferred)
    if (isJs) {
      const massAssign = /JSON\.stringify\(\s*\{[^}]{0,220}\b(isAdmin|role|verified|balance|permissions)\b/i.exec(body);
      if (massAssign !== null) {
        const loc = lineAndColumn(body, massAssign.index);
        add({
          category: "mass-assignment",
          cwe: "CWE-915",
          owasp: "A04:2021 Insecure Design",
          confidence: "inferred",
          severity: "low",
          title: `Potential mass-assignment field in client payload (${massAssign[1]})`,
          detail: "Frontend request payload includes a privileged/sensitive property name.",
          remediation: "Use explicit server-side allowlists/DTOs and ignore privileged fields from client payloads.",
          evidence: massAssign[0].slice(0, 120),
          sourceUrl: url,
          line: loc.line,
          column: loc.column,
        });
      }
    }
  }

  // 16. Endpoint & Route-based Server-Side Surface Indicators (Inferred)
  const allTargets: Array<{ url: string; method: string; sourceUrl: string | null }> = [
    ...(input.endpoints ?? []).map((e) => ({ url: e.url, method: e.method, sourceUrl: e.sourceUrl })),
    ...(input.routes ?? []).map((r) => ({ url: r.path, method: "GET", sourceUrl: null })),
  ];

  for (const t of allTargets) {
    // IDOR / BOLA Surface
    if (/\/(?::id|\{id\}|\d{2,})(?:\/|$)|[?&](?:id|user_?id|account_?id|order_?id|invoice_?id|doc_?id)=/i.test(t.url)) {
      add({
        category: "idor-bola",
        cwe: "CWE-639",
        owasp: "A01:2021 Broken Access Control",
        confidence: "inferred",
        severity: "medium",
        title: "Potential IDOR / BOLA object-identifier surface",
        detail: "Endpoint or route references an object identifier parameter.",
        remediation: "Verify server-side ownership/authorization checks enforce that the authenticated user owns the requested ID.",
        evidence: `${t.method} ${t.url}`,
        sourceUrl: t.sourceUrl,
        line: null,
        column: null,
      });
    }

    // BFLA / Privileged Endpoint Surface
    if (/\/(?:admin|staff|internal|debug|superuser|manage)(?:\/|$)/i.test(t.url)) {
      add({
        category: "bfla",
        cwe: "CWE-285",
        owasp: "A01:2021 Broken Access Control",
        confidence: "inferred",
        severity: "medium",
        title: "Privileged/admin endpoint referenced in public surface",
        detail: "An administrative or internal route path is referenced in public resources.",
        remediation: "Ensure strict server-side role/function-level authorization rejects non-privileged callers (401/403).",
        evidence: `${t.method} ${t.url}`,
        sourceUrl: t.sourceUrl,
        line: null,
        column: null,
      });
    }

    // SSRF Surface
    if (/[?&](?:url|uri|webhook|callback|proxy|fetch|dest|imageUrl|feed)=/i.test(t.url)) {
      add({
        category: "ssrf-surface",
        cwe: "CWE-918",
        owasp: "A10:2021 Server-Side Request Forgery",
        confidence: "inferred",
        severity: "medium",
        title: "Potential SSRF URL-fetching parameter surface",
        detail: "Endpoint accepts a URL/webhook/proxy parameter.",
        remediation: "Validate target hosts against an allowlist and block private/loopback/cloud-metadata IP ranges server-side.",
        evidence: `${t.method} ${t.url}`,
        sourceUrl: t.sourceUrl,
        line: null,
        column: null,
      });
    }

    // SQLi / Legacy Query Surface
    if (/\.(?:php|aspx|jsp|cfm)\?[^#\s]+/i.test(t.url)) {
      add({
        category: "injection-surface",
        cwe: "CWE-89",
        owasp: "A03:2021 Injection",
        confidence: "inferred",
        severity: "low",
        title: "Dynamic server-script query parameter surface",
        detail: "Legacy server-side script endpoint accepts query parameters.",
        remediation: "Ensure all database and system calls use parameterized queries / prepared statements.",
        evidence: `${t.method} ${t.url}`,
        sourceUrl: t.sourceUrl,
        line: null,
        column: null,
      });
    }

    // Path Traversal / LFI Surface
    if (/[?&](?:file|filename|path|page|template|doc|download|include)=/i.test(t.url)) {
      add({
        category: "lfi-traversal",
        cwe: "CWE-22",
        owasp: "A01:2021 Broken Access Control",
        confidence: "inferred",
        severity: "medium",
        title: "Potential Path Traversal / LFI parameter surface",
        detail: "Endpoint accepts a file, path, or template parameter.",
        remediation: "Resolve paths against a fixed base directory and reject '..' or absolute path overrides.",
        evidence: `${t.method} ${t.url}`,
        sourceUrl: t.sourceUrl,
        line: null,
        column: null,
      });
    }

    // Unencrypted WebSocket on HTTPS
    if (isHttps && /^ws:\/\//i.test(t.url)) {
      add({
        category: "websocket-realtime",
        cwe: "CWE-319",
        owasp: "A02:2021 Cryptographic Failures",
        confidence: "observed",
        severity: "medium",
        title: "Unencrypted WebSocket (ws://) on HTTPS target",
        detail: "WebSocket connection uses plaintext ws:// instead of wss://.",
        remediation: "Use encrypted wss:// and authenticate WebSocket handshakes.",
        evidence: t.url,
        sourceUrl: t.sourceUrl,
        line: null,
        column: null,
      });
    }
  }

  // 17. Privileged Realtime Events & GraphQL Mutations
  for (const ev of input.realtimeEvents ?? []) {
    if (/(?:admin|broadcast|delete|impersonate|system)/i.test(ev.event)) {
      add({
        category: "websocket-realtime",
        cwe: "CWE-285",
        owasp: "A01:2021 Broken Access Control",
        confidence: "inferred",
        severity: "low",
        title: `Privileged real-time event name (${ev.event})`,
        detail: `Client bundle references a sensitive ${ev.transport} event.`,
        remediation: "Verify server-side per-event authorization checks on WebSocket/Socket.IO/SignalR handlers.",
        evidence: `${ev.transport}: ${ev.event}`,
        sourceUrl: ev.sourceUrl,
        line: null,
        column: null,
      });
    }
  }

  for (const op of input.graphqlOperations ?? []) {
    if (op.type === "mutation" && /(?:delete|admin|role|permission|promote|reset)/i.test(op.name)) {
      add({
        category: "bfla",
        cwe: "CWE-285",
        owasp: "A01:2021 Broken Access Control",
        confidence: "inferred",
        severity: "low",
        title: `Sensitive GraphQL mutation (${op.name})`,
        detail: "A privileged GraphQL mutation name was extracted from client code.",
        remediation: "Verify resolver-level authorization and disable introspection in production.",
        evidence: `mutation ${op.name}`,
        sourceUrl: op.sourceUrl,
        line: null,
        column: null,
      });
    }
  }

  // 18. Response Header Caching & Stack Version Exposure
  const lowerHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers ?? {})) {
    lowerHeaders[k.toLowerCase()] = v;
  }
  const powered = lowerHeaders["x-powered-by"] ?? lowerHeaders["server"] ?? "";
  if (/(?:php\/\d|apache\/\d|nginx\/\d|express|asp\.net)/i.test(powered)) {
    add({
      category: "stack-exposure",
      cwe: "CWE-200",
      owasp: "A05:2021 Security Misconfiguration",
      confidence: "observed",
      severity: "info",
      title: "Server/runtime version exposed in response headers",
      detail: `Response header discloses backend stack details (${powered.slice(0, 80)}).`,
      remediation: "Suppress versioned Server / X-Powered-By headers and verify the backend runtime is patched.",
      evidence: powered.slice(0, 120),
      sourceUrl: input.targetUrl,
      line: null,
      column: null,
    });
  }

  if (Object.keys(lowerHeaders).length > 0 && !/no-store/i.test(lowerHeaders["cache-control"] ?? "")) {
    add({
      category: "pwa-caching",
      cwe: "CWE-524",
      owasp: "A05:2021 Security Misconfiguration",
      confidence: "inferred",
      severity: "info",
      title: "Cache-Control lacks no-store directive",
      detail: "Observed responses do not set Cache-Control: no-store.",
      remediation: "Ensure authenticated or sensitive API/HTML responses set Cache-Control: no-store and appropriate Vary headers.",
      evidence: `cache-control: ${lowerHeaders["cache-control"] ?? "(absent)"}`,
      sourceUrl: input.targetUrl,
      line: null,
      column: null,
    });
  }

  return results;
}
