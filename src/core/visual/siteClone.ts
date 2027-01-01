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
  errors: string[];
}

function normalizeRoutePath(raw: string): string {
  try {
    const u = new URL(raw, "https://placeholder.local");
    return u.pathname || "/";
  } catch {
    return raw.startsWith("/") ? raw : `/${raw}`;
  }
}

function routeToFilePath(tempDir: string, routePath: string): string {
  const clean = routePath.replace(/^\/+/, "").replace(/\/+$/, "");
  if (!clean) return join(tempDir, "index.html");
  const safe = clean
    .split("/")
    .map((seg) => seg.replace(/[^a-zA-Z0-9._-]/g, "_"))
    .join("/");
  return join(tempDir, safe, "index.html");
}

function extFromUrlAndType(url: string, contentType: string | null): string {
  const ct = (contentType ?? "").toLowerCase();
  if (ct.includes("text/css")) return ".css";
  if (ct.includes("image/svg")) return ".svg";
  if (ct.includes("image/png")) return ".png";
  if (ct.includes("image/jpeg")) return ".jpg";
  if (ct.includes("image/webp")) return ".webp";
  if (ct.includes("image/gif")) return ".gif";
  if (ct.includes("font/woff2")) return ".woff2";
  if (ct.includes("font/woff")) return ".woff";
  if (ct.includes("font/ttf") || ct.includes("truetype")) return ".ttf";
  try {
    const pathname = new URL(url).pathname;
    const m = /\.([a-z0-9]{2,5})$/i.exec(pathname);
    if (m) return `.${m[1].toLowerCase()}`;
  } catch {
    // ignore
  }
  return ".bin";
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
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
    try {
      var u = new URL(href, window.location.href);
      if (u.origin !== window.location.origin) {
        e.preventDefault();
        window.parent.postMessage({ type: 'mapper:clone-external-link', href: u.toString() }, '*');
        return;
      }
      var p = u.pathname || '/';
      if (!cloned.has(p) && !cloned.has(p.replace(/\\/$/, '') || '/')) {
        e.preventDefault();
        window.parent.postMessage({ type: 'mapper:clone-missing-route', path: p }, '*');
      } else {
        window.parent.postMessage({ type: 'mapper:clone-navigated', path: p }, '*');
      }
    } catch (_) {}
  }, true);
})();
</script>`;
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
    if (/\.(?:js|css|png|jpe?g|gif|svg|webp|ico|woff2?|map|json|xml)$/i.test(r)) continue;
    addCandidate(r);
  }

  const assetUrlToLocal = new Map<string, string>();
  const rawPages = new Map<string, string>();
  let usedPlaywright = false;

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
      const buf = isText ? Buffer.from(res.body, "utf8") : Buffer.from(res.body, "latin1");
      if (totalBytes + buf.byteLength > maxTotalBytes) return null;
      totalBytes += buf.byteLength;
      assetUrlToLocal.set(absUrl, localWebPath);

      if (ext === ".css") {
        // Rewrite url(...) inside CSS and download referenced fonts/images.
        let cssText = res.body;
        const urlMatches = [...cssText.matchAll(/url\(\s*['"]?([^)'"\s]+)['"]?\s*\)/gi)];
        for (const m of urlMatches.slice(0, 30)) {
          const ref = m[1];
          if (!ref || ref.startsWith("data:") || ref.startsWith("#")) continue;
          try {
            const resolved = new URL(ref, absUrl).toString();
            const localSub = await downloadAsset(resolved);
            if (localSub) cssText = cssText.split(ref).join(localSub);
          } catch {
            // ignore bad URL
          }
        }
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
    let html = "";
    try {
      if (playwrightReady && rawPages.size < 6) {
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

  const clonedRoutes = [...rawPages.keys()];
  const bridgeScript = buildCloneBridgeScript(clonedRoutes);

  for (const [routePath, rawHtml] of rawPages) {
    const pageUrl = new URL(routePath, origin).toString();
    let rewritten = rawHtml
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
      .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, "");

    // Collect stylesheet & image/icon refs and download locally
    const assetRefs = [
      ...rewritten.matchAll(/<(?:link|img|source)\b[^>]*\b(?:href|src)\s*=\s*["']([^"']+)["'][^>]*>/gi),
    ];
    for (const m of assetRefs.slice(0, 60)) {
      const ref = m[1];
      if (!ref || ref.startsWith("data:") || ref.startsWith("blob:") || ref.startsWith("#")) continue;
      // Only fetch stylesheets/images/icons/fonts, not plain page links
      if (/^<link\b/i.test(m[0]) && !/stylesheet|icon|preload/i.test(m[0])) continue;
      try {
        const abs = new URL(ref, pageUrl).toString();
        const local = await downloadAsset(abs);
        if (local) rewritten = rewritten.split(ref).join(local);
      } catch {
        // ignore
      }
    }

    // Rewrite same-origin absolute links to root-relative paths so mapper-clone:// stays inside the sandbox
    rewritten = rewritten.split(origin).join("");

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
    targetRoute,
    clonedRoutes,
    assetCount: assetUrlToLocal.size,
    totalBytes,
    usedPlaywright,
    errors,
  };
  writeFileSync(join(tempDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  return manifest;
}
