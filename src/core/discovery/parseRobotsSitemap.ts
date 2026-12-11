/**
 * Parser for robots.txt and sitemap.xml (Section 5.1, Discovery Gaps).
 *
 * Extracts route candidates and sitemap references from public discovery files.
 */

export interface ParsedRobots {
  paths: string[];
  sitemaps: string[];
}

export function parseRobotsTxt(text: string): ParsedRobots {
  const paths = new Set<string>();
  const sitemaps = new Set<string>();

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (line === "") continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;

    const directive = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (value === "") continue;

    if (directive === "disallow" || directive === "allow") {
      const cleaned = value.replace(/\*.*$/, "").replace(/\$$/, "");
      if (cleaned.startsWith("/") && cleaned.length > 1) {
        paths.add(cleaned);
      }
    } else if (directive === "sitemap") {
      if (/^https?:\/\//i.test(value)) {
        sitemaps.add(value);
      }
    }
  }

  return {
    paths: [...paths],
    sitemaps: [...sitemaps],
  };
}

export interface ParsedSitemap {
  urls: string[];
  nestedSitemaps: string[];
}

export function parseSitemapXml(xml: string): ParsedSitemap {
  const urls = new Set<string>();
  const nestedSitemaps = new Set<string>();

  const isIndex = /<\s*sitemapindex\b/i.test(xml);
  const locRegex = /<\s*loc\b[^>]*>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+))\s*<\s*\/\s*loc\s*>/gi;

  let match: RegExpExecArray | null;
  while ((match = locRegex.exec(xml)) !== null) {
    const raw = (match[1] ?? match[2] ?? "").trim();
    if (!/^https?:\/\//i.test(raw)) continue;
    if (isIndex || /\.xml(?:\.gz)?(?:[?#]|$)/i.test(raw)) {
      nestedSitemaps.add(raw);
    } else {
      urls.add(raw);
    }
  }

  return {
    urls: [...urls],
    nestedSitemaps: [...nestedSitemaps],
  };
}
