/**
 * Temporary multi-page full-site offline cloner for Visual Sandbox inspection.
 *
 * Captures discovered routes, CSS/CSSOM, images, SVGs, and fonts into a
 * temporary directory (`os.tmpdir()/mapper-clone-<id>/`) under Mapper's scope
 * guard and byte budgets. Designed to be offloaded automatically when the
 * session ends or Electron quits.
 */

import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createRequestLimiter, secureFetch } from "../net/guard.ts";
import { isPlaywrightAvailable, renderGuarded } from "../net/playwrightAdapter.ts";

export interface SiteCloneRequest {
  startUrl: string;
  targetRoute?: string;
  routes?: string[];
  /** Optional pre-rendered HTML keyed by normalized route path (e.g. from Electron Chromium or crawl). */
  preRenderedPages?: Record<string, string>;
  localScope?: boolean;
  localScopeReason?: string | null;
  headers?: Record<string, string>;
  cookies?: Array<{ name: string; value: string; domain?: string }>;
  maxPages?: number;
  maxTotalBytes?: number;
}

export interface SiteCloneManifest {
  cloneId: string;
  tempDir: string;
  origin: string;
  targetRoute: string;
  clonedRoutes: string[];
  assetCount: number;
  totalBytes: number;
  usedPlaywright: boolean;
  usedElectronRender?: boolean;
  spaShellDetected?: boolean;
  errors: string[];
}

export function normalizeRoutePath(raw: string): string {
  try {
    const u = new URL(raw, "https://placeholder.local");
    return u.pathname || "/";
  } catch {
    return raw.startsWith("/") ? raw : `/${raw}`;
  }
}

export function sanitizeRouteToRelSegments(routePath: string): string[] {
  const clean = routePath.replace(/^\/+/, "").replace(/\/+$/, "");
  if (!clean) return [];
  return clean.split("/").map((seg) => seg.replace(/[^a-zA-Z0-9._-]/g, "_"));
}

export function routeToFilePath(tempDir: string, routePath: string): string {
  const segs = sanitizeRouteToRelSegments(routePath);
  if (segs.length === 0) return join(tempDir, "index.html");
  return join(tempDir, ...segs, "index.html");
}

function extFromUrlAndType(url: string, contentType: string | null): string {
  const ct = (contentType ?? "").toLowerCase();
  if (ct.includes("text/css")) return ".css";
  if (ct.includes("image/svg")) return ".svg";
  if (ct.includes("image/png")) return ".png";
  if (ct.includes("image/jpeg")) return ".jpg";
  if (ct.includes("image/webp")) return ".webp";
  if (ct.includes("image/gif")) return ".gif";
  if (ct.includes("image/x-icon") || ct.includes("image/vnd.microsoft.icon")) return ".ico";
  if (ct.includes("font/woff2")) return ".woff2";
  if (ct.includes("font/woff")) return ".woff";
  if (ct.includes("font/ttf") || ct.includes("truetype")) return ".ttf";
  if (ct.includes("font/otf") || ct.includes("opentype")) return ".otf";
  try {
    const pathname = new URL(url).pathname;
    const m = /\.([a-z0-9]{2,5})$/i.exec(pathname);
    if (m) return `.${m[1].toLowerCase()}`;
  } catch {
    // ignore
  }
  return ".bin";
}

function isLikelyEmptySpaShell(html: string): boolean {
  const stripped = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const hasRootMount = /id\s*=\s*["'](?:root|app|__next|__nuxt)["']/i.test(html);
  return hasRootMount && stripped.length < 40;
}

function buildCloneBridgeScript(clonedRoutes: readonly string[]): string {
  const listJson = JSON.stringify(clonedRoutes);
  return `<script data-mapper-clone-bridge="1">
(function(){
  var cloned = new Set(${listJson});
  var mode = 'browse';
  var activeOutline = null;
  window.addEventListener('message', function(ev){
    if (ev.data && ev.data.type === 'mapper:clone-set-mode') {
      mode = ev.data.mode === 'inspect' ? 'inspect' : 'browse';
      if (mode === 'browse' && activeOutline) { activeOutline.style.outline = ''; activeOutline = null; }
    }
  });
  try {
    window.parent.postMessage({ type: 'mapper:clone-ready' }, '*');
  } catch (_) {}
  document.addEventListener('click', function(e){
    if (mode === 'inspect') {
      e.preventDefault();
      e.stopPropagation();
      var el = e.target;
      if (!el || !el.tagName) return;
      if (activeOutline) activeOutline.style.outline = '';
      el.style.outline = '2px solid #2563eb';
      activeOutline = el;
      var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
      try {
        window.parent.postMessage({
          type: 'mapper:offline-inspect',
          tag: el.tagName.toLowerCase(),
          id: el.id || '',
          className: typeof el.className === 'string' ? el.className : '',
          text: (el.innerText || '').trim().slice(0, 160),
          html: (el.outerHTML || '').slice(0, 600),
          styles: cs ? ('display:' + cs.display + '; color:' + cs.color + '; bg:' + cs.backgroundColor + '; font:' + cs.fontSize + ' ' + cs.fontFamily) : ''
        }, '*');
      } catch (_) {}
      return;
    }
    var anchor = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!anchor) return;
    var href = anchor.getAttribute('href') || '';
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) return;
    try {
      var u = new URL(href, window.location.href);
      if (u.origin !== window.location.origin) {
        e.preventDefault();
        window.parent.postMessage({ type: 'mapper:clone-external-link', href: u.toString() }, '*');
        return;
      }
      var p = u.pathname || '/';
      var trimmed = p.replace(/\\/$/, '') || '/';
      var matched = cloned.has(p) ? p : (cloned.has(trimmed) ? trimmed : null);
      e.preventDefault();
      if (!matched) {
        window.parent.postMessage({ type: 'mapper:clone-missing-route', path: p }, '*');
      } else {
        window.parent.postMessage({ type: 'mapper:clone-navigated', path: matched }, '*');
      }
    } catch (_) {}
  }, true);
})();
</script>`;
}

async function rewriteCssUrls(
  cssText: string,
  baseUrl: string,
  downloadAsset: (absUrl: string) => Promise<string | null>,
): Promise<string> {
  const matches = [...cssText.matchAll(/url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/gi)];
  const replacements = new Map<string, string>();
  for (const m of matches.slice(0, 60)) {
    const ref = m[2];
    if (!ref || ref.startsWith("data:") || ref.startsWith("#") || ref.startsWith("blob:")) continue;
    if (replacements.has(ref)) continue;
    try {
      const resolved = new URL(ref, baseUrl).toString();
      const local = await downloadAsset(resolved);
      if (local) replacements.set(ref, local);
    } catch {
      // ignore bad URL
    }
  }
  if (replacements.size === 0) return cssText;
  return cssText.replace(/url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/gi, (full, quote: string, ref: string) => {
    const local = replacements.get(ref);
    return local ? `url(${quote}${local}${quote})` : full;
  });
}

async function rewriteHtmlAssets(
  rawHtml: string,
  pageUrl: string,
  origin: string,
  downloadAsset: (absUrl: string) => Promise<string | null>,
): Promise<string> {
  let rewritten = rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, "")
    .replace(/<base\b[^>]*>/gi, "");

  // 1. Download & rewrite <link>, <img>, <source>, <video poster="..."> attribute URLs precisely
  const tagRegex = /<(link|img|source|video)\b[^>]*>/gi;
  const tagMatches = [...rewritten.matchAll(tagRegex)];
  const tagRewrites: Array<{ start: number; end: number; replacement: string }> = [];

  for (const m of tagMatches.slice(0, 120)) {
    const tag = m[0];
    const tagName = (m[1] ?? "").toLowerCase();
    const start = m.index ?? 0;
    const end = start + tag.length;

    if (tagName === "link") {
      const isStylesheet = /\brel\s*=\s*["'][^"']*(?:stylesheet|icon|apple-touch-icon|mask-icon)[^"']*["']/i.test(tag);
      const isAssetPreload =
        /\brel\s*=\s*["'][^"']*preload[^"']*["']/i.test(tag) &&
        /\bas\s*=\s*["'](?:style|image|font)["']/i.test(tag);
      if (!isStylesheet && !isAssetPreload) continue;
    }

    let nextTag = tag;

    // Rewrite href / src / poster
    const attrMatches = [...nextTag.matchAll(/\b(href|src|poster)\s*=\s*(["'])([^"']+)\2/gi)];
    for (const am of attrMatches) {
      const attrName = am[1];
      const quote = am[2];
      const ref = am[3];
      if (!ref || ref.startsWith("data:") || ref.startsWith("blob:") || ref.startsWith("#")) continue;
      try {
        const abs = new URL(ref, pageUrl).toString();
        const local = await downloadAsset(abs);
        if (local) {
          nextTag = nextTag.replace(am[0], `${attrName}=${quote}${local}${quote}`);
        }
      } catch {
        // ignore
      }
    }

    // Rewrite srcset="url1 1x, url2 2x"
    const srcsetMatch = /\bsrcset\s*=\s*(["'])([^"']+)\1/i.exec(nextTag);
    if (srcsetMatch) {
      const quote = srcsetMatch[1];
      const entries = srcsetMatch[2].split(",").map((s) => s.trim()).filter(Boolean);
      const rebuilt: string[] = [];
      for (const entry of entries.slice(0, 8)) {
        const parts = entry.split(/\s+/);
        const ref = parts[0];
        const desc = parts.slice(1).join(" ");
        if (!ref || ref.startsWith("data:") || ref.startsWith("blob:")) {
          rebuilt.push(entry);
          continue;
        }
        try {
          const abs = new URL(ref, pageUrl).toString();
          const local = await downloadAsset(abs);
          rebuilt.push(local ? (desc ? `${local} ${desc}` : local) : entry);
        } catch {
          rebuilt.push(entry);
        }
      }
      nextTag = nextTag.replace(srcsetMatch[0], `srcset=${quote}${rebuilt.join(", ")}${quote}`);
    }

    if (nextTag !== tag) {
      tagRewrites.push({ start, end, replacement: nextTag });
    }
  }

  for (let i = tagRewrites.length - 1; i >= 0; i -= 1) {
    const rw = tagRewrites[i];
    rewritten = rewritten.slice(0, rw.start) + rw.replacement + rewritten.slice(rw.end);
  }

  // 2. Rewrite url(...) inside inline <style> blocks
  const styleBlocks = [...rewritten.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)];
  for (let i = styleBlocks.length - 1; i >= 0; i -= 1) {
    const sb = styleBlocks[i];
    const full = sb[0];
    const inner = sb[1] ?? "";
    const start = sb.index ?? 0;
    const rewrittenInner = await rewriteCssUrls(inner, pageUrl, downloadAsset);
    if (rewrittenInner !== inner) {
      const updated = full.replace(inner, rewrittenInner);
      rewritten = rewritten.slice(0, start) + updated + rewritten.slice(start + full.length);
    }
  }

  // 3. Rewrite inline style="...url(...)..." attributes
  const inlineStyles = [...rewritten.matchAll(/\bstyle\s*=\s*(["'])([^"']*url\([^"']*)\1/gi)];
  for (let i = inlineStyles.length - 1; i >= 0; i -= 1) {
    const is = inlineStyles[i];
    const quote = is[1];
    const cssVal = is[2] ?? "";
    const start = is.index ?? 0;
    const updatedCss = await rewriteCssUrls(cssVal, pageUrl, downloadAsset);
    if (updatedCss !== cssVal) {
      rewritten =
        rewritten.slice(0, start) +
        `style=${quote}${updatedCss}${quote}` +
        rewritten.slice(start + is[0].length);
    }
  }

  // 4. Rewrite same-origin absolute <a href> / <form action> to root-relative paths
  //    (ensures `https://example.com` becomes `/` instead of empty `""`)
  const escapedOrigin = origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const originHrefRe = new RegExp(`\\b(href|action)\\s*=\\s*(["'])${escapedOrigin}([^"']*)\\2`, "gi");
  rewritten = rewritten.replace(originHrefRe, (_m, attr: string, quote: string, rest: string) => {
    const pathPart = rest && rest.startsWith("/") ? rest : `/${rest ?? ""}`;
    return `${attr}=${quote}${pathPart}${quote}`;
  });

  return rewritten;
}

export async function cloneSiteToTempDir(request: SiteCloneRequest): Promise<SiteCloneManifest> {
  const start = new URL(request.startUrl);
  const origin = start.origin;
  const targetRoute = normalizeRoutePath(request.targetRoute ?? start.pathname ?? "/");
  const maxPages = Math.max(1, Math.min(25, request.maxPages ?? 12));
  const maxTotalBytes = Math.max(2_000_000, Math.min(80_000_000, request.maxTotalBytes ?? 35_000_000));
  const cloneId = randomBytes(8).toString("hex");
  const tempDir = join(tmpdir(), `mapper-clone-${cloneId}`);
  const assetsDir = join(tempDir, "_assets");
  mkdirSync(assetsDir, { recursive: true });

  const limiter = createRequestLimiter(120);
  const playwrightReady = await isPlaywrightAvailable();
  const errors: string[] = [];
  let totalBytes = 0;

  // Normalize any pre-rendered pages supplied by Electron Chromium or crawl cache.
  const preRendered = new Map<string, string>();
  for (const [k, v] of Object.entries(request.preRenderedPages ?? {})) {
    if (typeof v === "string" && v.trim() !== "") {
      preRendered.set(normalizeRoutePath(k), v);
    }
  }

  // Prioritize targetRoute, then "/", then discovered routes.
  const routeOrder: string[] = [];
  const addCandidate = (r: string) => {
    const norm = normalizeRoutePath(r);
    if (!routeOrder.includes(norm)) routeOrder.push(norm);
  };
  addCandidate(targetRoute);
  addCandidate("/");
  for (const r of request.routes ?? []) {
    if (routeOrder.length >= maxPages) break;
    if (/\.(?:js|css|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|otf|map|json|xml)$/i.test(r)) continue;
    addCandidate(r);
  }

  const assetUrlToLocal = new Map<string, string>();
  const rawPages = new Map<string, string>();
  let usedPlaywright = false;
  let usedElectronRender = false;

  const downloadAsset = async (absUrl: string): Promise<string | null> => {
    if (assetUrlToLocal.has(absUrl)) return assetUrlToLocal.get(absUrl)!;
    if (totalBytes >= maxTotalBytes) return null;
    try {
      const res = await secureFetch(absUrl, {
        localScope: request.localScope === true,
        localScopeReason: request.localScopeReason ?? null,
        limiter,
        headers: request.headers,
        cookies: request.cookies,
        maxResponseBytes: 4_000_000,
      });
      if (res.status < 200 || res.status >= 400) return null;
      const ct = typeof res.headers["content-type"] === "string" ? res.headers["content-type"] : null;
      const ext = extFromUrlAndType(absUrl, ct);
      const hash = createHash("sha256").update(absUrl).digest("hex").slice(0, 14);
      const localName = `${hash}${ext}`;
      const localWebPath = `/_assets/${localName}`;
      const isText = ext === ".css" || ext === ".svg";
      const buf = isText
        ? Buffer.from(res.body, "utf8")
        : (res.bodyBuffer ?? Buffer.from(res.body, "utf8"));
      if (totalBytes + buf.byteLength > maxTotalBytes) return null;
      totalBytes += buf.byteLength;
      assetUrlToLocal.set(absUrl, localWebPath);

      if (ext === ".css") {
        const cssText = await rewriteCssUrls(res.body, absUrl, downloadAsset);
        writeFileSync(join(assetsDir, localName), cssText, "utf8");
      } else {
        writeFileSync(join(assetsDir, localName), buf);
      }
      return localWebPath;
    } catch {
      return null;
    }
  };

  for (const routePath of routeOrder.slice(0, maxPages)) {
    if (totalBytes >= maxTotalBytes) break;
    const pageUrl = new URL(routePath, origin).toString();
    let html = preRendered.get(routePath) ?? "";
    if (html) {
      usedElectronRender = true;
    }
    try {
      if (!html && playwrightReady) {
        const rendered = await renderGuarded(pageUrl, {
          localScope: request.localScope === true,
          localScopeReason: request.localScopeReason ?? null,
          limiter,
          headers: request.headers,
          cookies: request.cookies,
        });
        if (rendered.html.trim() !== "") {
          html = rendered.html;
          usedPlaywright = true;
        }
      }
      if (!html) {
        const res = await secureFetch(pageUrl, {
          localScope: request.localScope === true,
          localScopeReason: request.localScopeReason ?? null,
          limiter,
          headers: request.headers,
          cookies: request.cookies,
        });
        if (res.status >= 200 && res.status < 400) {
          html = res.body;
        } else {
          errors.push(`${routePath}: HTTP ${res.status}`);
        }
      }
    } catch (err) {
      errors.push(`${routePath}: ${err instanceof Error ? err.message : String(err)}`);
      continue;
    }
    if (!html.trim()) continue;
    rawPages.set(routePath, html);
    totalBytes += Buffer.byteLength(html, "utf8");
  }

  if (rawPages.size === 0) {
    const detail = errors.length > 0 ? ` (${errors.slice(0, 3).join("; ")})` : "";
    throw new Error(`Could not capture any pages for offline clone${detail}.`);
  }

  const clonedRoutes = [...rawPages.keys()];
  const bridgeScript = buildCloneBridgeScript(clonedRoutes);
  let spaShellDetected = false;

  for (const [routePath, rawHtml] of rawPages) {
    if (isLikelyEmptySpaShell(rawHtml)) spaShellDetected = true;
    const pageUrl = new URL(routePath, origin).toString();
    let rewritten = await rewriteHtmlAssets(rawHtml, pageUrl, origin, downloadAsset);

    if (/<\/body>/i.test(rewritten)) {
      rewritten = rewritten.replace(/<\/body>/i, `${bridgeScript}\n</body>`);
    } else {
      rewritten += bridgeScript;
    }

    const outPath = routeToFilePath(tempDir, routePath);
    mkdirSync(join(outPath, ".."), { recursive: true });
    writeFileSync(outPath, rewritten, "utf8");
  }

  const manifest: SiteCloneManifest = {
    cloneId,
    tempDir,
    origin,
    targetRoute: clonedRoutes.includes(targetRoute) ? targetRoute : clonedRoutes[0],
    clonedRoutes,
    assetCount: assetUrlToLocal.size,
    totalBytes,
    usedPlaywright,
    usedElectronRender,
    spaShellDetected,
    errors,
  };
  writeFileSync(join(tempDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  return manifest;
}
