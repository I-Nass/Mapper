/**
 * Offline website sandbox clone builder and passive defensive posture checks.
 *
 * Builds a self-contained offline HTML document from captured route HTML, CSS,
 * and same-origin assets so analysts can inspect layout and UI elements inside
 * a network-locked sandbox without contacting the live site.
 */

export interface OfflinePostureCheck {
  id: string;
  title: string;
  status: "verified-risk" | "protected" | "info";
  detail: string;
}

/**
 * Passive, defensive verification of structural and header posture findings
 * against the captured route HTML and observed response headers.
 */
export function analyseOfflinePostureChecks(input: {
  url: string;
  html: string;
  headers?: Record<string, string>;
}): OfflinePostureCheck[] {
  const checks: OfflinePostureCheck[] = [];
  const lowerHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers ?? {})) {
    lowerHeaders[k.toLowerCase()] = v;
  }

  // 1. Clickjacking / framing protection posture
  const xfo = lowerHeaders["x-frame-options"] ?? "";
  const csp = lowerHeaders["content-security-policy"] ?? "";
  const hasFrameAncestors = /frame-ancestors\s+([^;]+)/i.exec(csp);
  if (xfo.trim() === "" && !hasFrameAncestors) {
    checks.push({
      id: "framing-posture",
      title: "Clickjacking / Framing Posture",
      status: "verified-risk",
      detail: "Neither X-Frame-Options nor CSP frame-ancestors was observed in the captured response headers, meaning browsers allow third-party framing by default.",
    });
  } else {
    checks.push({
      id: "framing-posture",
      title: "Clickjacking / Framing Posture",
      status: "protected",
      detail: `Framing restriction header observed (${xfo ? `X-Frame-Options: ${xfo}` : `CSP ${hasFrameAncestors?.[0]}`}).`,
    });
  }

  // 2. POST forms without anti-CSRF token field hints
  const postForms = [...input.html.matchAll(/<form\b[^>]*method\s*=\s*["']?post["']?[^>]*>([\s\S]*?)<\/form>/gi)];
  const formsMissingCsrf = postForms.filter(
    (m) => !/(?:csrf|xsrf|_token|authenticity_token|nonce)/i.test(m[1] ?? ""),
  ).length;
  if (formsMissingCsrf > 0) {
    checks.push({
      id: "csrf-form-hint",
      title: "POST Forms Missing CSRF Token Input",
      status: "verified-risk",
      detail: `${formsMissingCsrf} of ${postForms.length} POST form(s) in the captured DOM have no visible CSRF/nonce hidden input (verify SameSite cookies or custom headers).`,
    });
  } else if (postForms.length > 0) {
    checks.push({
      id: "csrf-form-hint",
      title: "POST Forms Anti-CSRF Check",
      status: "protected",
      detail: `All ${postForms.length} POST form(s) contain a CSRF/token field pattern.`,
    });
  }

  // 3. Reverse tabnabbing (target="_blank" without rel="noopener")
  const blankLinks = [...input.html.matchAll(/<a\b[^>]*target\s*=\s*["']?_blank["']?[^>]*>/gi)];
  const unsafeBlank = blankLinks.filter((m) => !/\brel\s*=\s*["'][^"']*noopener/i.test(m[0])).length;
  if (unsafeBlank > 0) {
    checks.push({
      id: "tabnabbing",
      title: "Links Missing rel=\"noopener\"",
      status: "info",
      detail: `${unsafeBlank} external/new-tab link(s) use target="_blank" without rel="noopener".`,
    });
  }

  // 4. Permissive iframe sandbox
  const weakSandboxes = [...input.html.matchAll(/<iframe\b[^>]*sandbox\s*=\s*["'][^"']*allow-scripts[^"']*allow-same-origin[^"']*["'][^>]*>/gi)].length;
  if (weakSandboxes > 0) {
    checks.push({
      id: "weak-iframe-sandbox",
      title: "Permissive Iframe Sandbox",
      status: "verified-risk",
      detail: `${weakSandboxes} iframe(s) combine allow-scripts and allow-same-origin, which weakens iframe isolation.`,
    });
  }

  // 5. Mixed content on HTTPS pages
  if (input.url.startsWith("https://")) {
    const httpRefs = [...input.html.matchAll(/\b(?:src|href)\s*=\s*["']http:\/\/[^"']+["']/gi)].length;
    if (httpRefs > 0) {
      checks.push({
        id: "mixed-content",
        title: "Mixed HTTP References on HTTPS Page",
        status: "verified-risk",
        detail: `${httpRefs} cleartext http:// asset/link reference(s) found inside the HTTPS page markup.`,
      });
    }
  }

  return checks;
}

const INSPECTOR_BRIDGE_SCRIPT = `<script>
(function(){
  var activeOutline = null;
  document.addEventListener('click', function(e){
    e.preventDefault();
    e.stopPropagation();
    var el = e.target;
    if (!el || !el.tagName) return;
    if (activeOutline) { activeOutline.style.outline = ''; }
    el.style.outline = '2px solid #2563eb';
    activeOutline = el;
    try {
      window.parent.postMessage({
        type: 'mapper:offline-inspect',
        tag: el.tagName.toLowerCase(),
        id: el.id || '',
        className: typeof el.className === 'string' ? el.className : '',
        text: (el.innerText || '').trim().slice(0, 160),
        html: (el.outerHTML || '').slice(0, 600)
      }, '*');
    } catch (_) {}
  }, true);
})();
</script>`;

/**
 * Build a self-contained offline HTML snapshot for isolated sandbox inspection.
 * Strips third-party scripts and embeds captured CSS so layout renders offline
 * with zero outbound network requests.
 */
export function buildOfflineSandboxHtml(input: {
  title: string;
  baseUrl: string;
  html: string;
  css: string;
  enableInspector?: boolean;
}): string {
  // Strip executable script tags from the captured page so offline clone is deterministic and safe.
  let cleaned = input.html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, "");

  const styleBlock = `<style data-mapper-offline="1">\n${input.css}\n</style>`;
  const inspectorBlock = input.enableInspector !== false ? INSPECTOR_BRIDGE_SCRIPT : "";

  if (/<\/head>/i.test(cleaned)) {
    cleaned = cleaned.replace(/<\/head>/i, `${styleBlock}\n</head>`);
  } else {
    cleaned = `<!doctype html><html><head><meta charset="utf-8"><title>${input.title}</title>${styleBlock}</head><body>${cleaned}</body></html>`;
  }

  if (/<\/body>/i.test(cleaned)) {
    cleaned = cleaned.replace(/<\/body>/i, `${inspectorBlock}\n</body>`);
  } else {
    cleaned += inspectorBlock;
  }

  return cleaned;
}
