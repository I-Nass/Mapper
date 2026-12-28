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
  fieldDetails: ScannedFormField[];
  enctype: string;
  target: string;
  noValidate: boolean;
}

export interface ScannedFormField {
  name: string;
  type: string;
  required: boolean;
  autocomplete: string | null;
  pattern: string | null;
  minLength: number | null;
  maxLength: number | null;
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
    const fieldDetails: ScannedFormField[] = [];
    const controlRegex = /<(input|textarea|select)\b([^>]*)>/gi;
    let controlMatch: RegExpExecArray | null;
    while ((controlMatch = controlRegex.exec(body)) !== null) {
      const tagName = controlMatch[1].toLowerCase();
      const fieldAttrs = controlMatch[2];
      const name = readAttribute(fieldAttrs, "name");
      if (!name) continue;
      const rawMin = readAttribute(fieldAttrs, "minlength");
      const rawMax = readAttribute(fieldAttrs, "maxlength");
      const numeric = (value: string | null): number | null => value !== null && /^\d+$/.test(value) ? Number(value) : null;
      fieldDetails.push({
        name: name.slice(0, 200),
        type: (readAttribute(fieldAttrs, "type") ?? (tagName === "input" ? "text" : tagName)).toLowerCase().slice(0, 80),
        required: /(?:^|\s)required(?:\s|=|$)/i.test(fieldAttrs),
        autocomplete: readAttribute(fieldAttrs, "autocomplete")?.slice(0, 120) ?? null,
        pattern: readAttribute(fieldAttrs, "pattern")?.slice(0, 240) ?? null,
        minLength: numeric(rawMin),
        maxLength: numeric(rawMax),
      });
    }
    forms.push({
      action,
      method,
      fields: fieldDetails.map((field) => field.name),
      fieldDetails,
      enctype: (readAttribute(attrs, "enctype") ?? "application/x-www-form-urlencoded").slice(0, 120),
      target: (readAttribute(attrs, "target") ?? "_self").slice(0, 80),
      noValidate: /(?:^|\s)novalidate(?:\s|=|$)/i.test(attrs),
    });
  }

  return { title, links, resources, forms };
}
