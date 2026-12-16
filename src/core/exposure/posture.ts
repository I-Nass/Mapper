/**
 * Passive posture helpers: HTTP header grading (A-F), external origin discovery,
 * WCAG accessibility audit, and SEO/JSON-LD metadata extraction.
 */

export interface HeaderGradeCheck {
  header: string;
  present: boolean;
  note: string;
}

export interface HeaderGradeResult {
  grade: "A" | "B" | "C" | "D" | "F";
  score: number;
  checks: HeaderGradeCheck[];
}

export function gradeSecurityHeaders(headers: Record<string, string> | undefined): HeaderGradeResult {
  const lower: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers ?? {})) {
    lower[k.toLowerCase()] = v;
  }

  const required = [
    { name: "content-security-policy", label: "Content-Security-Policy", points: 25 },
    { name: "strict-transport-security", label: "Strict-Transport-Security", points: 20 },
    { name: "x-frame-options", label: "X-Frame-Options", points: 15 },
    { name: "x-content-type-options", label: "X-Content-Type-Options", points: 15 },
    { name: "referrer-policy", label: "Referrer-Policy", points: 15 },
    { name: "permissions-policy", label: "Permissions-Policy", points: 10 },
  ];

  let score = 0;
  const checks: HeaderGradeCheck[] = [];
  for (const item of required) {
    const val = lower[item.name];
    const present = val !== undefined && val.trim() !== "";
    if (present) score += item.points;
    checks.push({
      header: item.label,
      present,
      note: present ? val.slice(0, 120) : "Absent",
    });
  }

  if (lower["access-control-allow-origin"]?.trim() === "*") {
    score = Math.max(0, score - 15);
    checks.push({ header: "Access-Control-Allow-Origin", present: true, note: "Wildcard '*' (-15)" });
  }

  const grade: HeaderGradeResult["grade"] =
    score >= 90 ? "A" : score >= 75 ? "B" : score >= 55 ? "C" : score >= 35 ? "D" : "F";
  return { grade, score, checks };
}

export interface CspAnalysis {
  directives: Record<string, string[]>;
  weaknesses: string[];
}

export function analyseCsp(csp: string | undefined): CspAnalysis | null {
  if (!csp || csp.trim() === "") return null;
  const directives: Record<string, string[]> = {};
  const weaknesses: string[] = [];

  for (const part of csp.split(";")) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const name = tokens[0].toLowerCase();
    const values = tokens.slice(1);
    directives[name] = values;

    if (values.includes("'unsafe-inline'")) {
      weaknesses.push(`${name} allows 'unsafe-inline'`);
    }
    if (values.includes("'unsafe-eval'")) {
      weaknesses.push(`${name} allows 'unsafe-eval'`);
    }
    if (values.includes("*")) {
      weaknesses.push(`${name} allows wildcard '*'`);
    }
    if ((name === "script-src" || name === "default-src") && values.some((v) => v === "data:" || v === "http:")) {
      weaknesses.push(`${name} allows insecure scheme (data: or http:)`);
    }
  }

  if (!directives["object-src"]) {
    weaknesses.push("object-src directive is missing");
  }
  if (!directives["frame-ancestors"]) {
    weaknesses.push("frame-ancestors directive is missing");
  }

  return { directives, weaknesses };
}

export interface ExternalOriginInfo {
  origin: string;
  host: string;
  kind: "sibling-subdomain" | "third-party" | "csp-directive";
  sources: string[];
}

export function extractExternalOrigins(
  targetUrl: string,
  resources: ReadonlyArray<{ url: string }>,
  headers: Record<string, string> = {},
): ExternalOriginInfo[] {
  let targetHost = "";
  let rootDomain = "";
  try {
    targetHost = new URL(targetUrl).hostname.toLowerCase();
    const parts = targetHost.split(".");
    rootDomain = parts.length >= 2 ? parts.slice(-2).join(".") : targetHost;
  } catch {
    return [];
  }

  const map = new Map<string, ExternalOriginInfo>();
  const add = (rawUrl: string, kindHint?: ExternalOriginInfo["kind"], source = "resource"): void => {
    try {
      const u = new URL(rawUrl);
      const host = u.hostname.toLowerCase();
      if (host === targetHost) return;
      const isSibling = rootDomain !== "" && (host.endsWith(`.${rootDomain}`) || host === rootDomain);
      const kind = kindHint ?? (isSibling ? "sibling-subdomain" : "third-party");
      const existing = map.get(u.origin);
      if (existing) {
        if (!existing.sources.includes(source)) existing.sources.push(source);
      } else {
        map.set(u.origin, { origin: u.origin, host, kind, sources: [source] });
      }
    } catch {
      // Ignore non-URLs.
    }
  };

  for (const r of resources) {
    add(r.url, undefined, "resource");
  }

  const csp = headers["content-security-policy"] ?? headers["Content-Security-Policy"] ?? "";
  for (const m of csp.matchAll(/https?:\/\/[^\s;'"]+/gi)) {
    add(m[0], "csp-directive", "CSP");
  }

  return [...map.values()].sort((a, b) => a.host.localeCompare(b.host));
}

export interface AccessibilityIssue {
  rule: string;
  severity: "info" | "low" | "medium";
  detail: string;
}

export function auditAccessibility(html: string): AccessibilityIssue[] {
  if (html.trim() === "") return [];
  const issues: AccessibilityIssue[] = [];

  if (!/<html\b[^>]*\blang\s*=/i.test(html)) {
    issues.push({ rule: "html-has-lang", severity: "low", detail: "Missing lang attribute on <html>." });
  }
  if (!/<title\b[^>]*>[^<]+<\/title>/i.test(html)) {
    issues.push({ rule: "document-title", severity: "low", detail: "Missing or empty <title> element." });
  }

  const imgsWithoutAlt = Array.from(html.matchAll(/<img\b[^>]*>/gi)).filter((m) => !/\balt\s*=/i.test(m[0]));
  if (imgsWithoutAlt.length > 0) {
    issues.push({
      rule: "image-alt",
      severity: "medium",
      detail: `${imgsWithoutAlt.length} <img> element(s) missing alt attribute.`,
    });
  }

  const inputs = Array.from(html.matchAll(/<input\b[^>]*>/gi)).filter(
    (m) => !/type\s*=\s*["'](?:hidden|submit|button)["']/i.test(m[0]) && !/\baria-label\s*=|\bid\s*=/i.test(m[0]),
  );
  if (inputs.length > 0) {
    issues.push({
      rule: "input-label",
      severity: "low",
      detail: `${inputs.length} <input> element(s) lack id or aria-label for accessible labeling.`,
    });
  }

  const headings = Array.from(html.matchAll(/<h([1-6])\b/gi), (m) => Number(m[1]));
  for (let i = 1; i < headings.length; i++) {
    if (headings[i] - headings[i - 1] > 1) {
      issues.push({
        rule: "heading-order",
        severity: "info",
        detail: `Heading level skipped from <h${headings[i - 1]}> to <h${headings[i]}>.`,
      });
      break;
    }
  }

  return issues;
}

export interface SeoMetadata {
  title: string | null;
  description: string | null;
  canonical: string | null;
  openGraph: Record<string, string>;
  twitter: Record<string, string>;
  hreflangs: Array<{ lang: string; href: string }>;
  jsonLdCount: number;
}

export function extractSeoMetadata(html: string): SeoMetadata {
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const canonicalMatch = /<link\b[^>]*rel\s*=\s*["']canonical["'][^>]*href\s*=\s*["']([^"']+)["']/i.exec(html);
  const descMatch = /<meta\b[^>]*name\s*=\s*["']description["'][^>]*content\s*=\s*["']([^"']*)["']/i.exec(html);

  const openGraph: Record<string, string> = {};
  const twitter: Record<string, string> = {};
  for (const m of html.matchAll(/<meta\b[^>]*(?:property|name)\s*=\s*["'](og:[^"']+|twitter:[^"']+)["'][^>]*content\s*=\s*["']([^"']*)["'][^>]*>/gi)) {
    const key = m[1].toLowerCase();
    if (key.startsWith("og:")) openGraph[key] = m[2];
    else twitter[key] = m[2];
  }

  const hreflangs: Array<{ lang: string; href: string }> = [];
  for (const m of html.matchAll(/<link\b[^>]*rel\s*=\s*["']alternate["'][^>]*hreflang\s*=\s*["']([^"']+)["'][^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    hreflangs.push({ lang: m[1], href: m[2] });
  }

  const jsonLdCount = Array.from(html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["']/gi)).length;

  return {
    title: titleMatch ? titleMatch[1].trim() : null,
    description: descMatch ? descMatch[1].trim() : null,
    canonical: canonicalMatch ? canonicalMatch[1].trim() : null,
    openGraph,
    twitter,
    hreflangs,
    jsonLdCount,
  };
}
