/**
 * Visual reconstruction (Section 5.2, Phase 5).
 *
 * The output is sanitised HTML. It uses only the evidence that Mapper has.
 * A missing part becomes a placeholder and an entry in "missing". Mapper never
 * invents a section to make a page look complete.
 */

export type Classification = "observed" | "reconstructed" | "partial" | "inferred" | "unavailable";
export type Device = "desktop" | "tablet" | "mobile";

export interface ReconstructionAsset {
  url: string;
  role: "logo" | "image" | "icon" | "font";
}

export interface ReconstructionEvidence {
  title?: string | null;
  html?: string;
  text?: string[];
  links?: string[];
  forms?: number;
  resources?: Array<{ url: string; kind: string }>;
  observed?: boolean;
  /** The page URL. Relative media and link URLs are resolved against it. */
  base?: string;
}

export interface Reconstruction {
  route: string;
  classification: Classification;
  device: Device;
  html: string;
  missing: string[];
  assets: ReconstructionAsset[];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function assetRole(kind: string, url: string): ReconstructionAsset["role"] {
  if (/logo/i.test(url)) return "logo";
  if (kind === "font" || /\.(woff2?|ttf|otf)(?:[?#]|$)/i.test(url)) return "font";
  if (/icon|favicon/i.test(url)) return "icon";
  return "image";
}

function resolveMaybe(value: string, base: string): string {
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.startsWith("#") || /^(data:|blob:|javascript:)/i.test(trimmed)) {
    return value;
  }
  try {
    return new URL(trimmed, base).toString();
  } catch {
    return value;
  }
}

/**
 * The frame has no <base> (the policy forbids one) and its own origin is opaque,
 * so a relative src would resolve against the frame, not the site. Every URL is
 * made absolute against the page the evidence came from.
 */
function absolutiseUrls(html: string, base: string): string {
  let out = html.replace(
    /\b(src|href|poster|data-src)\s*=\s*("([^"]*)"|'([^']*)')/gi,
    (match, _name: string, _quoted: string, doubleQuoted: string | undefined, singleQuoted: string | undefined) => {
      const value = doubleQuoted ?? singleQuoted ?? "";
      const resolved = resolveMaybe(value, base);
      return resolved === value ? match : match.replace(value, resolved);
    },
  );
  out = out.replace(
    /\bsrcset\s*=\s*("([^"]*)"|'([^']*)')/gi,
    (match, _quoted: string, doubleQuoted: string | undefined, singleQuoted: string | undefined) => {
      const value = doubleQuoted ?? singleQuoted ?? "";
      const rewritten = value
        .split(",")
        .map((entry) => {
          const parts = entry.trim().split(/\s+/);
          if (parts[0] === undefined || parts[0] === "") {
            return entry;
          }
          parts[0] = resolveMaybe(parts[0], base);
          return parts.join(" ");
        })
        .join(", ");
      return match.replace(value, rewritten);
    },
  );
  return out;
}

function sanitiseHtml(html: string, base: string, allowed: ReadonlySet<string>): string {
  let value = html;
  value = value.replace(/<script\b[\s\S]*?<\/script>/gi, "");
  value = value.replace(/<(style|link|iframe|object|embed|meta)\b[\s\S]*?<\/\1>/gi, "");
  value = value.replace(/<(script|style|link|iframe|object|embed|meta)\b[^>]*\/?>/gi, "");
  value = value.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  value = value.replace(/(href|src)\s*=\s*("|')\s*javascript:[^"']*\2/gi, '$1="#"');
  if (base.trim() !== "") {
    value = absolutiseUrls(value, base);
  }
  // Only load an image Mapper captured as a resource of this route. A foreign
  // reference the page carries stays out, so the preview cannot be used to
  // contact a host outside the evidence.
  value = value.replace(/<img\b[^>]*>/gi, (tag) => {
    const src = /\bsrc\s*=\s*("([^"]*)"|'([^']*)')/i.exec(tag);
    const url = src === null ? "" : (src[2] ?? src[3] ?? "");
    if (url === "") {
      return tag;
    }
    return allowed.has(url) ? tag : "";
  });

  const body = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(value);
  return body === null ? value : body[1];
}

function placeholder(label: string): string {
  return `<p class="mapper-missing" role="note">Not reconstructed: ${escapeHtml(label)}.</p>`;
}

export function reconstructRoute(
  route: string,
  evidence: ReconstructionEvidence,
  css: string,
  device: Device,
): Reconstruction {
  const assets: ReconstructionAsset[] = [];
  for (const resource of evidence.resources ?? []) {
    if (resource.kind === "image" || resource.kind === "font") {
      assets.push({ url: resource.url, role: assetRole(resource.kind, resource.url) });
    }
  }
  const allowed = new Set((evidence.resources ?? []).map((resource) => resource.url));

  const missing: string[] = [];
  if ((evidence.html ?? "").trim() === "" && (evidence.text ?? []).length === 0) {
    missing.push("Page HTML");
  }
  if (css.trim() === "") {
    missing.push("Stylesheet");
  }
  if (assets.length === 0) {
    missing.push("Assets");
  }
  if (!evidence.title) {
    missing.push("Page title");
  }
  if ((evidence.links ?? []).length === 0) {
    missing.push("Navigation");
  }
  if ((evidence.forms ?? 0) === 0) {
    missing.push("Forms");
  }

  const hasHtml = (evidence.html ?? "").trim() !== "" || (evidence.text ?? []).length > 0;
  let classification: Classification;
  if (hasHtml && css.trim() !== "" && assets.length > 0) {
    classification = "observed";
  } else if (hasHtml && (css.trim() !== "" || assets.length > 0)) {
    classification = "partial";
  } else if (hasHtml || assets.length > 0 || (evidence.links ?? []).length > 0 || route.trim() !== "") {
    classification = "inferred";
  } else {
    classification = "unavailable";
  }

  const body =
    (evidence.html ?? "").trim() === ""
      ? (evidence.text ?? []).map((line) => `<p>${escapeHtml(line)}</p>`).join("")
      : sanitiseHtml(evidence.html as string, evidence.base ?? "", allowed);

  const title = evidence.title ? `<h1>${escapeHtml(evidence.title)}</h1>` : placeholder("Page title");
  const nav = (evidence.links ?? []).length > 0
    ? `<nav aria-label="Reconstructed navigation"><ul>${(evidence.links ?? [])
        .slice(0, 12)
        .map((link) => `<li>${escapeHtml(link)}</li>`)
        .join("")}</ul></nav>`
    : placeholder("Navigation");
  const assetList = assets.length > 0
    ? `<ul class="mapper-assets">${assets
        .map((asset) => `<li data-role="${asset.role}">${escapeHtml(asset.url)}</li>`)
        .join("")}</ul>`
    : placeholder("Assets");
  const bodyHtml = body.trim() === "" ? placeholder("Main content") : body;
  const missingHtml = missing.map(placeholder).join("");

  const html = `<article class="mapper-preview mapper-preview-${device}" data-route="${escapeHtml(route)}" data-classification="${classification}">
  <header>${title}</header>
  ${nav}
  <main>${bodyHtml}</main>
  ${assetList}
  ${missingHtml}
</article>`;

  return { route, classification, device, html, missing, assets };
}
