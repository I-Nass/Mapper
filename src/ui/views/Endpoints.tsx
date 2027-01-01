import { useMemo, useState } from "react";

import type { AiContextItem } from "../../core/ai/assistant.ts";
import type { CrawlResult } from "../../core/discovery/crawler.ts";
import {
  exportEndpointsBruno,
  exportEndpointsBurpZap,
  exportEndpointsOpenApi,
  exportEndpointsPostman,
} from "../../core/discovery/exportEndpoints.ts";
import { ScopeChip } from "../components/ScopeChip.tsx";
import { downloadFile } from "../download.ts";
import type { SessionView } from "../session.ts";
import { buildEvidenceIndex } from "../../core/evidence/index.ts";
import { EvidenceAnnotation } from "../components/EvidenceAnnotation.tsx";

interface EndpointsProps {
  session: SessionView | null;
  crawl: CrawlResult | null;
  scanning?: boolean;
  onOpenCodeFlow?: (query: string) => void;
  onSendToAi?: (item: AiContextItem) => void;
}

type KindFilter = "all" | "api" | "graphql" | "form" | "websocket";

function FormBehavior({ endpoint }: { endpoint: NonNullable<CrawlResult["endpoints"]>[number] }) {
  const form = endpoint.formBehavior;
  if (!form) return null;
  return (
    <details className="sourcemap-details">
      <summary>Observed form behavior ({form.fields.length} named fields)</summary>
      <p className="panel-note">Enctype: {form.enctype} · Target: {form.target} · Native validation: {form.noValidate ? "disabled by novalidate" : "enabled"}</p>
      {form.fields.length === 0 ? <p>No named input, textarea, or select controls were captured.</p> : (
        <ul className="result-list">{form.fields.map((field, index) => <li key={`${field.name}-${field.type}-${index}`}><code>{field.name}</code> · {field.type} · {field.required ? "required" : "optional"}{field.autocomplete ? ` · autocomplete ${field.autocomplete}` : ""}{field.pattern ? ` · pattern ${field.pattern}` : ""}{field.minLength !== null ? ` · min ${field.minLength}` : ""}{field.maxLength !== null ? ` · max ${field.maxLength}` : ""}</li>)}</ul>
      )}
      <p className="panel-note">Only field names, types, and validation attributes are recorded; field values are not captured or submitted.</p>
    </details>
  );
}

function prefixOf(raw: string): string {
  try {
    const p = raw.startsWith("http") || raw.startsWith("ws") ? new URL(raw).pathname : raw;
    const parts = p.split("/").filter(Boolean);
    return parts.length === 0 ? "/" : `/${parts.slice(0, 2).join("/")}`;
  } catch {
    return "/";
  }
}

export function Endpoints({ session, crawl, scanning = false, onOpenCodeFlow, onSendToAi }: EndpointsProps) {
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [query, setQuery] = useState("");
  const [groupByPrefix, setGroupByPrefix] = useState(false);

  const endpoints = crawl?.endpoints ?? [];
  const sourceMaps = crawl?.sourceMaps ?? [];
  const evidenceIndex = useMemo(() => crawl ? buildEvidenceIndex(crawl) : [], [crawl]);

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
          <button
            type="button"
            className="button button-secondary"
            disabled={filtered.length === 0}
            onClick={() =>
              downloadFile(
                "mapper-endpoints.postman_collection.json",
                [exportEndpointsPostman(session.targetUrl, filtered, crawl?.indicators ?? [])],
                "application/json",
              )
            }
          >
            Export Postman v2.1
          </button>
          <button
            type="button"
            className="button button-secondary"
            disabled={filtered.length === 0}
            onClick={() =>
              downloadFile(
                "mapper-endpoints.bruno.json",
                [exportEndpointsBruno(session.targetUrl, filtered, crawl?.indicators ?? [])],
                "application/json",
              )
            }
          >
            Export Bruno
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
                  {" · Evidence record: "}<code>{evidenceIndex.find((record) => record.kind === "endpoint" && record.title === `${item.method} ${item.url}`)?.id ?? "not indexed"}</code>
                  </p>
                  {item.parameters?.length ? <p className="panel-note">Parameter-name clues: {item.parameters.map((parameter) => `${parameter.name} (${parameter.location}, inferred)`).join(", ")}</p> : null}
                  {item.requestBody ? <p className="panel-note">Request body shape: {item.requestBody.contentType}{item.requestBody.fields.length ? ` · fields: ${item.requestBody.fields.join(", ")}` : " · field names unavailable"} · inferred from source text</p> : null}
                  <FormBehavior endpoint={item} />
                  <EvidenceAnnotation sessionId={session.dbSessionId} evidenceId={`endpoint:${item.kind}:${item.method}:${item.url}`} />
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
              {item.parameters?.length ? <p className="panel-note">Parameter-name clues: {item.parameters.map((parameter) => `${parameter.name} (${parameter.location}, inferred)`).join(", ")}</p> : null}
              {item.requestBody ? <p className="panel-note">Request body shape: {item.requestBody.contentType}{item.requestBody.fields.length ? ` · fields: ${item.requestBody.fields.join(", ")}` : " · field names unavailable"} · inferred from source text</p> : null}
              <FormBehavior endpoint={item} />
              <EvidenceAnnotation sessionId={session.dbSessionId} evidenceId={`endpoint:${item.kind}:${item.method}:${item.url}`} />
            </li>
          ))}
        </ul>
      )}

      <h2>Service worker registrations ({crawl?.serviceWorkers?.length ?? 0})</h2>
      {(crawl?.serviceWorkers?.length ?? 0) === 0 ? <p className="empty-state">No static service-worker registration call was found in fetched JavaScript. Runtime registration was not observed.</p> : (
        <ul className="result-list">{crawl?.serviceWorkers?.map((worker, index) => <li key={`${worker.sourceUrl}-${worker.scriptUrl}-${index}`}><strong className="cell-url">{worker.targetUrl ?? worker.scriptUrl}</strong><p className="panel-note">Scope: {worker.scope ?? "browser default"} · inferred from source · Source: <span className="cell-url">{worker.sourceUrl}</span></p><code>{worker.evidence}</code></li>)}</ul>
      )}
      <p className="panel-note">Mapper did not execute these workers or inspect their caches.</p>

      <h2>Cookie attributes ({crawl?.cookieAttributes?.length ?? 0})</h2>
      {(crawl?.cookieAttributes?.length ?? 0) === 0 ? <p className="empty-state">No Set-Cookie attributes were available in captured response headers.</p> : (
        <div className="table-wrap"><table><thead><tr><th>Route</th><th>Name</th><th>Secure</th><th>HttpOnly</th><th>SameSite</th><th>Path / Domain</th><th>Expiry</th></tr></thead><tbody>{crawl?.cookieAttributes?.map((cookie, index) => <tr key={`${cookie.route}-${cookie.name}-${index}`}><td>{cookie.route}</td><td>{cookie.name}</td><td>{cookie.secure ? "Yes" : "No"}</td><td>{cookie.httpOnly ? "Yes" : "No"}</td><td>{cookie.sameSite ?? "Not set"}</td><td>{cookie.path ?? "—"} / {cookie.domain ?? "—"}</td><td>{cookie.maxAge ? `Max-Age ${cookie.maxAge}` : cookie.expires ?? "Session"}</td></tr>)}</tbody></table></div>
      )}
      <p className="panel-note">Cookie values are not stored in this inventory. It contains response attributes from pages reached by this scan, not every browser cookie state.</p>

      <h2>Client request hints</h2>
      {crawl?.clientHintObservation ? <div className="overview-metric-box"><p><strong>User-Agent sent:</strong> <code>{crawl.clientHintObservation.userAgent}</code></p><p><strong>Accept sent:</strong> <code>{crawl.clientHintObservation.accept}</code></p><p><strong>Sec-CH headers sent:</strong> {crawl.clientHintObservation.clientHintsSent.length ? crawl.clientHintObservation.clientHintsSent.map((header) => <span className="kind-badge" key={header.name}>{header.name}: {header.value}</span>) : "none"}</p><p className="panel-note">{crawl.clientHintObservation.note}</p></div> : <p className="empty-state">Request header observations are unavailable for this saved session.</p>}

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
                  <summary>View recovered source folder tree ({sm.sources.length} files)</summary>
                  {(() => {
                    const folders = new Map<string, string[]>();
                    for (const src of sm.sources.slice(0, 120)) {
                      const idx = src.lastIndexOf("/");
                      const dir = idx > 0 ? src.slice(0, idx) : "/";
                      const list = folders.get(dir) ?? [];
                      list.push(src);
                      folders.set(dir, list);
                    }
                    return [...folders.entries()].map(([dir, files]) => (
                      <details key={dir} style={{ marginLeft: "0.75rem", marginTop: "0.3rem" }}>
                        <summary>
                          <strong>{dir}</strong> ({files.length})
                        </summary>
                        <ul className="result-list">
                          {files.map((f) => {
                            const snippet = sm.sourceSnippets?.find((s) => s.path === f);
                            return (
                              <li key={f} className="cell-url">
                                {f}
                                {snippet ? (
                                  <details>
                                    <summary>Inspect source</summary>
                                    {onOpenCodeFlow ? (
                                      <button
                                        type="button"
                                        className="button button-secondary"
                                        style={{ marginBottom: "0.4rem", marginRight: "0.35rem" }}
                                        onClick={() => onOpenCodeFlow(f.split("/").pop() ?? f)}
                                      >
                                        Trace in Code Flow →
                                      </button>
                                    ) : null}
                                    {onSendToAi ? (
                                      <button
                                        type="button"
                                        className="button button-secondary"
                                        style={{ marginBottom: "0.4rem" }}
                                        onClick={() =>
                                          onSendToAi({
                                            id: `sourcemap:${f}`,
                                            kind: "source",
                                            title: `Source map ${f.split("/").pop() ?? f}`,
                                            content: `File: ${f}\nSource map: ${sm.mapUrl}\n\n${snippet.content.slice(0, 3500)}`,
                                          })
                                        }
                                      >
                                        Send to AI
                                      </button>
                                    ) : null}
                                    <pre className="code-preview">{snippet.content.slice(0, 4000)}</pre>
                                  </details>
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      </details>
                    ));
                  })()}
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <h2>GraphQL operations ({crawl?.graphqlOperations?.length ?? 0})</h2>
      {(crawl?.graphqlOperations?.length ?? 0) === 0 ? (
        <p className="empty-state">No GraphQL query/mutation/subscription names extracted.</p>
      ) : (
        <ul className="result-list">
          {crawl?.graphqlOperations?.map((op, i) => (
            <li key={`${op.type}-${op.name}-${i}`}>
              <span className="method-badge">{op.type}</span> <strong>{op.name}</strong>
              <p className="panel-note cell-url">Source: {op.sourceUrl}</p>
            </li>
          ))}
        </ul>
      )}

      <h2>Real-time WebSocket / Socket.IO events ({crawl?.realtimeEvents?.length ?? 0})</h2>
      {(crawl?.realtimeEvents?.length ?? 0) === 0 ? (
        <p className="empty-state">No real-time event listeners or emitters extracted.</p>
      ) : (
        <ul className="result-list">
          {crawl?.realtimeEvents?.map((ev, i) => (
            <li key={`${ev.transport}-${ev.event}-${i}`}>
              <span className="kind-badge">{ev.transport}</span> <strong>{ev.event}</strong>
              <p className="panel-note cell-url">Source: {ev.sourceUrl}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
