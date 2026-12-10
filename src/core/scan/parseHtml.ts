/**
 * Shared HTML parser (Section 5.3, Phase 0).
 *
 * One parser serves the Node scan and the browser scan, so both report the
 * same links, resources and forms for the same text.
 */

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

export interface ParsedHtml {
  title: string | null;
  links: ScannedLink[];
  resources: ScannedResource[];
  forms: ScannedForm[];
}

export function resolveUrl(value: string, base: string): string | null {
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

export function parseHtml(html: string, baseUrl: string): ParsedHtml {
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
