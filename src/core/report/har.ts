/**
 * HAR 1.2 export for crawled pages and resources.
 */

import type { CrawlResult } from "../discovery/crawler.ts";

export function renderHarReport(targetUrl: string, crawl: CrawlResult): string {
  const startedDateTime = new Date().toISOString();
  const pageStatus = new Map(crawl.pages.map((p) => [p.url, p.status]));

  const entries = crawl.resources.map((r) => ({
    startedDateTime,
    time: 0,
    request: {
      method: "GET",
      url: r.url,
      httpVersion: "HTTP/1.1",
      headers: [],
      queryString: [],
      cookies: [],
      headersSize: -1,
      bodySize: 0,
    },
    response: {
      status: pageStatus.get(r.url) ?? 200,
      statusText: "OK",
      httpVersion: "HTTP/1.1",
      headers: [],
      cookies: [],
      content: {
        size: r.bytes ?? 0,
        mimeType: r.contentType ?? "application/octet-stream",
      },
      redirectURL: "",
      headersSize: -1,
      bodySize: r.bytes ?? 0,
    },
    cache: {},
    timings: { send: 0, wait: 0, receive: 0 },
  }));

  return JSON.stringify(
    {
      log: {
        version: "1.2",
        creator: { name: "Mapper", version: "0.3.0" },
        pages: [{ startedDateTime, id: "page_1", title: targetUrl, pageTimings: {} }],
        entries,
      },
    },
    null,
    2,
  );
}
