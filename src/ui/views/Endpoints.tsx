import { useMemo, useState } from "react";

import type { CrawlResult } from "../../core/discovery/crawler.ts";
import { exportEndpointsBurpZap, exportEndpointsOpenApi } from "../../core/discovery/exportEndpoints.ts";
import { ScopeChip } from "../components/ScopeChip.tsx";
import { downloadFile } from "../download.ts";
import type { SessionView } from "../session.ts";

interface EndpointsProps {
  session: SessionView | null;
  crawl: CrawlResult | null;
  scanning?: boolean;
}

type KindFilter = "all" | "api" | "graphql" | "form" | "websocket";

function prefixOf(raw: string): string {
  try {
    const p = raw.startsWith("http") || raw.startsWith("ws") ? new URL(raw).pathname : raw;
    const parts = p.split("/").filter(Boolean);
    return parts.length === 0 ? "/" : `/${parts.slice(0, 2).join("/")}`;
  } catch {
    return "/";
  }
}

export function Endpoints({ session, crawl, scanning = false }: EndpointsProps) {
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [query, setQuery] = useState("");
  const [groupByPrefix, setGroupByPrefix] = useState(false);

  const endpoints = crawl?.endpoints ?? [];
  const sourceMaps = crawl?.sourceMaps ?? [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return endpoints.filter((item) => {
      if (kindFilter !== "all" && item.kind !== kindFilter) return false;
      if (q === "") return true;
      return (
        item.url.toLowerCase().includes(q) ||
        item.method.toLowerCase().includes(q) ||
        item.sourceUrl.toLowerCase().includes(q)
      );
    });
  }, [endpoints, kindFilter, query]);

  const grouped = useMemo(() => {
    if (!groupByPrefix) return null;
    const map = new Map<string, typeof filtered>();
    for (const ep of filtered) {
      const prefix = prefixOf(ep.url);
      const list = map.get(prefix) ?? [];
      list.push(ep);
      map.set(prefix, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered, groupByPrefix]);

  if (session === null) {
    return (
      <section className="panel" aria-labelledby="endpoints-title">
        <h1 id="endpoints-title">Endpoints & Source Maps</h1>
        <p className="panel-note">Start a session on the New scan tab to inspect API endpoints and unpacked source maps.</p>
      </section>
    );
  }

  return (
    <section className="panel panel-wide" aria-labelledby="endpoints-title">
      <div className="view-header">
        <h1 id="endpoints-title">Endpoints & Source Maps</h1>
        <ScopeChip session={session} />
      </div>
      <p className="panel-note">
        API paths, GraphQL endpoints, WebSocket URLs, HTML form actions, and unpacked source-map trees discovered from accessible resources.
      </p>

      {scanning ? <p className="panel-note">Crawling the target…</p> : null}

      <div className="endpoint-controls">
        <div className="view-toggle" role="group" aria-label="Filter endpoints by kind">
          {(["all", "api", "graphql", "form", "websocket"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              className={`button ${kindFilter === kind ? "button-primary" : "button-secondary"}`}
              aria-pressed={kindFilter === kind}
              onClick={() => setKindFilter(kind)}
            >
              {kind}
            </button>
          ))}
        </div>
        <input
          type="search"
          className="endpoint-search"
          aria-label="Filter endpoints by URL or method"
          placeholder="Filter endpoints…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <label className="structure-filter">
          <input type="checkbox" checked={groupByPrefix} onChange={(e) => setGroupByPrefix(e.target.checked)} />
          Group by prefix
        </label>
        <div className="form-actions">
          <button
            type="button"
            className="button button-secondary"
            disabled={filtered.length === 0}
            onClick={() =>
              downloadFile(
                "mapper-endpoints-openapi.json",
                [exportEndpointsOpenApi(session.targetUrl, filtered)],
                "application/json",
              )
            }
          >
            Export OpenAPI
          </button>
          <button
            type="button"
            className="button button-secondary"
            disabled={filtered.length === 0}
            onClick={() =>
              downloadFile(
                "mapper-endpoints-burp-zap.txt",
                [exportEndpointsBurpZap(session.targetUrl, filtered)],
                "text/plain",
              )
            }
          >
            Export Burp/ZAP list
          </button>
        </div>
      </div>

      <h2>Discovered endpoints ({filtered.length})</h2>
      {filtered.length === 0 ? (
        <p className="empty-state">No matching endpoints discovered.</p>
      ) : groupByPrefix && grouped !== null ? (
        grouped.map(([prefix, items]) => (
          <div key={prefix} className="route-group">
            <h3>
              {prefix} ({items.length})
            </h3>
            <ul className="result-list">
              {items.map((item, idx) => (
                <li key={`${item.kind}-${item.method}-${item.url}-${idx}`}>
                  <span className="method-badge">{item.method}</span>{" "}
                  <span className="kind-badge">{item.kind}</span>{" "}
                  <strong className="cell-url">{item.url}</strong>
                  <p className="panel-note">
                    Evidence: {item.evidence} · Source: <span className="cell-url">{item.sourceUrl}</span>
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ))
      ) : (
        <ul className="result-list">
          {filtered.map((item, idx) => (
            <li key={`${item.kind}-${item.method}-${item.url}-${idx}`}>
              <span className="method-badge">{item.method}</span>{" "}
              <span className="kind-badge">{item.kind}</span>{" "}
              <strong className="cell-url">{item.url}</strong>
              <p className="panel-note">
                Evidence: {item.evidence} · Source: <span className="cell-url">{item.sourceUrl}</span>
              </p>
            </li>
          ))}
        </ul>
      )}

      <h2>Unpacked source maps ({sourceMaps.length})</h2>
      {sourceMaps.length === 0 ? (
        <p className="empty-state">No public source maps were unpacked in this crawl.</p>
      ) : (
        <ul className="result-list">
          {sourceMaps.map((sm) => (
            <li key={sm.mapUrl}>
              <strong className="cell-url">{sm.mapUrl}</strong>
              <p className="panel-note">
                {sm.sources.length} source files · {sm.components.length} components · {sm.routes.length} route candidates
              </p>
              {sm.sources.length > 0 ? (
                <details className="sourcemap-details">
                  <summary>View recovered source paths</summary>
                  <ul className="result-list">
                    {sm.sources.slice(0, 60).map((src) => (
                      <li key={src} className="cell-url">
                        {src}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
