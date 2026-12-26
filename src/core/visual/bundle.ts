/**
 * Reconstruction bundle (Section 5.2, Phase 5 extension).
 *
 * Builds one self-contained document for the preview. Three modes:
 *   inert   - the found JavaScript is shown as text. Nothing runs. Default.
 *   css     - the found stylesheets are applied. No code runs.
 *   execute - the found JavaScript is inlined and may run, only after the
 *             operator asks for it. The document carries a strict policy that
 *             blocks every network request, and the frame drops to a throwaway
 *             origin (sandbox without allow-same-origin).
 *
 * The mode never changes the evidence words. An inferred route stays inferred.
 */

import {
  reconstructRoute,
  type Classification,
  type Device,
  type ReconstructionEvidence,
} from "./reconstruct.ts";

export type ReconMode = "inert" | "css" | "execute";

export interface ReconBundleEvidence extends ReconstructionEvidence {
  /** Every stylesheet Mapper found for this route, already fetched. */
  css?: string;
  /** Every script body Mapper found for this route, already fetched. */
  scripts?: string[];
  /**
   * Absolute URLs of media the page references. Their origins are allowed in the
   * preview policy so images and video load from the site itself, in the modes
   * where no found code runs.
   */
  media?: string[];
}

export interface ReconBundle {
  route: string;
  mode: ReconMode;
  /** The full document for the preview frame. */
  document: string;
  classification: Classification;
  missing: string[];
  /** True only when the document is allowed to run script. */
  executed: boolean;
  scriptCount: number;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** CSS cannot run code in a modern engine, but remove the old escape hatches. */
function sanitiseCss(css: string): string {
  return css
    .replace(/@import[^;]*;/gi, "")
    .replace(/expression\s*\(/gi, "(")
    .replace(/javascript:/gi, "");
}

const SYSTEM_FONT_STACK =
  'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const SAFE_FONT_FALLBACK =
  /(system-ui|-apple-system|sans-serif|serif|monospace|cursive|fantasy|Segoe UI|Roboto|Arial|Helvetica)/i;

/**
 * A client-rendered page often names a webfont Mapper never fetched: the remote
 * @import is stripped, so the name resolves to nothing and the engine drops to a
 * serif default, which makes the preview look broken. Where the author gave no
 * safe fallback, append a system stack so text still renders. No network request
 * is added.
 */
function substituteSystemFonts(css: string): string {
  return css.replace(/font-family\s*:\s*([^;}]+)/gi, (match, value: string) => {
    const declared = value.trim();
    if (declared === "") {
      return match;
    }
    const important = /\s*!important\s*$/i.exec(declared);
    const families = (important === null ? declared : declared.slice(0, important.index)).trim();
    const suffix = important === null ? "" : " !important";
    if (families === "" || SAFE_FONT_FALLBACK.test(families)) {
      return match;
    }
    return `font-family: ${families}, ${SYSTEM_FONT_STACK}${suffix}`;
  });
}

/**
 * The frame has an opaque origin, so a relative url() in a stylesheet would
 * resolve against the frame, not the site. Rewrite every url() against the page
 * the evidence came from, so background images and fonts load from the site.
 */
function absolutiseCssUrls(css: string, base: string): string {
  if (base.trim() === "") {
    return css;
  }
  return css.replace(
    /url\(\s*("[^"]*"|'[^']*'|[^'")]*)\s*\)/gi,
    (match, raw: string) => {
      const quote = raw.startsWith('"') || raw.startsWith("'") ? raw[0] : "";
      const value = quote === "" ? raw : raw.slice(1, -1);
      const trimmed = value.trim();
      if (trimmed === "" || trimmed.startsWith("#") || /^(data:|blob:)/i.test(trimmed)) {
        return match;
      }
      try {
        return `url(${quote}${new URL(trimmed, base).toString()}${quote})`;
      } catch {
        return match;
      }
    },
  );
}

/** A literal </script> in a source would end the inline block early. */
function guardScriptEnd(source: string): string {
  return source.replace(/<\/script/gi, "<\\/script");
}

const BASE_STYLE = `
  body { margin: 0; font-family: "Segoe UI", system-ui, sans-serif; color: #252b33; background: #f6f8fb; }
  .mapper-preview { max-width: 960px; margin: 0 auto; padding: 24px; background: #fff; }
  .mapper-preview-tablet { max-width: 720px; }
  .mapper-preview-mobile { max-width: 380px; }
  .mapper-preview header h1 { margin: 0 0 12px; font-size: 1.4rem; }
  .mapper-assets { list-style: none; padding: 0; display: flex; gap: 8px; flex-wrap: wrap; }
  .mapper-assets li { border: 1px solid #d7dde3; border-radius: 6px; padding: 4px 6px; font-size: 0.75rem; }
  .mapper-missing { border: 1px dashed #b9853d; background: #fff8ec; color: #6b4a1d; padding: 8px 10px; border-radius: 6px; }
  .mapper-js-block { max-width: 960px; margin: 0 auto 24px; padding: 0 24px; }
  .mapper-js-block h2 { font-size: 0.9rem; color: #6b4a1d; }
  .mapper-js-source { max-height: 320px; overflow: auto; background: #1f2430; color: #d7dde3; padding: 12px; border-radius: 8px; font-size: 0.72rem; white-space: pre-wrap; word-break: break-word; }
`;

/** The document policy. A meta policy only governs content that follows it. */
export function reconPolicy(mode: ReconMode, origins: readonly string[] = []): string {
  const scriptSrc = mode === "execute" ? "'unsafe-inline'" : "'none'";
  // Media from the site loads only where no found code runs, so nothing can use
  // it to reach the network with data. Execute mode keeps the frame sealed.
  const allowMedia = mode !== "execute" && origins.length > 0;
  const imgSrc = ["data:", "blob:", ...(allowMedia ? origins : [])].join(" ");
  const fontSrc = ["data:", ...(allowMedia ? origins : [])].join(" ");
  const mediaSrc = allowMedia ? origins.join(" ") : "'none'";
  return [
    "default-src 'none'",
    `img-src ${imgSrc}`,
    `font-src ${fontSrc}`,
    `media-src ${mediaSrc}`,
    "style-src 'unsafe-inline'",
    `script-src ${scriptSrc}`,
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function executeBootShim(): string {
  return `<script>
(function () {
  window.__mapperErrors = [];
  window.__mapperEvidence = [];
  var safe = function (value) {
    return String(value == null ? "" : value).slice(0, 180)
      .replace(/((?:token|secret|password|authorization|cookie|api[_-]?key)\\s*[:=]\\s*)[^&\\s,;]+/ig, "$1[redacted]")
      .replace(/Bearer\\s+[A-Za-z0-9._~+\\/-]+=*/ig, "Bearer [redacted]");
  };
  var safeKey = function (key) {
    var text = safe(key);
    return /token|secret|password|authorization|cookie|api[_-]?key/i.test(text) ? "[sensitive key omitted]" : text;
  };
  var report = function (kind, detail) {
    if (window.__mapperEvidence.length >= 100) return;
    window.__mapperEvidence.push({ kind: kind, detail: detail, time: new Date().toISOString() });
    try { window.parent.postMessage({ type: "mapper:runtime-evidence", event: window.__mapperEvidence[window.__mapperEvidence.length - 1] }, "*"); } catch (_) {}
  };
  var safeUrl = function (value) {
    try {
      var u = new URL(String(value), location.href);
      return { origin: u.origin === "null" ? "sandbox" : u.origin, path: safe(u.pathname).slice(0, 240), queryKeys: Array.from(new Set(Array.from(u.searchParams.keys()).map(safeKey))).slice(0, 10) };
    } catch (_) { return { path: safe(value).split("?")[0].split("#")[0], queryKeys: [] }; }
  };
  window.addEventListener("error", function (e) {
    var message = safe(e.message || "Script error");
    window.__mapperErrors.push(message);
    report("page-error", { message: message });
  });
  window.addEventListener("unhandledrejection", function (e) {
    var message = safe(e.reason && e.reason.message ? e.reason.message : "Unhandled promise rejection");
    window.__mapperErrors.push(message);
    report("page-error", { message: message });
  });
  window.open = function (url) { report("navigation-attempt", { target: safeUrl(url), outcome: "blocked in preview" }); return null; };
  document.addEventListener("click", function (event) {
    var link = event.target && event.target.closest ? event.target.closest("a[href]") : null;
    if (link) { event.preventDefault(); report("navigation-attempt", { target: safeUrl(link.href), outcome: "blocked in preview" }); }
  }, true);
  document.addEventListener("submit", function (event) { event.preventDefault(); report("navigation-attempt", { outcome: "form submission blocked in preview" }); }, true);
  try {
    var noop = function () {};
    if (window.history) {
      window.history.pushState = noop;
      window.history.replaceState = noop;
    }
  } catch (_) {}
  try {
    var store = function (name) {
      var m = Object.create(null);
      return {
        getItem: function (k) { report("storage-read", { storage: name, key: safeKey(k) }); return k in m ? m[k] : null; },
        setItem: function (k, v) { report("storage-write", { storage: name, key: safeKey(k) }); m[k] = String(v); },
        removeItem: function (k) { report("storage-remove", { storage: name, key: safeKey(k) }); delete m[k]; },
        clear: function () { report("storage-clear", { storage: name }); m = Object.create(null); }
      };
    };
    Object.defineProperty(window, "localStorage", { configurable: true, value: store("localStorage") });
    Object.defineProperty(window, "sessionStorage", { configurable: true, value: store("sessionStorage") });
  } catch (_) {}
  var mockResponse = function () { return { ok: true, status: 200, statusText: "Mapper mock", headers: { get: function () { return "application/json"; } }, json: function () { return Promise.resolve({}); }, text: function () { return Promise.resolve("{}"); }, clone: function () { return mockResponse(); } }; };
  window.fetch = function (input, init) {
    var method = init && init.method ? String(init.method).toUpperCase() : "GET";
    report("request-attempt", { api: "fetch", method: method, target: safeUrl(input && input.url ? input.url : input), outcome: "mocked; not sent" });
    return Promise.resolve(mockResponse());
  };
  window.XMLHttpRequest = function () {
    var xhr = this; xhr.readyState = 0; xhr.status = 0; xhr.responseText = "{}"; xhr.response = "{}";
    xhr.open = function (method, url) { xhr.__mapperRequest = { method: String(method || "GET").toUpperCase(), target: safeUrl(url) }; xhr.readyState = 1; };
    xhr.setRequestHeader = function () {};
    xhr.getResponseHeader = function () { return "application/json"; };
    xhr.getAllResponseHeaders = function () { return "content-type: application/json"; };
    xhr.send = function () {
      report("request-attempt", { api: "XMLHttpRequest", method: xhr.__mapperRequest && xhr.__mapperRequest.method || "GET", target: xhr.__mapperRequest && xhr.__mapperRequest.target || { path: "unknown" }, outcome: "mocked; not sent" });
      xhr.status = 200; xhr.readyState = 4;
      setTimeout(function () { if (typeof xhr.onload === "function") xhr.onload(); if (typeof xhr.onreadystatechange === "function") xhr.onreadystatechange(); }, 0);
    };
    xhr.abort = function () { xhr.readyState = 0; if (typeof xhr.onabort === "function") xhr.onabort(); };
  };
  window.navigator.sendBeacon = function (url) { report("request-attempt", { api: "sendBeacon", method: "POST", target: safeUrl(url), outcome: "mocked; not sent" }); return true; };
  window.WebSocket = function (url) { report("request-attempt", { api: "WebSocket", method: "CONNECT", target: safeUrl(url), outcome: "mocked; not connected" }); this.readyState = 3; this.send = function () {}; this.close = function () {}; };
  ["log", "info", "warn", "error", "debug"].forEach(function (level) {
    var original = console[level];
    console[level] = function () {
      var first = arguments.length ? arguments[0] : "";
      report("console", { level: level, message: typeof first === "string" ? safe(first) : "[non-text value omitted]" });
      if (typeof original === "function") return original.apply(console, arguments);
    };
  });
  setTimeout(function () {
    try {
      var textLen = (document.body && document.body.innerText ? document.body.innerText.trim().length : 0);
      window.parent.postMessage({ type: "mapper:recon-status", empty: textLen < 12, errors: window.__mapperErrors.slice(0, 5) }, "*");
    } catch (_) {}
  }, 450);
})();
</script>`;
}

function originsOf(urls: readonly string[]): string[] {
  const origins = new Set<string>();
  for (const url of urls) {
    try {
      origins.add(new URL(url).origin);
    } catch {
      // A URL Mapper cannot parse carries no origin to allow.
    }
  }
  return [...origins];
}

export function buildReconBundle(
  route: string,
  evidence: ReconBundleEvidence,
  mode: ReconMode,
  device: Device,
): ReconBundle {
  const css = evidence.css ?? "";
  const scripts = evidence.scripts ?? [];
  const pageBase = evidence.base ?? "";
  const base = reconstructRoute(route, evidence, css, device);

  const missing = new Set(base.missing);
  if (mode !== "inert" && css.trim() === "") {
    missing.add("Stylesheet");
  }
  if (mode !== "inert" && scripts.length === 0) {
    missing.add("JavaScript");
  }

  let extra = "";
  if (mode === "inert" && scripts.length > 0) {
    extra = `<section class="mapper-js-block"><h2>Found JavaScript. Not executed in this mode.</h2><pre class="mapper-js-source">${escapeHtml(
      scripts.join("\n\n"),
    )}</pre></section>`;
  } else if (mode === "execute") {
    extra = executeBootShim() + "\n" + scripts.map((source) => `<script>${guardScriptEnd(source)}</script>`).join("\n");
  }

  const styleBlock =
    mode === "inert"
      ? ""
      : `<style>${substituteSystemFonts(absolutiseCssUrls(sanitiseCss(css), pageBase))}</style>`;
  const policy = reconPolicy(mode, originsOf(evidence.media ?? []));
  const document = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><style>${BASE_STYLE}</style>${styleBlock}</head><body>${base.html}${extra}</body></html>`;

  return {
    route,
    mode,
    document,
    classification: base.classification,
    missing: [...missing],
    executed: mode === "execute",
    scriptCount: scripts.length,
  };
}
