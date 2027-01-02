/**
 * Exposure detection (Section 5.5, Phase 7).
 *
 * Heuristic only. A match is a lead, not proof that a value is sensitive.
 * Secret-like values are redacted before they leave this module.
 */

import { redact } from "./redact.ts";

export interface Disclosure {
  category:
    | "source-map-exposure"
    | "config-disclosure"
    | "secret-like"
    | "comment-leak"
    | "source-comment"
    | "security-header"
    | "pii-exposure";
  severity: "info" | "low" | "medium" | "high";
  title: string;
  detail: string;
  evidence: string;
  redacted: boolean;
  /**
   * The unredacted match, kept only so the operator can reveal it on demand in
   * the app (Section 5.5 protected evidence workflow). It is never written to a
   * report or an export. Null when the evidence carries nothing sensitive.
   */
  reveal: string | null;
  sourceUrl?: string | null;
  line?: number | null;
  column?: number | null;
  /** Heuristic confidence score (0-100), weighted by Shannon entropy for secret-like matches. */
  confidenceScore?: number;
}

export interface ExposureResource {
  url: string;
  kind?: string;
  contentType?: string | null;
}

export interface ExposureInput {
  resources: readonly ExposureResource[];
  bodies: Map<string, string>;
  headers?: Record<string, string>;
}

const SECRET_PATTERNS: ReadonlyArray<{ name: string; pattern: RegExp; severity: Disclosure["severity"] }> = [
  { name: "AWS access key", pattern: /AKIA[0-9A-Z]{16}/g, severity: "high" },
  { name: "Google API key", pattern: /AIza[0-9A-Za-z_-]{35}/g, severity: "high" },
  { name: "OpenAI API key", pattern: /sk-(?:proj-)?[A-Za-z0-9_-]{24,}/g, severity: "high" },
  { name: "Stripe key", pattern: /(?:pk|sk)_(?:live|test)_[0-9A-Za-z]{16,}/g, severity: "high" },
  { name: "GitHub token", pattern: /gh[pousr]_[A-Za-z0-9]{20,}/g, severity: "high" },
  { name: "Slack token", pattern: /xox[baprs]-[0-9A-Za-z-]{10,}/g, severity: "high" },
  { name: "Private key block", pattern: /-----BEGIN (?:RSA |EC |OPENSSH |)PRIVATE KEY-----/g, severity: "high" },
  { name: "Hardcoded JWT", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, severity: "medium" },
  {
    name: "Database or broker connection string",
    pattern: /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s"'`<>]{6,160}/gi,
    severity: "high",
  },
  {
    name: "Webhook URL",
    pattern: /https:\/\/(?:hooks\.slack\.com\/services\/[^\s"'`<>]+|discord(?:app)?\.com\/api\/webhooks\/[^\s"'`<>]+|[a-z0-9-]+\.webhook\.office\.com\/[^\s"'`<>]+)/gi,
    severity: "high",
  },
  {
    name: "Generic key or token",
    pattern: /(?:api[_-]?key|secret|token|password)\s*[:=]\s*["'][^"']{8,}["']/gi,
    severity: "high",
  },
];

function lineAndColumn(text: string, index: number | undefined): { line: number | null; column: number | null } {
  if (index === undefined || index < 0) return { line: null, column: null };
  const prefix = text.slice(0, index);
  const lines = prefix.split("\n");
  return {
    line: lines.length,
    column: (lines[lines.length - 1]?.length ?? 0) + 1,
  };
}

const CONFIG_KEYS = ["apiUrl", "api_base", "environment", "debug", "featureFlag", "endpoint"];

/** Shannon entropy in bits per character. Higher values indicate random/secret-like strings. */
export function shannonEntropy(value: string): number {
  if (value.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const ch of value) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    entropy -= p * Math.log2(p);
  }
  return Math.round(entropy * 100) / 100;
}

function secretConfidence(secretName: string, rawMatch: string): { score: number; downgraded: boolean } {
  const highSpecificity = /AWS access key|Google API key|OpenAI API key|Stripe key|GitHub token|Slack token|Private key|Database or broker|Webhook URL/i.test(
    secretName,
  );
  const valPart = rawMatch.includes(":") || rawMatch.includes("=")
    ? rawMatch.replace(/^[^:=]+[:=]\s*["']?/, "").replace(/["']$/, "")
    : rawMatch;
  const entropy = shannonEntropy(valPart);
  if (highSpecificity) {
    return { score: Math.min(98, Math.max(82, Math.round(entropy * 20))), downgraded: false };
  }
  if (entropy < 3.0) {
    return { score: Math.max(20, Math.round(entropy * 12)), downgraded: true };
  }
  return { score: Math.min(90, Math.max(45, Math.round(entropy * 18))), downgraded: false };
}

function addUnique(rows: Disclosure[], row: Disclosure): void {
  const exists = rows.some(
    (entry) =>
      entry.category === row.category &&
      entry.title === row.title &&
      entry.evidence === row.evidence &&
      (entry.sourceUrl ?? null) === (row.sourceUrl ?? null),
  );
  if (!exists) {
    rows.push(row);
  }
}

export function analyseExposure(input: ExposureInput): Disclosure[] {
  const findings: Disclosure[] = [];
  const headerText = Object.entries(input.headers ?? {})
    .map(([name, value]) => `${name}: ${value}`)
    .join("\n");

  for (const resource of input.resources) {
    if (/\.map(?:[?#]|$)/i.test(resource.url)) {
      addUnique(findings, {
        category: "source-map-exposure",
        severity: "medium",
        title: "Public source map reference",
        detail: "A source map is referenced by a public resource.",
        evidence: resource.url,
        redacted: false,
        reveal: null,
        sourceUrl: resource.url,
        line: null,
        column: null,
      });
    }

    if (/\/wp-json\/wp\/v2\/users\b/i.test(resource.url)) {
      addUnique(findings, {
        category: "config-disclosure",
        severity: "medium",
        title: "WordPress REST users endpoint referenced",
        detail: "The /wp-json/wp/v2/users endpoint was observed. Verify whether unauthenticated user enumeration is restricted.",
        evidence: resource.url,
        redacted: false,
        reveal: null,
        sourceUrl: resource.url,
        line: null,
        column: null,
      });
    }

    if (/\/wp-content\/debug\.log(?:[?#]|$)/i.test(resource.url)) {
      addUnique(findings, {
        category: "config-disclosure",
        severity: "high",
        title: "WordPress debug.log reference observed",
        detail: "A reference to wp-content/debug.log was observed; publicly readable debug logs can expose stack traces and secrets.",
        evidence: resource.url,
        redacted: false,
        reveal: null,
        sourceUrl: resource.url,
        line: null,
        column: null,
      });
    }

    const body = input.bodies.get(resource.url);
    if (body === undefined) {
      continue;
    }

    const wpGenerator = /<meta\b[^>]*name\s*=\s*["']generator["'][^>]*content\s*=\s*["'](WordPress\s+[0-9][^"']*)["'][^>]*>/i.exec(body);
    if (wpGenerator !== null) {
      const loc = lineAndColumn(body, wpGenerator.index);
      addUnique(findings, {
        category: "config-disclosure",
        severity: "info",
        title: "WordPress version disclosed in generator meta tag",
        detail: "The HTML generator meta tag exposes the exact WordPress version.",
        evidence: wpGenerator[1],
        redacted: false,
        reveal: null,
        sourceUrl: resource.url,
        line: loc.line,
        column: loc.column,
      });
    }

    const wpPingback = /<link\b[^>]*rel\s*=\s*["']pingback["'][^>]*href\s*=\s*["']([^"']*xmlrpc\.php[^"']*)["'][^>]*>/i.exec(body);
    if (wpPingback !== null) {
      const loc = lineAndColumn(body, wpPingback.index);
      addUnique(findings, {
        category: "config-disclosure",
        severity: "low",
        title: "WordPress XML-RPC pingback link advertised",
        detail: "HTML advertises an xmlrpc.php pingback endpoint. Disable XML-RPC if unused to reduce brute-force and pingback abuse surface.",
        evidence: wpPingback[1],
        redacted: false,
        reveal: null,
        sourceUrl: resource.url,
        line: loc.line,
        column: loc.column,
      });
    }

    const sourceMap = /\/\/[#@]\s*sourceMappingURL=(\S+)/i.exec(body);
    if (sourceMap !== null) {
      const loc = lineAndColumn(body, sourceMap.index);
      addUnique(findings, {
        category: "source-map-exposure",
        severity: "medium",
        title: "Source map comment in JavaScript",
        detail: "A public script points at a source map.",
        evidence: sourceMap[1],
        redacted: false,
        reveal: null,
        sourceUrl: resource.url,
        line: loc.line,
        column: loc.column,
      });
    }

    for (const secret of SECRET_PATTERNS) {
      for (const match of body.matchAll(secret.pattern)) {
        if (
          secret.name === "Generic key or token" &&
          /is required|must be|do not match|enter your|invalid password/i.test(match[0])
        ) {
          continue;
        }
        const loc = lineAndColumn(body, match.index);
        const conf = secretConfidence(secret.name, match[0]);
        const effectiveSeverity: Disclosure["severity"] =
          conf.downgraded && secret.severity === "high" ? "medium" : secret.severity;
        addUnique(findings, {
          category: "secret-like",
          severity: effectiveSeverity,
          title: `Possible ${secret.name}`,
          detail: "A string looks like a credential. Verify it before you trust it.",
          evidence: redact(match[0]),
          redacted: true,
          reveal: match[0],
          sourceUrl: resource.url,
          line: loc.line,
          column: loc.column,
          confidenceScore: conf.score,
        });
      }
    }

    for (const match of body.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1|staging\.|dev\.|uat\.|internal\.)[^\s"'`<>]{3,120}/gi)) {
      const loc = lineAndColumn(body, match.index);
      addUnique(findings, {
        category: "config-disclosure",
        severity: "low",
        title: "Internal or staging URL reference",
        detail: "A public resource references a localhost, staging, dev, or internal URL.",
        evidence: match[0],
        redacted: false,
        reveal: null,
        sourceUrl: resource.url,
        line: loc.line,
        column: loc.column,
      });
    }

    for (const match of body.matchAll(/https:\/\/[a-f0-9]{16,}@[^\s"'`/]+\.ingest\.sentry\.io\/\d+/gi)) {
      const loc = lineAndColumn(body, match.index);
      addUnique(findings, {
        category: "config-disclosure",
        severity: "low",
        title: "Sentry DSN reference",
        detail: "A public resource exposes a Sentry error-tracking DSN.",
        evidence: match[0],
        redacted: false,
        reveal: null,
        sourceUrl: resource.url,
        line: loc.line,
        column: loc.column,
      });
    }

    for (const match of body.matchAll(/https?:\/\/(?:[a-z0-9.-]+\.s3[.-][a-z0-9.-]*amazonaws\.com|storage\.googleapis\.com\/[a-z0-9._-]+|[a-z0-9-]+\.blob\.core\.windows\.net|[a-z0-9-]+\.firebaseio\.com)[^\s"'`<>]*/gi)) {
      const loc = lineAndColumn(body, match.index);
      addUnique(findings, {
        category: "config-disclosure",
        severity: "low",
        title: "Cloud storage or database URL",
        detail: "A public resource references a cloud storage bucket or Firebase endpoint.",
        evidence: match[0].slice(0, 160),
        redacted: false,
        reveal: null,
        sourceUrl: resource.url,
        line: loc.line,
        column: loc.column,
      });
    }

    for (const match of body.matchAll(/\b(?:enableMockAuth|bypassCaptcha|isTestMode|DEBUG_MODE|REACT_APP_[A-Z0-9_]+|NEXT_PUBLIC_[A-Z0-9_]+|VITE_[A-Z0-9_]+)\s*[:=]\s*(?:true|["'][^"']{2,80}["'])/g)) {
      const loc = lineAndColumn(body, match.index);
      addUnique(findings, {
        category: "config-disclosure",
        severity: "low",
        title: "Debug flag or baked environment variable",
        detail: "A bundle or page contains a debug flag or build-time environment variable.",
        evidence: match[0].slice(0, 160),
        redacted: false,
        reveal: null,
        sourceUrl: resource.url,
        line: loc.line,
        column: loc.column,
      });
    }

    for (const match of body.matchAll(/["'`](\/(?:graphiql|playground|altair|swagger-ui|api-docs|swagger\.json|openapi\.json)(?:[/?#][^"'`\s]*)?)["'`]/gi)) {
      const loc = lineAndColumn(body, match.index);
      addUnique(findings, {
        category: "config-disclosure",
        severity: "low",
        title: "API documentation or GraphQL playground path",
        detail: "A public resource references an API explorer or schema path.",
        evidence: match[1],
        redacted: false,
        reveal: null,
        sourceUrl: resource.url,
        line: loc.line,
        column: loc.column,
      });
    }

    for (const match of body.matchAll(/(?:at Object\.<anonymous>|Traceback \(most recent call last\)|SqlException|PDOException|__webpack_error__)/g)) {
      const loc = lineAndColumn(body, match.index);
      addUnique(findings, {
        category: "config-disclosure",
        severity: "medium",
        title: "Stack trace or debug error marker",
        detail: "A response contains text resembling a server or bundler stack trace.",
        evidence: match[0],
        redacted: false,
        reveal: null,
        sourceUrl: resource.url,
        line: loc.line,
        column: loc.column,
      });
    }

    for (const match of body.matchAll(/\b[a-z0-9._%+-]+@(?:example\.com|test\.com|localhost|mailinator\.com|yopmail\.com)\b/gi)) {
      const loc = lineAndColumn(body, match.index);
      addUnique(findings, {
        category: "comment-leak",
        severity: "info",
        title: "Test or placeholder email address",
        detail: "A public resource contains a test or disposable-domain email address.",
        evidence: match[0],
        redacted: false,
        reveal: null,
        sourceUrl: resource.url,
        line: loc.line,
        column: loc.column,
      });
    }

    for (const match of body.matchAll(/<(?:script|link)\b[^>]*(?:src|href)\s*=\s*["'](https?:\/\/[^"']+)["'][^>]*>/gi)) {
      const tag = match[0];
      if (/^<link\b/i.test(tag) && !/rel\s*=\s*["'][^"']*stylesheet/i.test(tag)) continue;
      if (!/\bintegrity\s*=/i.test(tag)) {
        const loc = lineAndColumn(body, match.index);
        addUnique(findings, {
          category: "security-header",
          severity: "info",
          title: "External asset missing Subresource Integrity (SRI)",
          detail: "An external script or stylesheet tag does not declare an integrity attribute.",
          evidence: match[1],
          redacted: false,
          reveal: null,
          sourceUrl: resource.url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    if (resource.kind === "html" || resource.kind === "other" || body.trimStart().startsWith("{")) {
      const piiEmails = [
        ...new Set(
          Array.from(body.matchAll(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g), (m) => m[0]).filter(
            (e) => !/@(?:example\.com|test\.com|localhost|w3\.org|schema\.org)$/i.test(e),
          ),
        ),
      ];
      if (piiEmails.length >= 2) {
        addUnique(findings, {
          category: "pii-exposure",
          severity: "low",
          title: "Multiple email addresses in public response",
          detail: `Found ${piiEmails.length} distinct email addresses in a public document.`,
          evidence: redact(piiEmails.slice(0, 3).join(", ")),
          redacted: true,
          reveal: piiEmails.slice(0, 10).join(", "),
          sourceUrl: resource.url,
          line: 1,
          column: 1,
        });
      }

      for (const m of body.matchAll(/\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/g)) {
        const loc = lineAndColumn(body, m.index);
        addUnique(findings, {
          category: "pii-exposure",
          severity: "low",
          title: "Internal RFC1918 IP address in response",
          detail: "A public response contains a private IPv4 address.",
          evidence: m[0],
          redacted: false,
          reveal: null,
          sourceUrl: resource.url,
          line: loc.line,
          column: loc.column,
        });
      }
    }

    if (resource.kind === "css" || /\.css(?:[?#]|$)/i.test(resource.url)) {
      for (const match of body.matchAll(/\/\*([\s\S]*?)\*\//g)) {
        if (/internal|todo|fixme|staging|debug|hack/i.test(match[1])) {
          const loc = lineAndColumn(body, match.index);
          addUnique(findings, {
            category: "source-comment",
            severity: "info",
            title: "CSS comment with internal wording",
            detail: "A stylesheet comment contains a word that may describe an internal detail.",
            evidence: match[1].trim().slice(0, 200),
            redacted: false,
            reveal: null,
            sourceUrl: resource.url,
            line: loc.line,
            column: loc.column,
            confidenceScore: 30,
          });
        }
      }
    }

    const trimmed = body.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const value = JSON.parse(trimmed) as Record<string, unknown>;
        const keys = Object.keys(value).filter((key) => CONFIG_KEYS.some((entry) => key.toLowerCase().includes(entry.toLowerCase())));
        if (keys.length > 0) {
          addUnique(findings, {
            category: "config-disclosure",
            severity: "low",
            title: "Public configuration object",
            detail: `The resource exposes configuration keys: ${keys.join(", ")}.`,
            evidence: resource.url,
            redacted: false,
            reveal: null,
            sourceUrl: resource.url,
            line: 1,
            column: 1,
          });
        }
      } catch {
        // Not JSON. The other rules still apply.
      }
    }

    for (const match of body.matchAll(/<!--([\s\S]*?)-->/g)) {
      if (/internal|todo|fixme|staging|debug/i.test(match[1])) {
        const loc = lineAndColumn(body, match.index);
        addUnique(findings, {
          category: "source-comment",
          severity: "info",
          title: "HTML comment with internal wording",
          detail: "An HTML comment contains a word that may describe an internal detail.",
          evidence: match[1].trim().slice(0, 200),
          redacted: false,
          reveal: null,
          sourceUrl: resource.url,
          line: loc.line,
          column: loc.column,
          confidenceScore: 30,
        });
      }
    }

    // Heuristic clues in JS/TS comments can be useful during authorized review,
    // but are intentionally low confidence and are hidden by default in Findings.
    if (resource.kind === "js" || /\.(?:m?js|jsx|tsx?)(?:[?#]|$)/i.test(resource.url)) {
      const commentPattern = /\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\r\n]*/gm;
      for (const match of body.matchAll(commentPattern)) {
        const comment = match[0].replace(/^\//, "").replace(/\*\/$/, "").trim();
        if (!/\b(?:todo|fixme|internal|staging|debug|temporary|remove before|password|secret|admin|bypass|disabled|deprecated|do not deploy)\b/i.test(comment)) continue;
        const loc = lineAndColumn(body, match.index);
        addUnique(findings, {
          category: "source-comment",
          severity: "info",
          title: "Source comment may contain an internal clue",
          detail: "A source comment contains wording that may help explain internal behavior. Comment text is contextual evidence only and can be stale or misleading.",
          evidence: comment.slice(0, 200),
          redacted: false,
          reveal: null,
          sourceUrl: resource.url,
          line: loc.line,
          column: loc.column,
          confidenceScore: 25,
        });
      }
    }
  }

  if (/server|powered-by|x-aspnet-version/i.test(headerText)) {
    addUnique(findings, {
      category: "config-disclosure",
      severity: "info",
      title: "Framework header",
      detail: "A response header names the server or framework.",
      evidence: headerText.slice(0, 200),
      redacted: false,
      reveal: null,
    });
  }

  // Passive security-header posture checks when response headers were observed.
  const rawHeaders = input.headers ?? {};
  const headerKeys = Object.keys(rawHeaders);
  if (headerKeys.length > 0) {
    const lowerHeaders: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawHeaders)) {
      lowerHeaders[key.toLowerCase()] = value;
    }

    const csp = lowerHeaders["content-security-policy"];
    if (csp === undefined || csp.trim() === "") {
      addUnique(findings, {
        category: "security-header",
        severity: "low",
        title: "Missing Content-Security-Policy header",
        detail: "No Content-Security-Policy header was observed on the scanned responses.",
        evidence: "content-security-policy: (absent)",
        redacted: false,
        reveal: null,
      });
    } else if (/unsafe-inline|unsafe-eval/i.test(csp)) {
      addUnique(findings, {
        category: "security-header",
        severity: "low",
        title: "Permissive Content-Security-Policy",
        detail: "The Content-Security-Policy includes unsafe-inline or unsafe-eval.",
        evidence: `content-security-policy: ${csp.slice(0, 160)}`,
        redacted: false,
        reveal: null,
      });
    }

    if (lowerHeaders["strict-transport-security"] === undefined) {
      addUnique(findings, {
        category: "security-header",
        severity: "info",
        title: "Missing Strict-Transport-Security header",
        detail: "No HSTS header was observed on the scanned responses.",
        evidence: "strict-transport-security: (absent)",
        redacted: false,
        reveal: null,
      });
    }

    const hasFrameAncestors = csp !== undefined && /frame-ancestors/i.test(csp);
    if (lowerHeaders["x-frame-options"] === undefined && !hasFrameAncestors) {
      addUnique(findings, {
        category: "security-header",
        severity: "low",
        title: "Missing clickjacking protection header",
        detail: "Neither X-Frame-Options nor CSP frame-ancestors was observed.",
        evidence: "x-frame-options: (absent)",
        redacted: false,
        reveal: null,
      });
    }

    if (lowerHeaders["referrer-policy"] === undefined) {
      addUnique(findings, {
        category: "security-header",
        severity: "info",
        title: "Missing Referrer-Policy header",
        detail: "No Referrer-Policy header was observed on the scanned responses.",
        evidence: "referrer-policy: (absent)",
        redacted: false,
        reveal: null,
      });
    }

    const corsOrigin = lowerHeaders["access-control-allow-origin"];
    if (corsOrigin !== undefined && corsOrigin.trim() === "*") {
      addUnique(findings, {
        category: "security-header",
        severity: "medium",
        title: "Wildcard CORS header",
        detail: "Access-Control-Allow-Origin is set to '*', allowing any origin to read responses.",
        evidence: `access-control-allow-origin: ${corsOrigin}`,
        redacted: false,
        reveal: null,
      });
    }

    const xPingback = lowerHeaders["x-pingback"];
    if (xPingback !== undefined && xPingback.trim() !== "") {
      addUnique(findings, {
        category: "security-header",
        severity: "low",
        title: "WordPress XML-RPC X-Pingback header exposed",
        detail: "The X-Pingback header advertises xmlrpc.php; disable XML-RPC pingbacks if not required.",
        evidence: `x-pingback: ${xPingback.slice(0, 140)}`,
        redacted: false,
        reveal: null,
      });
    }

    const setCookie = lowerHeaders["set-cookie"];
    if (setCookie !== undefined && setCookie.trim() !== "") {
      const missingFlags: string[] = [];
      if (!/\bhttponly\b/i.test(setCookie)) missingFlags.push("HttpOnly");
      if (!/\bsecure\b/i.test(setCookie)) missingFlags.push("Secure");
      if (!/\bsamesite\b/i.test(setCookie)) missingFlags.push("SameSite");
      if (missingFlags.length > 0) {
        addUnique(findings, {
          category: "security-header",
          severity: "low",
          title: "Cookie missing security attributes",
          detail: `Set-Cookie header is missing: ${missingFlags.join(", ")}.`,
          evidence: `set-cookie: ${setCookie.split(";")[0]?.slice(0, 100) ?? "(cookie)"}`,
          redacted: false,
          reveal: null,
        });
      }
    }
  }

  // Cross-file deduplication: if the same finding appears in both a compiled
  // bundle and its unpacked `.map#...` source, keep the source-map location.
  const deduped: Disclosure[] = [];
  const byKey = new Map<string, number>();
  for (const item of findings) {
    const sig = `${item.category}|${item.title}|${item.reveal ?? item.evidence}`;
    const existingIdx = byKey.get(sig);
    if (existingIdx === undefined) {
      byKey.set(sig, deduped.length);
      deduped.push(item);
      continue;
    }
    const existing = deduped[existingIdx];
    const existingIsMap = Boolean(existing.sourceUrl && existing.sourceUrl.includes(".map#"));
    const currentIsMap = Boolean(item.sourceUrl && item.sourceUrl.includes(".map#"));
    if (!existingIsMap && currentIsMap) {
      deduped[existingIdx] = {
        ...item,
        detail: item.detail.includes("(also seen in compiled bundle)")
          ? item.detail
          : `${item.detail} (also seen in compiled bundle)`,
      };
    } else if (existingIsMap && !currentIsMap) {
      if (!existing.detail.includes("(also seen in compiled bundle)")) {
        deduped[existingIdx] = { ...existing, detail: `${existing.detail} (also seen in compiled bundle)` };
      }
    }
  }

  return deduped;
}
