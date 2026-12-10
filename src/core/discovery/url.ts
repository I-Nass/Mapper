/**
 * URL canonicalisation for duplicate detection (Section 5.1, Phase 4).
 *
 * Two spellings of the same page — a trailing slash, a reordered query string,
 * a default port — must not be fetched and mapped twice. The key is used only
 * to drop duplicates; Mapper always requests the original URL it discovered.
 */

const DEFAULT_PORT: Record<string, string> = { "http:": "80", "https:": "443" };

/** A stable de-duplication key for a URL, or null when it is not http(s). */
export function canonicalizeUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    if (url.port !== "" && url.port === DEFAULT_PORT[url.protocol]) {
      url.port = "";
    }
    url.searchParams.sort();

    let pathname = url.pathname;
    if (pathname.length > 1) {
      pathname = pathname.replace(/\/+$/, "");
    }
    url.pathname = pathname === "" ? "/" : pathname;

    return url.toString();
  } catch {
    return null;
  }
}
