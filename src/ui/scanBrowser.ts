import { evaluateTarget, isAllowedReason } from "../core/scope/policy.ts";

export interface ScannedLink {
  href: string;
  text: string;
}

export interface ScannedResource {
  kind: "image" | "script" | "style";
  url: string;
}

export interface ScannedForm {
  action: string;
  method: string;
  fields: string[];
}

export interface ScanResult {
  requestedUrl: string;
  finalUrl: string;
  status: number;
  title: string | null;
  links: ScannedLink[];
  resources: ScannedResource[];
  forms: ScannedForm[];
  checks: { record: ReturnType<typeof evaluateTarget>["record"]; addresses: string[] }[];
  error: string | null;
}

function resolveUrl(value: string, base: string): string | null {
  try {
    return new URL(value, base).href;
  } catch {
    return null;
  }
}

function readAttribute(tag: string, name: string): string | null {
  const match = new RegExp(name + "\\s*=\\s*[\"']([^\"']*)[\"']", "i").exec(tag);
  return match === null ? null : match[1];
}

function stripTags(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function parseHtml(html: string, baseUrl: string) {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch === null ? null : stripTags(titleMatch[1]);

  const links: ScannedLink[] = [];
  const linkRegex = /<a\b[^>]*href\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let linkMatch: RegExpExecArray | null;
  while ((linkMatch = linkRegex.exec(html)) !== null) {
    const resolved = resolveUrl(linkMatch[1], baseUrl);
    if (resolved === null) continue;
    links.push({ href: resolved, text: stripTags(linkMatch[2]).slice(0, 120) });
  }

  const resources: ScannedResource[] = [];
  const imageRegex = /<img\b[^>]*src\s*=\s*["']([^"']*)["'][^>]*>/gi;
  let imageMatch: RegExpExecArray | null;
  while ((imageMatch = imageRegex.exec(html)) !== null) {
    const resolved = resolveUrl(imageMatch[1], baseUrl);
    if (resolved !== null) resources.push({ kind: "image", url: resolved });
  }
  const scriptRegex = /<script\b[^>]*src\s*=\s*["']([^"']*)["'][^>]*>/gi;
  let scriptMatch: RegExpExecArray | null;
  while ((scriptMatch = scriptRegex.exec(html)) !== null) {
    const resolved = resolveUrl(scriptMatch[1], baseUrl);
    if (resolved !== null) resources.push({ kind: "script", url: resolved });
  }
  const styleRegex = /<link\b[^>]*rel\s*=\s*["']stylesheet["'][^>]*href\s*=\s*["']([^"']*)["'][^>]*>/gi;
  let styleMatch: RegExpExecArray | null;
  while ((styleMatch = styleRegex.exec(html)) !== null) {
    const resolved = resolveUrl(styleMatch[1], baseUrl);
    if (resolved !== null) resources.push({ kind: "style", url: resolved });
  }

  const forms: ScannedForm[] = [];
  const formRegex = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let formMatch: RegExpExecArray | null;
  while ((formMatch = formRegex.exec(html)) !== null) {
    const attrs = formMatch[1];
    const body = formMatch[2];
    const action = resolveUrl(readAttribute(attrs, "action") ?? "", baseUrl) ?? baseUrl;
    const method = (readAttribute(attrs, "method") ?? "get").toLowerCase();
    const fields: string[] = [];
    const inputRegex = /<input\b[^>]*name\s*=\s*["']([^"']*)["'][^>]*>/gi;
    let inputMatch: RegExpExecArray | null;
    while ((inputMatch = inputRegex.exec(body)) !== null) fields.push(inputMatch[1]);
    forms.push({ action, method, fields });
  }

  return { title, links, resources, forms };
}

export async function scanPage(requestedUrl: string, options: { localScope: boolean; localScopeReason?: string | null }): Promise<ScanResult> {
  const decision = evaluateTarget(requestedUrl, {
    localScope: options.localScope === true,
    localScopeReason: options.localScopeReason ?? null,
  });

  if (!isAllowedReason(decision.reason)) {
    return {
      requestedUrl,
      finalUrl: requestedUrl,
      status: 0,
      title: null,
      links: [],
      resources: [],
      forms: [],
      checks: [{ record: decision.record, addresses: [] }],
      error: decision.message,
    };
  }

  try {
    const response = await fetch(requestedUrl, { redirect: "follow" });
    const html = await response.text();
    const parsed = parseHtml(html, response.url);
    return {
      requestedUrl,
      finalUrl: response.url,
      status: response.status,
      title: parsed.title,
      links: parsed.links,
      resources: parsed.resources,
      forms: parsed.forms,
      checks: [{ record: decision.record, addresses: [] }],
      error: null,
    };
  } catch (error) {
    return {
      requestedUrl,
      finalUrl: requestedUrl,
      status: 0,
      title: null,
      links: [],
      resources: [],
      forms: [],
      checks: [{ record: decision.record, addresses: [] }],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
